// The built CLI (dist/cli.js), run in a temporary directory.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cli = resolve(import.meta.dir, "../dist/cli.js");
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "zamn-convert-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const run = (args: string[], stdin?: string) =>
  Bun.$`bun ${cli} ${args} < ${new Response(stdin ?? "")}`.cwd(dir).nothrow().quiet();

const write = (name: string, text: string) => Bun.write(join(dir, name), text);
const read = (name: string) => Bun.file(join(dir, name)).text();

test("a .pug and an .html file become .zamn files next to them", async () => {
  await write("a.pug", "p Hello\n");
  await write("b.html", "<p>Hi <b>x</b></p>\n");
  const result = await run(["a.pug", "b.html"]);
  expect(result.exitCode).toBe(0);
  expect(await read("a.zamn")).toBe("p Hello\n");
  expect(await read("b.zamn")).toBe("p Hi #{b x}\n");
});

test("an existing .zamn file is kept unless --force", async () => {
  await write("a.pug", "p new\n");
  await write("a.zamn", "p old\n");
  const kept = await run(["a.pug"]);
  expect(kept.exitCode).toBe(1);
  expect(kept.stderr.toString()).toContain("already exists");
  expect(await read("a.zamn")).toBe("p old\n");
  expect((await run(["--force", "a.pug"])).exitCode).toBe(0);
  expect(await read("a.zamn")).toBe("p new\n");
});

test("a .vue file is rewritten in place", async () => {
  await write("C.vue", "<script setup>\nconst a = 1\n</script>\n<template>\n  <p>{{ a }}</p>\n</template>\n");
  expect((await run(["C.vue"])).exitCode).toBe(0);
  expect(await read("C.vue")).toBe('<script setup>\nconst a = 1\n</script>\n<template lang="zamn">\np {{ a }}\n</template>\n');
});

test("--stdout prints instead of writing", async () => {
  await write("a.pug", "p x\n");
  const result = await run(["--stdout", "a.pug"]);
  expect(result.stdout.toString()).toBe("p x\n");
  expect(await Bun.file(join(dir, "a.zamn")).exists()).toBe(false);
});

test("stdin with --from", async () => {
  const result = await run(["--from", "html"], "<b>x</b>");
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe("b x\n");
});

test("diagnostics go to stderr; TODOs don't fail, errors do", async () => {
  await write("a.pug", "if x\n  p y\n");
  await write("b.pug", "div(\n");
  const result = await run(["a.pug", "b.pug"]);
  expect(result.exitCode).toBe(1);
  const stderr = result.stderr.toString();
  expect(stderr).toContain("a.pug:1:1: warning UNSUPPORTED_CONDITIONAL:");
  expect(stderr).toContain("b.pug:2:1: error PARSE_ERROR:");
  expect(await read("a.zamn")).toBe("// TODO UNSUPPORTED_CONDITIONAL: if x\np y\n");
  expect(await Bun.file(join(dir, "b.zamn")).exists()).toBe(false);
});

test("an unknown extension needs --from", async () => {
  await write("a.txt", "p x\n");
  expect((await run(["a.txt"])).exitCode).toBe(1);
  expect((await run(["--from", "pug", "--stdout", "a.txt"])).stdout.toString()).toBe("p x\n");
});
