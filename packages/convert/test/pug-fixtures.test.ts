// pug's own test cases: each converts, compiles, and gives the page pug gives.
import { expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { parseHtml } from "../src/html.ts";
import { convert } from "../src/index.ts";
import { canonical } from "./dom.ts";
import { converted } from "./helpers.ts";

const dir = resolve(import.meta.dir, "fixtures/pug");

/** Fixtures with parts zamn can't write: the codes reported, instead of the page. */
const reported: Record<string, string[]> = {
  "xml.pug": ["UNSUPPORTED_DOCTYPE", "VOID_CONTENT"],
};

for (const file of new Glob("*.pug").scanSync(dir)) {
  test(`pug fixture ${file}`, async () => {
    const source = await Bun.file(resolve(dir, file)).text();
    const codes = reported[file];
    if (codes) {
      expect(convert(source, { from: "pug" }).diagnostics.map((d) => d.code)).toEqual(codes);
      return;
    }
    const { html } = await converted(source, { from: "pug" });
    // Git may check the fixtures out with CRLF line breaks, which pug never wrote.
    const expected = (await Bun.file(resolve(dir, file.replace(/\.pug$/, ".html"))).text()).replace(/\r\n/g, "\n");
    expect(canonical(parseHtml(html))).toEqual(canonical(parseHtml(expected)));
  });
}
