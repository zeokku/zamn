// Writes a project from the template: the base layer, then the layers of the
// features picked. Runs under Node (`npm create`), so it sticks to Node's APIs.
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Layer, LayerManifest, Manifest } from "./manifest.js";

export interface Features {
  eslint: boolean;
  prettier: boolean;
}

export const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

const TEMPLATE = new URL("./template/", import.meta.url);

export function layers({ eslint, prettier }: Features): Layer[] {
  return [
    "base",
    ...(eslint ? (["eslint"] as const) : []),
    ...(prettier ? (["prettier"] as const) : []),
    ...(eslint && prettier ? (["eslint-prettier"] as const) : []),
  ];
}

/** A valid npm package name from a directory name, as create-vite makes one. */
export function packageName(dir: string): string {
  return basename(dir)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^[._]/, "")
    .replace(/[^a-z\d\-~]+/g, "-");
}

/** Whether `dir` holds anything but a .git directory. Missing counts as empty. */
export async function isEmpty(dir: string): Promise<boolean> {
  const entries = await readdir(dir).catch(() => []);
  return entries.every((entry) => entry === ".git");
}

/** Removes everything in `dir` but .git. */
export async function clear(dir: string): Promise<void> {
  const entries = await readdir(dir).catch(() => []);
  await Promise.all(entries.filter((e) => e !== ".git").map((e) => rm(join(dir, e), { recursive: true, force: true })));
}

const sorted = (record: Record<string, string>) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

function packageJson(name: string, engines: Manifest["engines"], parts: LayerManifest[]): string {
  const merge = (field: "scripts" | "dependencies" | "devDependencies") =>
    Object.assign({}, ...parts.map((part) => part[field])) as Record<string, string>;
  const pkg = {
    name,
    version: "0.0.0",
    private: true,
    type: "module",
    scripts: merge("scripts"),
    dependencies: sorted(merge("dependencies")),
    devDependencies: sorted(merge("devDependencies")),
    engines,
  };
  return JSON.stringify(pkg, null, 2) + "\n";
}

// `<pm> run`, since a bare `bun build` is Bun's bundler, not the script.
export const runCommand = (pm: PackageManager, script: string) => `${pm} run ${script}`;

/** A Markdown table with its columns padded, as Prettier writes one. */
function table(header: string[], rows: string[][]): string {
  const widths = header.map((cell, i) => Math.max(cell.length, ...rows.map((row) => row[i]!.length)));
  const line = (cells: string[]) => `| ${cells.map((cell, i) => cell.padEnd(widths[i]!)).join(" | ")} |`;
  return [line(header), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

function readme(name: string, pm: PackageManager, parts: LayerManifest[]): string {
  const rows = parts.flatMap((part) =>
    Object.entries(part.readme).map(([script, what]) => [`\`${runCommand(pm, script)}\``, what]),
  );
  return `# ${name}

Vite + Vue 3, with templates written in [Zamn](https://zeokku.github.io/zamn/).

\`\`\`sh
${pm} install
${runCommand(pm, "dev")}
\`\`\`

${table(["Script", "What"], rows)}

The recommended editor setup is VS Code with the extensions in [.vscode/extensions.json](.vscode/extensions.json): Vue - Official checks the templates through \`vue-language-plugin-zamn\`, and zamn for VS Code highlights them.
`;
}

export async function scaffold(dir: string, features: Features, pm: PackageManager): Promise<void> {
  const manifest: Manifest = JSON.parse(await readFile(new URL("manifest.json", TEMPLATE), "utf8"));
  const picked = layers(features);
  const parts = picked.map((layer) => manifest.layers[layer]);

  for (const layer of picked) await cp(new URL(layer, TEMPLATE), dir, { recursive: true });
  await rename(join(dir, "_gitignore"), join(dir, ".gitignore"));

  const name = packageName(dir) || "zamn-vue-app";
  const recommendations = parts.flatMap((part) => part.extensions);
  await mkdir(join(dir, ".vscode"), { recursive: true });
  await Promise.all([
    writeFile(join(dir, "package.json"), packageJson(name, manifest.engines, parts)),
    writeFile(join(dir, ".vscode/extensions.json"), JSON.stringify({ recommendations }, null, 2) + "\n"),
    writeFile(join(dir, "README.md"), readme(name, pm, parts)),
  ]);
}
