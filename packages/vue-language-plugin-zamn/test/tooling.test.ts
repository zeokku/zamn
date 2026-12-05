// What Vue's compiler reads from `compileForTooling`, and how positions map
// back. The HTML and its segments are tested in crates/zamn_codegen.
import { expect, test } from "bun:test";
import { Glob } from "bun";
import { resolve } from "node:path";
import { parse as parseSfc } from "vue/compiler-sfc";
import { compile, compileForTooling } from "zamn";
import { toSourceOffset } from "../dist/segments.js";

const fixtures = resolve(import.meta.dir, "../../../tests/fixtures");

/**
 * HTML as Vue's compiler reads it: elements with their attributes, text,
 * interpolations and comments, with character references resolved. The
 * classes of an element are joined into one attribute: they are separate
 * here, so that each maps to its own `.class`. A doctype is left out, as here.
 */
function vueTree(html: string): unknown {
  // Errors don't matter here (duplicate classes, expressions that aren't
  // JavaScript): only what Vue reads.
  const { descriptor } = parseSfc(`<template>${html.replace(/^<!DOCTYPE [^>]*>/, "")}</template>`);
  const tree = (node: any): unknown => {
    switch (node.type) {
      case 1: {
        const props: string[] = [];
        const classes: string[] = [];
        for (const prop of node.props) {
          if (prop.type === 7) props.push(`${prop.rawName}=${prop.exp?.content ?? ""}`);
          else if (prop.name === "class") classes.push(prop.value?.content ?? "");
          else props.push(prop.value ? `${prop.name}=${prop.value.content}` : prop.name);
        }
        if (classes.length) props.unshift(`class=${classes.join(" ")}`);
        return { tag: node.tag, props, children: node.children.map(tree) };
      }
      case 2:
        return node.content;
      case 3:
        return `<!--${node.content}-->`;
      case 5:
        return `{{${node.content.content}}}`;
      default:
        throw new Error(`unexpected node type ${node.type}`);
    }
  };
  return descriptor.template!.ast!.children.map(tree);
}

for (const file of new Glob("{braces,zamn}/**/*.zamn").scanSync(fixtures)) {
  test(`fixture ${file}: Vue reads the HTML as it reads compile()'s`, async () => {
    const source = await Bun.file(resolve(fixtures, file)).text();
    const { html, diagnostics } = compileForTooling(source);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(vueTree(html)).toEqual(vueTree(compile(source).code));
  });
}

test("an offset between segments belongs to the end of the one before", () => {
  const source = "p= message";
  const { html, segments } = compileForTooling(source);
  expect(html).toBe("<p>{{ message }}</p>");
  expect(toSourceOffset(segments, html.indexOf(" }}") + 2)).toBe(source.length);
  expect(toSourceOffset(segments, html.length)).toBe(source.length);
});

test("an end offset at the start of a segment belongs to the one before", () => {
  const source = "b x\ni y";
  const { html, segments } = compileForTooling(source);
  expect(html).toBe("<b>x</b><i>y</i>");
  const between = html.indexOf("<i>");
  expect(toSourceOffset(segments, between)).toBe(source.indexOf("i"));
  expect(toSourceOffset(segments, between, "end")).toBe(source.indexOf("x") + 1);
});

test("a comment maps so that offsets counted from <!-- land in its text", () => {
  for (const source of ["//! @vue-generic {T}\nList", "/*! @vue-generic {T} */\nList"]) {
    const { html, segments } = compileForTooling(source);
    expect(html).toStartWith("<!-- @vue-generic {T}");
    const start = toSourceOffset(segments, html.indexOf("<!--"));
    expect(start + html.indexOf("{T}")).toBe(source.indexOf("{T}"));
  }
});
