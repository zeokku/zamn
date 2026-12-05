// `npm create @zamn/vue`: a Vite + Vue project with its templates in zamn.
// Asks what it isn't told by flags; without a terminal, takes the flags as
// they are.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import * as p from "@clack/prompts";
import {
  clear,
  type Features,
  isEmpty,
  PACKAGE_MANAGERS,
  type PackageManager,
  runCommand,
  scaffold,
} from "./scaffold.js";

const USAGE = `Usage: create-vue [dir] [--eslint] [--prettier] [--force] [--install | --no-install]

Creates a Vite + Vue project with its templates in zamn, in dir.

  --eslint      add ESLint with eslint-plugin-vue-zamn
  --prettier    add Prettier with prettier-plugin-zamn
                (given either, the features aren't asked)
  --force       empty dir first if it holds files
  --install     install the dependencies and start the dev server
  --no-install  don't, and don't ask`;

const DEFAULT_DIR = "zamn-vue-app";

const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);

/** The answer, or an exit when the prompt was cancelled. */
function answered<T>(value: T | typeof p.CANCEL_SYMBOL): T {
  if (p.isCancel(value)) {
    p.cancel("Cancelled.");
    process.exit(1);
  }
  return value;
}

/** The package manager this was started with, from the user agent it sets. */
function packageManager(): PackageManager {
  const name = process.env.npm_config_user_agent?.split("/")[0];
  return PACKAGE_MANAGERS.find((pm) => pm === name) ?? "npm";
}

/** Runs a command in `cwd`, with its output on this terminal. */
async function run(command: string, cwd: string): Promise<boolean> {
  // A shell finds npm.cmd and friends on Windows; the commands are our own.
  const [code] = await once(spawn(command, { cwd, stdio: "inherit", shell: true }), "close");
  return code === 0;
}

async function directory(given: string | undefined): Promise<string> {
  if (given || !interactive) return given ?? DEFAULT_DIR;
  return answered(
    await p.text({
      message: "Project name:",
      placeholder: DEFAULT_DIR,
      defaultValue: DEFAULT_DIR,
    }),
  );
}

async function features(flags: { eslint?: boolean; prettier?: boolean }): Promise<Features> {
  if (flags.eslint || flags.prettier || !interactive) {
    return { eslint: flags.eslint ?? false, prettier: flags.prettier ?? false };
  }
  const picked = answered(
    await p.multiselect({
      message: "Add to the project:",
      options: [
        { value: "eslint", label: "ESLint", hint: "lint the templates with eslint-plugin-vue-zamn" },
        { value: "prettier", label: "Prettier", hint: "format the templates with prettier-plugin-zamn" },
      ],
      required: false,
    }),
  );
  return { eslint: picked.includes("eslint"), prettier: picked.includes("prettier") };
}

/** Empties `dir` when it holds files and the user agrees; false to stop. */
async function makeRoom(dir: string, force: boolean): Promise<boolean> {
  if (await isEmpty(dir)) return true;
  const agreed =
    force ||
    (interactive &&
      answered(
        await p.confirm({
          message: `${relative(process.cwd(), dir) || "The current directory"} is not empty. Remove its files and continue?`,
          initialValue: false,
        }),
      ));
  if (!agreed) {
    p.cancel(interactive ? "Cancelled." : `${dir} is not empty; pass --force to empty it first.`);
    return false;
  }
  await clear(dir);
  return true;
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      allowNegative: true,
      options: {
        eslint: { type: "boolean" },
        prettier: { type: "boolean" },
        force: { type: "boolean", default: false },
        install: { type: "boolean" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (positionals.length > 1) {
    console.error(`one directory at most\n\n${USAGE}`);
    return 2;
  }

  p.intro("zamn + Vue");
  const dirName = await directory(positionals[0]);
  const dir = resolve(dirName);
  if (!(await makeRoom(dir, values.force))) return 1;
  const picked = await features(values);
  const pm = packageManager();

  await scaffold(dir, picked, pm);
  p.log.success(`Created ${dirName}.`);

  const install =
    values.install ??
    (interactive &&
      answered(await p.confirm({ message: `Install with ${pm} and start now?`, initialValue: true })));

  const cd = relative(process.cwd(), dir);
  if (!install) {
    const steps = [...(cd ? [`cd ${cd.includes(" ") ? `"${cd}"` : cd}`] : []), `${pm} install`, runCommand(pm, "dev")];
    p.outro(`Next:\n   ${steps.join("\n   ")}`);
    return 0;
  }
  p.outro(`Installing with ${pm}…`);
  if (!(await run(`${pm} install`, dir))) return 1;
  return (await run(runCommand(pm, "dev"), dir)) ? 0 : 1;
}

process.exitCode = await main();
