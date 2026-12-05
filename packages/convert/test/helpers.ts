// Shared by the tests: convert, check the zamn compiles cleanly and that
// Prettier leaves it as it is, and compare pages through `canonical`.
import { expect } from "bun:test";
import * as prettier from "prettier";
import * as plugin from "prettier-plugin-zamn";
import { compile } from "zamn";
import { convert, type ConvertOptions } from "../src/index.ts";

/** The zamn for `source`, which must convert without diagnostics and compile without warnings. */
export async function converted(source: string, options: ConvertOptions): Promise<{ code: string; html: string }> {
  const { code, diagnostics } = convert(source, options);
  expect(diagnostics).toEqual([]);
  const result = compile(code);
  expect(result.warnings).toEqual([]);
  await expectFormatted(code);
  return { code, html: result.code };
}

/** prettier-plugin-zamn, with its default options, leaves `code` unchanged. */
export async function expectFormatted(code: string): Promise<void> {
  if (!code) return;
  expect(await prettier.format(code, { parser: "zamn", plugins: [plugin] })).toBe(code);
}
