#!/usr/bin/env node
// zamn-convert: pug and HTML files to sibling .zamn files, and the template
// of .vue files rewritten in place. Published, so it sticks to Node's APIs.
import { execFile } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { parseArgs, promisify } from "node:util";
import { convert, type Diagnostic, type From } from "./index.js";

const USAGE = `Usage: zamn-convert [--force] [--stdout] [--from pug|html|vue] <files...>
       zamn-convert --from pug|html|vue < input

A .pug or .html file becomes a .zamn file next to it; an existing one is
kept unless --force. A .vue file's <template> is rewritten in place as
lang="zamn", only in a git repository with no uncommitted changes unless
--force. What can't be converted is reported and left as // TODO.

  --from     the input language; by default, the file's extension
  --stdout   print the result instead of writing files
  --force    overwrite existing .zamn files, and rewrite .vue files outside
             a clean git working tree`;

const LANGS: Record<string, From> = { ".pug": "pug", ".html": "html", ".htm": "html", ".vue": "vue" };
const lang = (path: string, from?: From): From | undefined => from ?? LANGS[extname(path).toLowerCase()];

function report(file: string, diagnostics: Diagnostic[]): void {
  for (const d of diagnostics) {
    console.error(`${file}:${d.line}:${d.column}: ${d.severity} ${d.code}: ${d.message}`);
  }
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function stdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const git = (dir: string, ...args: string[]) =>
  promisify(execFile)("git", args, { cwd: dir }).then(({ stdout }) => stdout.trimEnd());

/**
 * Rewriting .vue files in place is only undoable with git, so their repositories
 * must have no uncommitted changes. Returns the problems found, if any.
 */
async function gitProblems(paths: string[]): Promise<string[]> {
  const problems: string[] = [];
  const roots = new Set<string>();
  for (const path of paths) {
    if (!(await exists(path))) continue; // reported when it's read
    try {
      roots.add(await git(dirname(path), "rev-parse", "--show-toplevel"));
    } catch {
      problems.push(`${path}: not in a git repository; pass --force to rewrite it anyway`);
    }
  }
  for (const root of roots) {
    const status = await git(root, "status", "--porcelain");
    if (status) {
      problems.push(`${root}: uncommitted changes; commit or stash them, or pass --force, to rewrite .vue files in place:\n${status}`);
    }
  }
  return problems;
}

/** Converts one file; false when it was not written. */
async function file(path: string, options: { from?: From; force: boolean; stdout: boolean }): Promise<boolean> {
  const from = lang(path, options.from);
  if (!from) {
    console.error(`${path}: unknown file type; pass --from pug, html or vue`);
    return false;
  }
  const { code, diagnostics } = convert(await readFile(path, "utf8"), { from });
  report(path, diagnostics);
  if (!code) return false;
  if (options.stdout) {
    process.stdout.write(code);
    return true;
  }
  const target = from === "vue" ? path : path.slice(0, path.length - extname(path).length) + ".zamn";
  if (from !== "vue" && !options.force && (await exists(target))) {
    console.error(`${target}: already exists; pass --force to overwrite it`);
    return false;
  }
  await writeFile(target, code);
  console.error(`${path} -> ${target}`);
  return true;
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        from: { type: "string" },
        force: { type: "boolean", default: false },
        stdout: { type: "boolean", default: false },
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
  const from = values.from as From | undefined;
  if (from && !["pug", "html", "vue"].includes(from)) {
    console.error(`--from must be pug, html or vue, not ${from}`);
    return 2;
  }
  if (!positionals.length) {
    if (!from || process.stdin.isTTY) {
      console.error(USAGE);
      return 2;
    }
    const { code, diagnostics } = convert(await stdin(), { from });
    report("<stdin>", diagnostics);
    process.stdout.write(code);
    return code ? 0 : 1;
  }
  if (!values.stdout && !values.force) {
    const problems = await gitProblems(positionals.filter((path) => lang(path, from) === "vue"));
    if (problems.length) {
      for (const problem of problems) console.error(problem);
      return 1;
    }
  }
  let ok = true;
  for (const path of positionals) {
    try {
      ok = (await file(path, { from, force: values.force, stdout: values.stdout })) && ok;
    } catch (error) {
      console.error(`${path}: ${(error as Error).message}`);
      ok = false;
    }
  }
  return ok ? 0 : 1;
}

process.exitCode = await main();
