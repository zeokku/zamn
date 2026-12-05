import { describe, expect, test } from "bun:test";
import { compile } from "zamn";
import { zamn } from "../../../tests/zamn.ts";
import { parseHtml } from "../src/html.ts";
import { convert } from "../src/index.ts";
import { canonical } from "./dom.ts";
import { converted, expectFormatted } from "./helpers.ts";

/** Converts `html`, checks it gives the same page, and returns the zamn. */
async function roundTrip(html: string): Promise<string> {
  const { code, html: out } = await converted(html, { from: "html" });
  expect(canonical(parseHtml(out))).toEqual(canonical(parseHtml(html)));
  return code;
}

describe("layout", () => {
  test("a page", async () => {
    const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Hello</title>
    <style>
      h1 > em { color: tomato }
    </style>
  </head>
  <body>
    <h1 class="title">Hello, <em>world</em></h1>
    <ul>
      <li><a href="/">Home</a></li>
      <li><a href="/docs">Docs</a></li>
    </ul>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`;
    expect(await roundTrip(html)).toBe(zamn`
      doctype html
      html(lang="en") {
        head {
          meta(charset="utf-8")
          title Hello
          style
            h1 > em { color: tomato }
          /style
        }
        body {
          h1.title Hello, #{em world}
          ul {
            li: a(href="/") Home
            li: a(href="/docs") Docs
          }
          script(type="module" src="/main.js")
        }
      }
    `);
  });

  test("phrasing content goes on one line", async () => {
    expect(await roundTrip("<p>Some <b>bold</b> and <a href='/x'><i>nested</i> text</a>.</p>")).toBe(
      'p Some #{b bold} and #{a(href="/x") #{i nested} text}.\n',
    );
  });

  test("a lone inline child is a block expansion", async () => {
    expect(await roundTrip("<li><a href='/'><b>Home</b></a></li>")).toBe('li: a(href="/"): b Home\n');
  });

  test("whitespace between inline elements is a bare |", async () => {
    const html = "<div>\n  <span>a</span>\n  <span>b</span>\n  <p>c</p>\n</div>";
    expect(await roundTrip(html)).toBe(zamn`
      div {
        span a
        |
        span b
        p c
      }
    `);
  });

  test("text among blocks is a | line", async () => {
    const html = "<div>\n  Some <b>text</b>\n  <p>Para</p>\n  more\n</div>";
    expect(await roundTrip(html)).toBe(zamn`
      div {
        | Some #{b text}
        p Para
        | more
      }
    `);
  });

  test("whitespace at the edges of an inline element moves out of it", async () => {
    expect(await roundTrip("<p>a<b> bold </b>c</p>")).toBe("p a #{b bold} c\n");
  });

  test("whitespace collapses", async () => {
    expect(await roundTrip("<p>\n  a   lot\n  of\tspace\n</p>")).toBe("p a lot of space\n");
  });

  test("an empty element", async () => {
    expect(await roundTrip("<div></div><my-widget/><br/>")).toBe("div\nmy-widget\nbr\n");
  });
});

describe("text", () => {
  test("character references are kept as written", async () => {
    expect(await roundTrip("<p>a &amp; b &rarr; c&nbsp;d &#123; <b>&lt;tag&gt;</b></p>")).toBe(
      "p a &amp; b &rarr; c&nbsp;d &#123; #{b &lt;tag&gt;}\n",
    );
  });

  test("a bare & and < are escaped by zamn", async () => {
    expect(await roundTrip("<p>Tom & Jerry, a < b</p>")).toBe("p Tom & Jerry, a < b\n");
  });

  test("braces, #{ and #[ are escaped; mustaches are kept", async () => {
    const code = await roundTrip("<p>{a} #{b} #[c] }} {{ ok }} \\{</p>");
    expect(code).toBe("p \\{a\\} #\\{b\\} \\#[c] \\}\\} {{ ok }} \\\\{\n");
  });

  test("text that starts like syntax", async () => {
    for (const text of ["| x", ": x", "= x", "(x)", ".x", "#x", "// x", "/* x */", "doctype x"]) {
      await roundTrip(`<div><p>a</p>${text}</div>`);
      await roundTrip(`<p>${text}</p>`);
    }
  });

  test("a backslash before an inline element", async () => {
    expect(await roundTrip("<p>C:\\<b>dir</b></p>")).toBe("p C:&#92;#{b dir}\n");
  });
});

describe("pre and textarea", () => {
  test("lines and indentation are kept", async () => {
    const html = "<pre>\nfunction go() {\n  return <b>a</b> < b;\n}\n</pre>";
    expect(await roundTrip(html)).toBe(zamn`
      pre: |{
        function go() \\{
          return #{b a} < b;
        \\}
      }
    `);
  });

  test("blank lines at the edges become references", async () => {
    const code = await roundTrip("<pre>\n\n    a\n    b  \n\n</pre>");
    // The first line starts with a reference, so the lines share no indentation.
    expect(code).toBe(zamn`
      pre: |{
        &#10;    a
            b  &#10;
      }
    `);
  });

  test("shared indentation and trailing whitespace become references", async () => {
    expect(await roundTrip("<pre>  a\n    b \n  c</pre>")).toBe(zamn`
      pre: |{
        &#32; a
            b&#32;
          c
      }
    `);
  });

  test("one line", async () => {
    expect(await roundTrip("<pre>  x  </pre><textarea>a\n  b</textarea>")).toBe(zamn`
      pre &#32; x &#32;
      textarea: |{
        a
          b
      }
    `);
  });

  test("an inline element over two lines", async () => {
    expect(await roundTrip("<pre><b>a\nb</b> c</pre>")).toBe("pre #{b a&#10;b} c\n");
  });
});

describe("attributes", () => {
  test("values are decoded and quoted", async () => {
    expect(await roundTrip(`<a href="?a=1&amp;b=2" title='say "hi"' data-x='it&apos;s "q"'>x</a>`)).toBe(
      `a(href="?a=1&b=2" title='say "hi"' data-x='it\\'s "q"') x\n`,
    );
  });

  test("booleans and empty values", async () => {
    expect(await roundTrip(`<input checked disabled="" value="">`)).toBe(`input(checked disabled="" value="")\n`);
  });

  test("case is kept", async () => {
    expect(await roundTrip(`<svg viewBox="0 0 1 1"><linearGradient gradientUnits="x"/></svg>`)).toBe(
      'svg(viewBox="0 0 1 1"): linearGradient(gradientUnits="x")\n',
    );
  });

  test("more than three go one per line", async () => {
    expect(await roundTrip(`<a href="/" target="_blank" rel="noopener" title="t">x</a>`)).toBe(zamn`
      a(
        href="/"
        target="_blank"
        rel="noopener"
        title="t"
      ) x
    `);
  });

  test("a head wider than 80 columns goes one per line", async () => {
    const long = "x".repeat(60);
    expect(await roundTrip(`<div><img src="/${long}.png" alt="A picture"></div>`)).toBe(zamn`
      div: img(
        src="/${long}.png"
        alt="A picture"
      )
    `);
  });

  test("a value over several lines", async () => {
    const code = await roundTrip(`<div data-a="1" data-b="{\n      a: 1\n    }"></div>`);
    expect(code).toBe(zamn`
      div(
        data-a="1"
        data-b="{
          a: 1
        }"
      )
    `);
  });

  test("names zamn can't read bare are quoted", async () => {
    expect(await roundTrip(`<p a,b="1" (x)="2">y</p>`)).toBe(`p("a,b"="1" "(x)"="2") y\n`);
  });
});

