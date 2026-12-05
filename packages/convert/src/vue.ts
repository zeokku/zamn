// Vue templates to markup nodes with `@vue/compiler-dom`, which reads `{{ }}`
// as interpolation, so `{{ a < b }}` stays text. Whitespace is condensed as
// Vue condenses it, so what Vue drops is not written. Text, mustaches and
// attributes are taken from the source as written.
import {
  NodeTypes,
  parse,
  type AttributeNode,
  type DirectiveNode,
  type ElementNode,
  type TemplateChildNode,
} from "@vue/compiler-dom";
import { decodeHTMLAttribute } from "entities/decode";
import type { Context, Pos } from "./context.js";
import type { MAttr, MNode } from "./markup.js";

const at = (loc: { start: { line: number; column: number } }): Pos => ({
  line: loc.start.line,
  column: loc.start.column,
});

/** `name`, `name="value"` or `name=value`, as written. */
function attr(prop: AttributeNode | DirectiveNode): MAttr {
  const source = prop.loc.source;
  const eq = source.indexOf("=");
  const name = prop.type === NodeTypes.DIRECTIVE ? prop.rawName ?? source : prop.name;
  if (eq < 0) return { name };
  const raw = source.slice(eq + 1).trim();
  const quoted = /^(["']).*\1$/s.test(raw);
  return { name, value: decodeHTMLAttribute(quoted ? raw.slice(1, -1) : raw) };
}

function nodes(children: TemplateChildNode[], offset: (pos: Pos) => Pos): MNode[] {
  return children.flatMap((node): MNode[] => {
    const pos = offset(at(node.loc));
    switch (node.type) {
      case NodeTypes.ELEMENT: {
        const startTag = node.loc.source.slice(0, node.loc.source.indexOf(">") + 1);
        return [
          {
            type: "element",
            name: node.tag,
            attrs: node.props.map(attr),
            children: nodes(node.children, offset),
            pos,
            source: startTag,
          },
        ];
      }
      case NodeTypes.TEXT:
        return [{ type: "text", text: node.loc.source, pos }];
      case NodeTypes.INTERPOLATION:
        return [{ type: "mustache", text: node.loc.source, pos }];
      case NodeTypes.COMMENT:
        return [{ type: "comment", text: node.loc.source.replace(/^<!--/, "").replace(/-->$/, ""), pos }];
      default:
        return [];
    }
  });
}

/** The nodes of a template's content. */
export function parseVueTemplate(source: string, ctx: Context, offset: (pos: Pos) => Pos = (p) => p): MNode[] {
  const root = parse(source, {
    parseMode: "html",
    comments: true,
    onError: (error) => {
      const pos = error.loc ? offset(at(error.loc)) : { line: 1, column: 1 };
      ctx.diagnostics.push({ code: "PARSE_ERROR", severity: "warning", message: error.message, ...pos });
    },
    onWarn: () => {},
  });
  return nodes(root.children, offset);
}

export interface SfcTemplate {
  /** The root `<template>`. */
  element: ElementNode;
  lang: AttributeNode | undefined;
  /** Offsets of its content. */
  start: number;
  end: number;
}

/** The root `<template>` of a `.vue` file, or a reason why there is none. */
export function findTemplate(source: string): SfcTemplate | string {
  const root = parse(source, { parseMode: "sfc", onError: () => {} });
  const element = root.children.find(
    (n): n is ElementNode => n.type === NodeTypes.ELEMENT && n.tag === "template",
  );
  if (!element?.innerLoc) return "The file has no root `<template>`.";
  const end = element.loc.end.offset - "</template>".length;
  if (source.slice(end, element.loc.end.offset).toLowerCase() !== "</template>") {
    return "The root `<template>` has no `</template>`.";
  }
  const lang = element.props.find((p): p is AttributeNode => p.type === NodeTypes.ATTRIBUTE && p.name === "lang");
  return { element, lang, start: element.innerLoc.start.offset, end };
}
