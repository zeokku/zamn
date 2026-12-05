// The tree as zamn source, laid out as prettier-plugin-zamn lays it out with
// its default options, so formatting the output changes nothing: two-space
// indentation, one statement per line, children in `{ }` blocks, attributes
// one per line past three of them or past 80 columns.
import { escapeText } from "./escape.js";
import { isBareAttrName, isClassShorthand, isIdShorthand } from "./names.js";
import type { Attr, Element, Inline, Statement } from "./tree.js";

const TAB = 2;
const PRINT_WIDTH = 80;
const MAX_ATTRIBUTES_PER_LINE = 3;

/**
 * Columns a string takes in a terminal, as Prettier counts them: wide East
 * Asian characters and emoji take two, combining marks none.
 */
function stringWidth(text: string): number {
  if (/^[\x20-\x7e]*$/.test(text)) return text.length;
  let width = 0;
  for (const c of text) {
    if (/\p{M}/u.test(c)) continue;
    const code = c.codePointAt(0)!;
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x1f300 && code <= 0x1f64f) ||
      (code >= 0x1f900 && code <= 0x1f9ff) ||
      (code >= 0x20000 && code <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

const leading = (line: string) => line.match(/^[ \t]*/)![0].length;

/** Lines without their common indentation or trailing whitespace, as Prettier re-indents them. */
function dedent(lines: string[]): string[] {
  const trimmed = lines.map((l) => l.trimEnd());
  const base = Math.min(...trimmed.filter(Boolean).map(leading));
  return trimmed.map((l) => (l ? l.slice(base) : ""));
}

function trimBlank(lines: string[]): string[] {
  let from = 0;
  let to = lines.length;
  while (from < to && !lines[from]!.trim()) from++;
  while (to > from && !lines[to - 1]!.trim()) to--;
  return lines.slice(from, to);
}

/** A quoted string: `"` unless `'` needs fewer escapes, as Prettier picks. */
function quote(value: string): string {
  const count = (q: string) => value.split(q).length - 1;
  const q = count('"') > count("'") ? "'" : '"';
  return q + value.replace(/\\/g, "\\\\").replaceAll(q, `\\${q}`) + q;
}

/** An attribute as lines: a value may span lines. */
function attrLines(attr: Attr): string[] {
  const name = isBareAttrName(attr.name) ? attr.name : quote(attr.name);
  if (attr.value === undefined) return [name];
  const [first, ...rest] = `${name}${attr.unescaped ? "!=" : "="}${quote(attr.value)}`.split("\n");
  return [first!, ...(rest.length ? dedent(rest) : [])];
}

/** Tag, `#id`, `.class` shorthands and the attributes left. */
function headParts(el: Element): { tag: string; attrs: string[][] } {
  const rest: Attr[] = [];
  let id = "";
  const classes: string[] = [];
  for (const attr of el.attrs) {
    const plain = attr.value !== undefined && !attr.unescaped;
    if (attr.name === "class" && plain) {
      const names = attr.value!.split(/\s+/).filter(Boolean);
      if (names.every(isClassShorthand)) {
        classes.push(...names);
        continue;
      }
    }
    if (attr.name === "id" && plain && !id && isIdShorthand(attr.value!)) {
      id = attr.value!;
      continue;
    }
    rest.push(attr);
  }
  const shorthand = (id ? `#${id}` : "") + classes.map((c) => `.${c}`).join("");
  const tag = (el.name === "div" && shorthand ? "" : el.name) + shorthand;
  return { tag, attrs: rest.map(attrLines) };
}

/**
 * The head as lines, the first one unindented, and the column after it.
 * `column` is the indentation of the line, `start` where the element starts.
 */
function head(el: Element, column: number, start: number, flat: boolean): [string[], number] {
  const { tag, attrs } = headParts(el);
  if (!attrs.length) return [[tag], start + stringWidth(tag)];
  const text = `${tag}(${attrs.map((a) => a.join("\n")).join(" ")})`;
  const multiline = attrs.some((a) => a.length > 1);
  const wrap =
    multiline ||
    (!flat && (attrs.length > MAX_ATTRIBUTES_PER_LINE || start + stringWidth(text) > PRINT_WIDTH));
  if (!wrap) return [[text], start + stringWidth(text)];
  const pad = " ".repeat(column + TAB);
  const lines = attrs.flatMap((a) => a.map((line) => (line ? pad + line : "")));
  return [[`${tag}(`, ...lines, `${" ".repeat(column)})`], column + 1];
}

/** Text with inline elements, on one line. */
function render(parts: Inline[], inElement = false): string {
  return parts
    .map((part, i) => {
      if (typeof part !== "string") return `#{${flat(part)}}`;
      let text = escapeText(part);
      // `\` before `#{` or before the `}` of `#{...}` would escape it.
      const last = i === parts.length - 1;
      if (text.endsWith("\\") && ((last && inElement) || (!last && typeof parts[i + 1] !== "string"))) {
        text = `${text.slice(0, -1)}&#92;`;
      }
      return text;
    })
    .join("");
}

/** Text as zamn reads it after a tag or a `|`: trimmed. */
const inline = (parts: Inline[], inElement = false) => render(parts, inElement).trim();

/** An element inside `#{...}`, which stays on one line. */
function flat(el: Element): string {
  const text = head(el, 0, 0, true)[0].join("\n");
  const { body } = el;
  switch (body.kind) {
    case "expr":
      return `${text}= ${body.expr}`;
    case "inline": {
      const content = inline(body.parts, true);
      return content ? `${text} ${content}` : text;
    }
    case "expand":
      return `${text}: ${flat(body.child)}`;
    default:
      return text;
  }
}

/** `|{`, the lines one level deeper, and `}` at `column`. */
function textBlock(lines: string[], column: number): string[] {
  if (!lines.length) return ["|{}"];
  const pad = " ".repeat(column + TAB);
  return ["|{", ...lines.map((l) => (l ? pad + l : "")), `${" ".repeat(column)}}`];
}

/** Lines of `|{ }`: zamn strips only the indentation they share, which they never do. */
const linesText = (lines: Inline[][]) => lines.map((parts) => render(parts).trimEnd());

/** Joins `rest` onto the last of `lines`. */
function append(lines: string[], rest: string[]): string[] {
  if (!rest.length) return lines;
  const [first, ...more] = rest;
  return [...lines.slice(0, -1), lines.at(-1)! + first, ...more];
}

function comment(buffered: boolean, text: string): string[] {
  const block = text.includes("\n") || /\s$/.test(text);
  // `// !x` keeps a silent comment silent.
  const body = !buffered && text.startsWith("!") ? ` ${text}` : text;
  const marker = buffered ? "!" : "";
  return (block ? `/*${marker}${body}*/` : `//${marker}${body}`).split("\n");
}

/** A statement as lines: the first one unindented, the others indented. */
function statement(node: Statement, column: number, start = column): string[] {
  switch (node.type) {
    case "text": {
      const text = inline(node.parts);
      return [text ? `| ${text}` : "|"];
    }
    case "space":
      return ["|"];
    case "lines":
      return textBlock(linesText(node.lines), column);
    case "expr":
      return [`= ${node.expr}`];
    case "comment":
      return comment(node.buffered, node.text);
    case "doctype":
      return [`doctype ${node.value}`];
    case "todo":
      return [`// TODO ${node.code}: ${node.excerpt.replace(/\s+/g, " ").trim()}`];
    case "element":
      return elementLines(node, column, start);
  }
}

function elementLines(el: Element, column: number, start: number): string[] {
  const [lines, end] = head(el, column, start, false);
  let { body } = el;
  const [only] = body.kind === "children" ? body.children : [];
  if (body.kind === "children" && body.children.length === 1 && only?.type === "text") {
    body = { kind: "inline", parts: only.parts };
  }
  switch (body.kind) {
    case "none":
      return lines;
    case "expr":
      return append(lines, [`= ${body.expr}`]);
    case "inline": {
      const text = inline(body.parts);
      return text ? append(lines, [` ${text}`]) : lines;
    }
    case "expand":
      return append(lines, prefix(": ", statement(body.child, column, end + 2)));
    case "lines":
      return append(lines, prefix(": ", textBlock(linesText(body.lines), column)));
    case "raw": {
      const pad = " ".repeat(column + TAB);
      const content = trimBlank(dedent(body.lines)).map((l) => (l ? pad + l : ""));
      return [...lines, ...content, `${" ".repeat(column)}/${el.name}`];
    }
    case "children":
      if (!body.children.length) return append(lines, [" {}"]);
      return [...append(lines, [" {"]), ...block(body.children, column + TAB), `${" ".repeat(column)}}`];
  }
}

const prefix = (text: string, [first, ...rest]: string[]) => [text + first, ...rest];

/** Siblings, one per line, indented by `column`. */
function block(nodes: Statement[], column: number): string[] {
  const pad = " ".repeat(column);
  return nodes.flatMap((node) => {
    const [first, ...rest] = statement(node, column);
    return [pad + first, ...rest];
  });
}

export function print(nodes: Statement[]): string {
  return nodes.length ? `${block(nodes, 0).join("\n")}\n` : "";
}
