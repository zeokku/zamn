import { describe, expect, test } from "bun:test";
import { compile } from "zamn";
import { zamn } from "../../../tests/zamn.ts";
import { Context } from "../src/context.ts";
import { convert } from "../src/index.ts";
import { parseVueTemplate } from "../src/vue.ts";
import { canonical } from "./dom.ts";
import { converted, expectFormatted } from "./helpers.ts";

/** Both sides read by Vue's own parser, as Vue reads the template. */
const vue = (template: string) => canonical(parseVueTemplate(template, new Context()));

async function roundTrip(template: string): Promise<string> {
  const { code, html } = await converted(template, { from: "vue-template" });
  expect(vue(html)).toEqual(vue(template));
  return code;
}

describe("templates", () => {
  test("directives, mustaches and components", async () => {
    const template = `
<div class="card" :class="{ active: isActive }">
  <h2 class="title">{{ item.title }}</h2>
  <p v-if="item.body">{{ a < b ? "yes" : "no" }} &amp; more</p>
  <ul class="tags">
    <li v-for="(tag, i) in item.tags" :key="tag">{{ tag }}</li>
  </ul>
  <MyButton @click.prevent="select(item)" :disabled="busy" v-model.trim="name">Select</MyButton>
  <template #footer="{ row }"><span v-else>none</span></template>
</div>
`;
    expect(await roundTrip(template)).toBe(zamn`
      .card(:class="{ active: isActive }") {
        h2.title= item.title
        p(v-if="item.body") {{ a < b ? "yes" : "no" }} &amp; more
        ul.tags {
          li(v-for="(tag, i) in item.tags" :key="tag")= tag
        }
        MyButton(@click.prevent="select(item)" :disabled="busy" v-model.trim="name") Select
        template(#footer="{ row }"): span(v-else) none
      }
    `);
  });

  test("a lone mustache is `= expr`", async () => {
    // Vue drops the whitespace-only text at the edges of `b`.
    expect(await roundTrip("<p><b> {{ a }} </b>x</p><i>{{\n  b\n}}</i>")).toBe("p #{b= a}x\ni= b\n");
  });

  test("whitespace Vue condenses away is not written", async () => {
    expect(await roundTrip("<p>\n  <span>a</span>\n  <span>b</span> <span>c</span>\n</p>")).toBe(
      "p #{span a}#{span b} #{span c}\n",
    );
  });

  test("a binding without a value, and a same-name shorthand", async () => {
    expect(await roundTrip('<Comp v-else :foo #default />')).toBe("Comp(v-else :foo #default)\n");
  });

  test("entities in values are decoded", async () => {
    expect(await roundTrip(`<p :title="a &amp;&amp; b" title="&quot;x&quot;">y</p>`)).toBe(
      `p(:title="a && b" title='"x"') y\n`,
    );
  });

  test("pre keeps its text", async () => {
    expect(await roundTrip("<pre>\n  {{ a }}\n    b\n</pre>")).toBe(zamn`
      pre: |{
        &#32; {{ a }}
            b
      }
    `);
  });

  test("comments are written to the HTML", async () => {
    expect(await roundTrip("<!-- @vue-ignore --><p>x</p>")).toBe("/*! @vue-ignore */\np x\n");
  });

  test("a parse error is a warning", () => {
    const { code, diagnostics } = convert("<div><p>x</div>", { from: "vue-template" });
    expect(diagnostics.map((d) => [d.code, d.severity])).toEqual([["PARSE_ERROR", "warning"]]);
    expect(compile(code).code).toBe("<div><p>x</p></div>");
  });
});

describe(".vue files", () => {
  const script = '<script setup lang="ts">\nconst a = 1 < 2\n</script>\n';
  const style = "\n<style scoped>\np { color: red }\n</style>\n";

  test("the template is rewritten as zamn; script and style stay as they are", async () => {
    const file = `${script}\n<template>\n  <p class="x">Hello {{ name }}</p>\n</template>\n${style}`;
    const { code, diagnostics } = convert(file, { from: "vue" });
    expect(diagnostics).toEqual([]);
    expect(code).toBe(`${script}\n<template lang="zamn">\np.x Hello {{ name }}\n</template>\n${style}`);
  });

  test("lang is replaced, other attributes kept", async () => {
    const file = '<template functional lang="html" >\n  <br>\n</template>\n';
    expect(convert(file, { from: "vue" }).code).toBe('<template functional lang="zamn" >\nbr\n</template>\n');
  });

  test("a pug template", async () => {
    const file = `<template lang="pug">\n  .card\n    h2= title\n    p(v-if="body") Some #[b text]\n</template>\n${style}`;
    const { code, diagnostics } = convert(file, { from: "vue" });
    expect(diagnostics).toEqual([]);
    expect(code).toBe(`<template lang="zamn">\n.card {\n  h2= title\n  p(v-if="body") Some #{b text}\n}\n</template>\n${style}`);
    await expectFormatted(code.slice(code.indexOf("\n") + 1, code.indexOf("</template>")));
  });

  test("CRLF line breaks are kept", () => {
    const file = "<template>\r\n  <div>\r\n    <p>x</p>\r\n  </div>\r\n</template>\r\n<script>\r\nx()\r\n</script>\r\n";
    expect(convert(file, { from: "vue" }).code).toBe(
      '<template lang="zamn">\r\ndiv {\r\n  p x\r\n}\r\n</template>\r\n<script>\r\nx()\r\n</script>\r\n',
    );
  });

  test("diagnostics carry the position in the file", () => {
    const file = `${script}<template lang="pug">\n  div\n    p= a\n    - const b = 1\n</template>\n`;
    const { diagnostics } = convert(file, { from: "vue" });
    expect(diagnostics.map(({ code, line, column }) => [code, line, column])).toEqual([["UNSUPPORTED_CODE", 7, 5]]);
  });

  test("files that can't be converted are reported and left alone", () => {
    for (const [file, code] of [
      [script, "TEMPLATE_NOT_FOUND"],
      ['<template lang="zamn">\np x\n</template>\n', "ALREADY_ZAMN"],
      ['<template lang="jade">\np x\n</template>\n', "UNSUPPORTED_TEMPLATE_LANG"],
    ] as const) {
      const result = convert(file, { from: "vue" });
      expect(result.code).toBe("");
      expect(result.diagnostics.map((d) => [d.code, d.severity])).toEqual([[code, "error"]]);
    }
  });
});
