import { describe, expect, test } from "bun:test";
import { compile } from "zamn";
import { zamn } from "../../../tests/zamn.ts";
import { convert } from "../src/index.ts";
import { converted, expectFormatted } from "./helpers.ts";

const pug = async (source: string) => (await converted(source, { from: "pug" })).code;

/** The zamn and the codes reported; the zamn still compiles and is formatted. */
async function reported(source: string) {
  const { code, diagnostics } = convert(source, { from: "pug" });
  expect(compile(code).warnings).toEqual([]);
  await expectFormatted(code);
  return { code, codes: diagnostics.map((d) => d.code) };
}

describe("elements", () => {
  test("tags, shorthands, block expansion and `= expr`", async () => {
    expect(
      await pug(zamn`
        ul.nav#main
          li: a(href="/") Home
          li(class="w-1/2 md:flex")
            span= count
        br/
      `),
    ).toBe(zamn`
      ul#main.nav {
        li: a(href="/") Home
        li.w-1/2.md:flex {
          span= count
        }
      }
      br
    `);
  });

  test("text after a tag, and children below it", async () => {
    expect(await pug("label Name:\n  input(name='n')\n")).toBe(zamn`
      label {
        | Name:
        input(name="n")
      }
    `);
  });

  test("#[...] becomes #{...}", async () => {
    expect(await pug("p Read #[a(href='/docs') the docs] or #[em: b ask].\n")).toBe(
      'p Read #{a(href="/docs") the docs} or #{em: b ask}.\n',
    );
  });

  test("HTML in text becomes inline elements", async () => {
    expect(await pug("p\n  | a <b class='x'>bold</b> and <i>it</i>\n")).toBe("p a #{b.x bold} and #{i it}\n");
  });

  test("a line of HTML", async () => {
    expect(await pug("div\n  <p>Hi <b>there</b></p>\n")).toBe("div {\n  p Hi #{b there}\n}\n");
  });
});

describe("text", () => {
  test("pipes are joined by a bare |", async () => {
    expect(await pug("p\n  | one\n  | two\n  b three\n  |  four\n")).toBe(zamn`
      p {
        | one
        |
        | two
        b three
        |
        | four
      }
    `);
  });

  test("tag. becomes |{ }", async () => {
    expect(await pug("p.\n  Some text\n    over lines\n")).toBe(zamn`
      p: |{
        Some text
          over lines
      }
    `);
  });

  test("text in pre keeps every line break and space", async () => {
    // pug drops one space after the `|`.
    expect(await pug("pre\n  |   a\n  | b \n")).toBe(zamn`
      pre: |{
          a
        b&#32;
      }
    `);
    expect(await pug("pre\n  |   a\n  |   b\n")).toBe(zamn`
      pre: |{
        &#32; a
          b
      }
    `);
  });

  test("braces are escaped and mustaches kept", async () => {
    expect(await pug("p {a} {{ b }}\n")).toBe("p \\{a\\} {{ b }}\n");
  });
});

describe("attributes", () => {
  test("values", async () => {
    expect(
      await pug(`a(title='it\\'s' :to="x.y" n=1 on=true off=false gone=null t=\`q\` checked data-x!="<b>" data-y!="plain")\n`),
    ).toBe(zamn`
      a(
        title="it's"
        :to="x.y"
        n="1"
        on
        t="q"
        checked
        data-x!="<b>"
        data-y="plain"
      )
    `);
  });

  test("class attributes become shorthands when they can", async () => {
    expect(await pug(".a(class='b c')\nb(class='x {y}')\n")).toBe('.a.b.c\nb(class="x {y}")\n');
  });
});

describe("comments", () => {
  test("buffered and unbuffered", async () => {
    expect(await pug("// shown\n//- hidden\n//-! hidden too\n//\n  block\n  shown\n")).toBe(zamn`
      //! shown
      // hidden
      // ! hidden too
      /*!block
      shown*/
    `);
  });
});

describe("script and style", () => {
  test("text is raw content", async () => {
    expect(await pug("script.\n  if (a < b) { go() }\nstyle.\n  a { color: red }\n")).toBe(zamn`
      script
        if (a < b) { go() }
      /script
      style
        a { color: red }
      /style
    `);
  });

  test("tags inside become HTML", async () => {
    expect(await pug("script(type='text/x-template')\n  .card(title='a & b')\n    p Hi\n    br\n")).toBe(zamn`
      script(type="text/x-template")
        <div class="card" title="a &amp; b"><p>Hi</p><br></div>
      /script
    `);
  });
});

