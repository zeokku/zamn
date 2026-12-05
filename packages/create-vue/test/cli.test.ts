// The built CLI (dist/index.js), run under Node, as `npm create` runs it,
// without a terminal: flags only.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compile } from "zamn";

const cli = resolve(import.meta.dir, "../dist/index.js");
const template = resolve(import.meta.dir, "../dist/template");
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "zamn-create-vue-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const run = (args: string[], userAgent = "") =>
  Bun.$`node ${cli} ${args} < /dev/null`.cwd(dir).env({ ...process.env, npm_config_user_agent: userAgent }).nothrow().quiet();

const files = (root: string) => Array.from(new Bun.Glob("**").scanSync({ cwd: root, dot: true })).sort();
const json = (path: string) => Bun.file(join(dir, path)).json();

test("the template is example/ without LintProblems.vue, with published versions", async () => {
  const base = files(join(template, "base"));
  expect(base).toContain("src/App.vue");
  expect(base).toContain("src/assets/zamn-logo.webp");
  expect(base).toContain("_gitignore");
  expect(base).not.toContain("src/components/LintProblems.vue");
  expect(base).not.toContain("README.md");
  const manifest = await Bun.file(join(template, "manifest.json")).text();
  expect(manifest).not.toContain("workspace:");
  expect(manifest).toContain('"zamn": "^');
});

describe.each([
  { eslint: false, prettier: false },
  { eslint: true, prettier: false },
  { eslint: false, prettier: true },
  { eslint: true, prettier: true },
])("--eslint %p", (features) => {
  const flags = [...(features.eslint ? ["--eslint"] : []), ...(features.prettier ? ["--prettier"] : [])];

  test("writes the project with what was picked", async () => {
    const result = await run(["app", ...flags, "--no-install"]);
    expect(result.exitCode).toBe(0);
    const app = join(dir, "app");
    const written = files(app);

    expect(written).toContain(".gitignore");
    expect(written).not.toContain("_gitignore");
    expect(written.includes("eslint.config.ts")).toBe(features.eslint);
    expect(written.includes("prettier.config.ts")).toBe(features.prettier);
    expect(written.includes(".prettierignore")).toBe(features.prettier);

    const pkg = await json("app/package.json");
    expect(pkg.name).toBe("app");
    expect(pkg.devDependencies.zamn).toMatch(/^\^\d/);
    expect(pkg.devDependencies["vue-language-plugin-zamn"]).toMatch(/^\^\d/);
    expect("lint" in pkg.scripts).toBe(features.eslint);
    expect("eslint-plugin-vue-zamn" in pkg.devDependencies).toBe(features.eslint);
    expect("format" in pkg.scripts).toBe(features.prettier);
    expect("prettier-plugin-zamn" in pkg.devDependencies).toBe(features.prettier);
    expect("eslint-config-prettier" in pkg.devDependencies).toBe(features.eslint && features.prettier);

    if (features.eslint) {
      const config = await Bun.file(join(app, "eslint.config.ts")).text();
      expect(config.includes("skipFormatting")).toBe(features.prettier);
    }

    const { recommendations } = await json("app/.vscode/extensions.json");
    expect(recommendations).toContain("zeokku.zamn-vscode");
    expect(recommendations.includes("dbaeumer.vscode-eslint")).toBe(features.eslint);
    expect(recommendations.includes("esbenp.prettier-vscode")).toBe(features.prettier);

    const readme = await Bun.file(join(app, "README.md")).text();
    expect(readme.includes("npm run lint")).toBe(features.eslint);
    expect(readme.includes("npm run format")).toBe(features.prettier);
  });
});

test("every template compiles", async () => {
  for (const file of files(template).filter((f) => f.endsWith(".vue"))) {
    const source = await Bun.file(join(template, file)).text();
    const zamn = /<template lang="zamn">\n([^]*?)<\/template>/.exec(source);
    expect(zamn, file).not.toBeNull();
    expect(() => compile(zamn![1]!, { filename: file })).not.toThrow();
  }
});

test("the package name comes from the directory", async () => {
  expect((await run(["My App", "--no-install"])).exitCode).toBe(0);
  expect((await json("My App/package.json")).name).toBe("my-app");
});

test("without a directory, it is zamn-vue-app", async () => {
  expect((await run(["--no-install"])).exitCode).toBe(0);
  expect((await json("zamn-vue-app/package.json")).name).toBe("zamn-vue-app");
});

test("the commands are the package manager's that started it", async () => {
  const result = await run(["app", "--no-install"], "bun/1.4.2 npm/? node/v24.0.0 linux x64");
  expect(result.stdout.toString()).toContain("bun run dev");
  expect(await Bun.file(join(dir, "app/README.md")).text()).toContain("`bun run build`");
});

test("a directory with files is kept unless --force, which keeps .git", async () => {
  await Bun.write(join(dir, "app/old.txt"), "old");
  await Bun.write(join(dir, "app/.git/HEAD"), "ref: refs/heads/main\n");

  const kept = await run(["app", "--no-install"]);
  expect(kept.exitCode).toBe(1);
  expect(kept.stdout.toString()).toContain("--force");
  expect(files(join(dir, "app"))).toEqual([".git/HEAD", "old.txt"]);

  expect((await run(["app", "--force", "--no-install"])).exitCode).toBe(0);
  const written = files(join(dir, "app"));
  expect(written).not.toContain("old.txt");
  expect(written).toContain(".git/HEAD");
  expect(written).toContain("package.json");
});

test("an unknown flag is a usage error", async () => {
  const result = await run(["--typo"]);
  expect(result.exitCode).toBe(2);
  expect(result.stderr.toString()).toContain("Usage:");
});
