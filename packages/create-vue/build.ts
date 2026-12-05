// Builds the package: the CLI bundled into dist/index.js, with no dependencies
// left to install under `npm create`, and the project template in
// dist/template/, made from the repository's example/ app.
import { join, resolve } from "node:path";
import { LAYERS, type Layer, type LayerManifest, type Manifest } from "./src/manifest.ts";

const root = resolve(import.meta.dir, "../..");
const example = join(root, "example");
const out = join(import.meta.dir, "dist");
const template = join(out, "template");

/** What each optional layer takes from example/; base gets everything else. */
const FEATURES: Record<Exclude<Layer, "base">, { files: string[]; dependencies: string[]; scripts: string[]; extensions: string[] }> = {
  eslint: {
    files: [],
    dependencies: ["@vue/eslint-config-typescript", "eslint", "eslint-plugin-vue", "eslint-plugin-vue-zamn", "jiti", "vue-eslint-parser"],
    scripts: ["lint"],
    extensions: ["dbaeumer.vscode-eslint"],
  },
  prettier: {
    files: ["prettier.config.ts", ".prettierignore"],
    dependencies: ["prettier", "prettier-plugin-zamn"],
    scripts: ["format"],
    extensions: ["esbenp.prettier-vscode"],
  },
  "eslint-prettier": {
    files: [],
    dependencies: ["eslint-config-prettier"],
    scripts: [],
    extensions: [],
  },
};

/** The project's README describes each script with these. */
const SCRIPTS: Record<string, string> = {
  dev: "the dev server: Vite compiles `<template lang=\"zamn\">` with zamn ([vite.config.ts](vite.config.ts))",
  build: "type check, then build for production",
  preview: "serve the production build",
  "type-check": "`vue-tsc` checks the templates through `vue-language-plugin-zamn` ([tsconfig.app.json](tsconfig.app.json))",
  lint: "ESLint and eslint-plugin-vue read the templates, set up by `eslint-plugin-vue-zamn` ([eslint.config.ts](eslint.config.ts))",
  format: "Prettier formats the templates with `prettier-plugin-zamn` ([prettier.config.ts](prettier.config.ts))",
};

/** example/ files the template leaves out; the CLI writes the last two. */
const SKIPPED = ["README.md", "src/components/LintProblems.vue", "package.json", ".vscode/extensions.json", "eslint.config.ts"];

// npm leaves .gitignore out of packages, so the template carries it under
// another name and the CLI renames it.
const GITIGNORE = `node_modules
dist
dist-ssr
coverage
*.local
*.tsbuildinfo
.eslintcache
logs
*.log
.DS_Store
.idea
.vscode/*
!.vscode/extensions.json
`;

function fail(message: string): never {
  console.error(`build: ${message}`);
  process.exit(1);
}

/** The example's ESLint config without eslint-config-prettier, for a project without Prettier. */
function withoutPrettier(config: string): string {
  const stripped = config
    .replace('import skipFormatting from "eslint-config-prettier/flat"\n', "")
    .replace(/\n\n {2}\/\/ Formatting is Prettier's job\.[^]*? {2}skipFormatting,\n/, "\n");
  if (stripped.includes("skipFormatting") || stripped.includes("eslint-config-prettier")) {
    fail("example/eslint.config.ts changed shape: update withoutPrettier() in build.ts");
  }
  return stripped;
}

/** The version each of this repository's packages is published as. */
async function workspaceVersions(): Promise<Map<string, string>> {
  const versions = new Map<string, string>();
  for (const manifest of new Bun.Glob("packages/*/package.json").scanSync(root)) {
    const { name, version } = await Bun.file(join(root, manifest)).json();
    versions.set(name, version);
  }
  return versions;
}

async function buildManifest(): Promise<Manifest> {
  const pkg = await Bun.file(join(example, "package.json")).json();
  const versions = await workspaceVersions();
  const { recommendations } = await Bun.file(join(example, ".vscode/extensions.json")).json();
  const range = (name: string, spec: string) => {
    if (!spec.startsWith("workspace:")) return spec;
    const version = versions.get(name) ?? fail(`example depends on ${name}, which is not in packages/`);
    return `^${version}`;
  };

  const empty = (): LayerManifest => ({ scripts: {}, dependencies: {}, devDependencies: {}, extensions: [], readme: {} });
  const layers = Object.fromEntries(LAYERS.map((layer) => [layer, empty()])) as Record<Layer, LayerManifest>;
  const layerOf = (pick: (feature: (typeof FEATURES)[keyof typeof FEATURES]) => string[], item: string): Layer =>
    (Object.keys(FEATURES) as (keyof typeof FEATURES)[]).find((layer) => pick(FEATURES[layer]).includes(item)) ?? "base";

  for (const field of ["dependencies", "devDependencies"] as const) {
    for (const [name, spec] of Object.entries<string>(pkg[field] ?? {})) {
      layers[layerOf((f) => f.dependencies, name)][field][name] = range(name, spec);
    }
  }
  for (const [name, command] of Object.entries<string>(pkg.scripts)) {
    const layer = layers[layerOf((f) => f.scripts, name)];
    layer.scripts[name] = command;
    layer.readme[name] = SCRIPTS[name] ?? fail(`example has the script "${name}": describe it in SCRIPTS in build.ts`);
  }
  for (const id of recommendations as string[]) layers[layerOf((f) => f.extensions, id)].extensions.push(id);

  // A name in FEATURES that example/ no longer has would silently drop out.
  for (const [layer, feature] of Object.entries(FEATURES)) {
    const have = layers[layer as Layer];
    const absent = await Promise.all(feature.files.map(async (f) => !(await Bun.file(join(example, f)).exists())));
    const missing = [
      ...feature.dependencies.filter((d) => !have.dependencies[d] && !have.devDependencies[d]),
      ...feature.scripts.filter((s) => !have.scripts[s]),
      ...feature.extensions.filter((e) => !have.extensions.includes(e)),
      ...feature.files.filter((_, i) => absent[i]),
    ];
    if (missing.length) fail(`FEATURES.${layer} names what example/ lacks: ${missing.join(", ")}`);
  }
  return { engines: pkg.engines, layers };
}

async function writeTemplate(): Promise<void> {
  // What git has or would add: not dist/, node_modules/ or caches.
  const files = (await Bun.$`git ls-files --cached --others --exclude-standard`.cwd(example).text())
    .split("\n")
    .filter(Boolean);
  const featureFiles = new Map(
    Object.entries(FEATURES).flatMap(([layer, { files }]) => files.map((file) => [file, layer] as const)),
  );
  for (const file of files) {
    if (SKIPPED.includes(file)) continue;
    const layer = featureFiles.get(file) ?? "base";
    await Bun.write(join(template, layer, file), Bun.file(join(example, file)));
  }
  await Bun.write(join(template, "base/_gitignore"), GITIGNORE);

  const eslintConfig = await Bun.file(join(example, "eslint.config.ts")).text();
  await Bun.write(join(template, "eslint/eslint.config.ts"), withoutPrettier(eslintConfig));
  await Bun.write(join(template, "eslint-prettier/eslint.config.ts"), eslintConfig);

  await Bun.write(join(template, "manifest.json"), JSON.stringify(await buildManifest(), null, 2) + "\n");
}

async function bundle(): Promise<void> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, "src/index.ts")],
    outdir: out,
    naming: "index.js",
    target: "node",
    format: "esm",
    banner: "#!/usr/bin/env node",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
}

await Bun.$`rm -rf ${out}`;
await Promise.all([writeTemplate(), bundle()]);
console.log(`built ${join(out, "index.js")} and ${template}`);