describe("reported", () => {
  test("conditionals keep their branches", async () => {
    expect(await reported("if user\n  p= user.name\nelse\n  p Guest\n")).toEqual({
      code: zamn`
        // TODO UNSUPPORTED_CONDITIONAL: if user
        p= user.name
        // TODO UNSUPPORTED_CONDITIONAL: else
        p Guest
      `,
      codes: ["UNSUPPORTED_CONDITIONAL"],
    });
  });

  test("loops, case, mixins, includes and blocks", async () => {
    const { code, codes } = await reported(zamn`
      each item in items
        li= item
      case x
        when 1
          p one
      mixin card(title)
        .card= title
      +card('x')
      include header.pug
      extends layout.pug
      block content
        p Body
      :markdown
        # Hi
    `);
    expect(codes).toEqual([
      "UNSUPPORTED_EACH",
      "UNSUPPORTED_CASE",
      "UNSUPPORTED_CASE",
      "UNSUPPORTED_MIXIN",
      "UNSUPPORTED_MIXIN",
      "UNSUPPORTED_INCLUDE",
      "UNSUPPORTED_INCLUDE",
      "UNSUPPORTED_BLOCK",
      "UNSUPPORTED_FILTER",
    ]);
    expect(code).toBe(zamn`
      // TODO UNSUPPORTED_EACH: each item in items
      li= item
      // TODO UNSUPPORTED_CASE: case x
      // TODO UNSUPPORTED_CASE: when 1
      p one
      // TODO UNSUPPORTED_MIXIN: mixin card(title)
      .card= title
      // TODO UNSUPPORTED_MIXIN: +card('x')
      // TODO UNSUPPORTED_INCLUDE: include header.pug
      // TODO UNSUPPORTED_INCLUDE: extends layout.pug
      // TODO UNSUPPORTED_BLOCK: block content
      p Body
      // TODO UNSUPPORTED_FILTER: :markdown
    `);
  });

  test("code and interpolation", async () => {
    expect(await reported("- const a = 1\np!= html\np Hi #{name}!\n")).toEqual({
      code: zamn`
        // TODO UNSUPPORTED_CODE: - const a = 1
        // TODO UNSUPPORTED_CODE: p!= html
        p
        // TODO UNSUPPORTED_INTERPOLATION: p Hi #{name}!
        p Hi #\\{name\\}!
      `,
      codes: ["UNSUPPORTED_CODE", "UNSUPPORTED_CODE", "UNSUPPORTED_INTERPOLATION"],
    });
  });

  test("attribute values that are code, and &attributes", async () => {
    expect(await reported("a(href=url + '/x' class=['a'])&attributes(attrs) x\n")).toEqual({
      code: zamn`
        // TODO UNSUPPORTED_ATTRIBUTE_VALUE: href=url + '/x'
        // TODO UNSUPPORTED_ATTRIBUTE_VALUE: class=['a']
        // TODO UNSUPPORTED_ATTRIBUTES_BLOCK: &attributes(attrs)
        a x
      `,
      codes: ["UNSUPPORTED_ATTRIBUTE_VALUE", "UNSUPPORTED_ATTRIBUTE_VALUE", "UNSUPPORTED_ATTRIBUTES_BLOCK"],
    });
  });

  test("a TODO from inside text goes before its statement", async () => {
    expect((await reported("ul\n  li Hi #[a(href=url) x]\n")).code).toBe(zamn`
      ul {
        // TODO UNSUPPORTED_ATTRIBUTE_VALUE: href=url
        li Hi #{a x}
      }
    `);
  });

  test("doctypes other than html", async () => {
    expect((await reported("doctype strict\n")).codes).toEqual(["UNSUPPORTED_DOCTYPE"]);
    expect(await pug("doctype\n")).toBe("doctype html\n");
  });

  test("a syntax error is an error, with no output", () => {
    const { code, diagnostics } = convert("div(\n", { from: "pug" });
    expect(code).toBe("");
    expect(diagnostics.map((d) => [d.code, d.severity, d.line])).toEqual([["PARSE_ERROR", "error", 2]]);
  });
});
