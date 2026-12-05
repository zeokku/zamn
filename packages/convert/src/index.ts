// Converts pug, HTML and Vue files to zamn. It never throws: what it can't
// convert is reported, and left in the output as a `// TODO` comment.
import { Context, type Diagnostic, type Pos } from "./context.js";
import { parseHtml } from "./html.js";
import { Markup } from "./markup.js";
import { print } from "./print.js";
import { convertPug } from "./pug.js";
import { findTemplate, parseVueTemplate } from "./vue.js";

export type { Diagnostic } from "./context.js";

export type From = "pug" | "html" | "vue" | "vue-template";

export interface ConvertOptions {
  /**
   * `pug` and `html` take a template or a page. `vue` takes a whole `.vue`
   * file and rewrites its root `<template>` as `lang="zamn"`, leaving the
   * rest as it is. `vue-template` takes the content of a Vue `<template>`.
   */
  from: From;
}

export interface ConvertResult {
  /** zamn; for `vue`, the whole file. Empty when there are errors. */
  code: string;
  /** Errors (no output) and warnings (a `// TODO` in the output). */
  diagnostics: Diagnostic[];
}

const identity = (p: Pos) => p;

/** A template in zamn, or `null` when its source can't be parsed. */
function template(source: string, from: Exclude<From, "vue">, ctx: Context, offset = identity): string | null {
  if (from === "pug") {
    const statements = convertPug(source, ctx, offset);
    return statements && print(statements);
  }
  const nodes = from === "html" ? parseHtml(source, offset) : parseVueTemplate(source, ctx, offset);
  return print(new Markup(ctx).statements(nodes));
}

/** Content lines without the indentation they share, and how much that was. */
function dedent(text: string): { text: string; indent: number } {
  const lines = text.split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)![0].length));
  if (!Number.isFinite(indent) || !indent) return { text, indent: 0 };
  return { text: lines.map((l) => l.slice(indent)).join("\n"), indent };
}

function convertSfc(source: string, ctx: Context): string | null {
  const found = findTemplate(source);
  if (typeof found === "string") {
    ctx.error("TEMPLATE_NOT_FOUND", found, { line: 1, column: 1 });
    return null;
  }
  const lang = found.lang?.value?.content ?? "html";
  const at = found.element.loc.start;
  if (lang === "zamn") {
    ctx.error("ALREADY_ZAMN", "The template is zamn already.", { line: at.line, column: at.column });
    return null;
  }
  if (lang !== "html" && lang !== "pug") {
    ctx.error("UNSUPPORTED_TEMPLATE_LANG", `Templates in \`${lang}\` can't be converted.`, { line: at.line, column: at.column });
    return null;
  }
  const inner = found.element.innerLoc!.start;
  const content = source.slice(found.start, found.end).replace(/\r\n?/g, "\n");
  const { text, indent } = lang === "pug" ? dedent(content) : { text: content, indent: 0 };
  // Content positions to file positions.
  const offset = (p: Pos): Pos => ({
    line: inner.line + p.line - 1,
    column: (p.line === 1 ? inner.column - 1 : 0) + p.column + indent,
  });
  const code = template(text, lang, ctx, offset);
  if (code === null) return null;
  const startTag = found.lang
    ? source.slice(found.element.loc.start.offset, found.lang.loc.start.offset) +
      'lang="zamn"' +
      source.slice(found.lang.loc.end.offset, found.start)
    : `<template lang="zamn"${source.slice(found.element.loc.start.offset + "<template".length, found.start)}`;
  // The file keeps its line breaks.
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const body = `\n${code}`.replace(/\n/g, eol);
  return source.slice(0, found.element.loc.start.offset) + startTag + body + source.slice(found.end);
}

export function convert(source: string, options: ConvertOptions): ConvertResult {
  const ctx = new Context();
  let code: string | null;
  try {
    code =
      options.from === "vue"
        ? convertSfc(source, ctx)
        : template(source.replace(/^﻿/, "").replace(/\r\n?/g, "\n"), options.from, ctx);
  } catch (error) {
    ctx.error("INTERNAL_ERROR", `The converter failed: ${error instanceof Error ? error.message : String(error)}`, { line: 1, column: 1 });
    code = null;
  }
  const failed = code === null || ctx.diagnostics.some((d) => d.severity === "error");
  return { code: failed ? "" : code!, diagnostics: ctx.diagnostics };
}