describe("classes and ids", () => {
  test("shorthands, utility names included; div is implicit", async () => {
    expect(await roundTrip(`<div id="app" class="w-1/2 md:flex px-2.5 [&>*]:p-2 !mt-0 bg-(--brand)"></div>`)).toBe(
      "#app.w-1/2.md:flex.px-2.5.[&>*]:p-2.!mt-0.bg-(--brand)\n",
    );
  });

  test("names a shorthand can't hold stay an attribute", async () => {
    expect(await roundTrip(`<p class="a {b}" id="a b">x</p><p class="foo- 5">y</p>`)).toBe(
      'p(class="a {b}" id="a b") x\np(class="foo- 5") y\n',
    );
  });
});

describe("comments", () => {
  test("`<?...>` and `<!...>` are comments, as HTML reads them", async () => {
    expect(await roundTrip('<?xml version="1.0"?><!ELEMENT x><p>y</p>')).toBe('//!?xml version="1.0"?\n//!ELEMENT x\np y\n');
  });

  test("are written to the HTML", async () => {
    expect(await roundTrip("<!--a--><!-- b --><!--\n  c\n--><p>x</p>")).toBe("//!a\n/*! b */\n/*!\n  c\n*/\np x\n");
  });
});

describe("scripts and styles", () => {
  test("content is raw and re-indented", async () => {
    const html = "<script>\n    if (a < b && c) {\n      go();\n    }\n</script>";
    expect(await roundTrip(html)).toBe(zamn`
      script
        if (a < b && c) {
          go();
        }
      /script
    `);
  });
});

describe("reported", () => {
  const reported = async (html: string, codes: string[]) => {
    const { code, diagnostics } = convert(html, { from: "html" });
    expect(diagnostics.map((d) => d.code)).toEqual(codes);
    expect(compile(code).warnings).toEqual([]);
    await expectFormatted(code);
    return code;
  };

  test("a script with src and content", async () => {
    expect(await reported('<script src="/a.js">go()</script>', ["UNSUPPORTED_RAW"])).toBe(
      '// TODO UNSUPPORTED_RAW: <script src="/a.js">\nscript(src="/a.js")\n',
    );
  });

  test("a script holding its own closing line", async () => {
    expect(await reported("<script>\n/script\n</script>", ["RAW_CLOSE_IN_CONTENT"])).toBe(
      "// TODO RAW_CLOSE_IN_CONTENT: <script>\nscript\n/script\n",
    );
  });

  test("a tag name zamn can't write keeps its content", async () => {
    expect(await reported("<Form.Input><p>x</p></Form.Input>", ["INVALID_TAG_NAME"])).toBe(
      "// TODO INVALID_TAG_NAME: <Form.Input>\np x\n",
    );
  });

  test("a comment over several lines holding */", async () => {
    expect(await reported("<!-- a\n*/ -->", ["UNSUPPORTED_COMMENT"])).toBe("// TODO UNSUPPORTED_COMMENT: a\n");
  });

  test("diagnostics carry the position", () => {
    const { diagnostics } = convert('<p>x</p>\n  <script src="a.js">go()</script>', { from: "html" });
    expect(diagnostics).toEqual([
      { code: "UNSUPPORTED_RAW", severity: "warning", message: expect.any(String), line: 2, column: 3 },
    ]);
  });
});
