// Markup trees in a form two equivalent pages share, to compare a page with
// what its zamn compiles to. It decodes entities; treats `x`, `x=""` and
// `x="x"` as the same boolean attribute; sorts attributes and classes;
// collapses whitespace outside `pre`, `textarea`, `script` and `style`,
// drops it next to block-level elements and comments and at the edges of a
// block, and moves it out of inline elements; compares `pre` without the
// line breaks at its end, of which the converter drops one; compares script and style content line by line
// without the indentation the lines share; and reads templates kept in a
// script (`text/x-template`, `text/template`) as HTML.
import { decodeHTML } from "entities/decode";
import { parseHtml } from "../src/html.ts";
import { BLOCK, PREFORMATTED, RAW, type MNode } from "../src/markup.ts";

type MElement = Extract<MNode, { type: "element" }>;

const lower = (s: string) => s.toLowerCase();

function attrs(el: MElement): string {
  return el.attrs
    .map(({ name, value }) => {
      if (value === undefined || value === "" || value === name) return name;
      if (name === "class") return `class="${value.split(/\s+/).filter(Boolean).sort().join(" ")}"`;
      return `${name}="${value.replace(/\s+/g, " ").trim()}"`;
    })
    .filter((a) => a !== 'class=""')
    .sort()
    .map((a) => ` ${a}`)
    .join("");
}

/** Raw content: its lines, trimmed at the end, without blank lines at either end or shared indentation. */
function rawContent(el: MElement): string[] {
  const text = el.children.map((c) => (c.type === "text" ? c.text : "")).join("");
  const type = el.attrs.find((a) => a.name === "type")?.value ?? "";
  if (/^text\/(?:x-)?template$/.test(type)) return canonical(parseHtml(text));
  const lines = text.split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines.at(-1)) lines.pop();
  const indent = Math.min(...lines.filter(Boolean).map((l) => l.match(/^\s*/)![0].length));
  return lines.map((l) => JSON.stringify(l.slice(indent)));
}

/** Preformatted content, exactly. */
function preContent(nodes: MNode[], top: boolean): string {
  let out = nodes
    .map((node, i) => {
      if (node.type === "text" || node.type === "mustache") {
        const text = top && i === 0 ? node.text.replace(/^\r?\n/, "") : node.text;
        return decodeHTML(text);
      }
      if (node.type === "element") return `<${node.name}${attrs(node)}>${preContent(node.children, false)}</${node.name}>`;
      return "";
    })
    .join("");
  if (top) out = out.replace(/\n+$/, "");
  return out;
}

type Item = { space: true } | { text: string; block: false } | { line: string; block: boolean };

/** Children as items: text runs and elements, with whitespace marked. */
function items(nodes: MNode[]): Item[] {
  const out: Item[] = [];
  for (const node of nodes) {
    if (node.type === "text" || node.type === "mustache") {
      const text = node.type === "mustache" ? node.text.replace(/\s+/g, " ") : decodeHTML(node.text);
      for (const piece of text.split(/([ \t\n\r\f]+)/)) {
        if (!piece) continue;
        out.push(/^[ \t\n\r\f]+$/.test(piece) ? { space: true } : { text: piece, block: false });
      }
    } else if (node.type === "comment") {
      out.push({ line: `<!--${node.text.trim()}-->`, block: true });
    } else if (node.type === "doctype") {
      out.push({ line: `<!doctype ${lower(node.value)}>`, block: true });
    } else if (node.type === "element") {
      const name = lower(node.name);
      const block = BLOCK.has(name) || RAW.has(name);
      const inner = block || PREFORMATTED.has(name) ? [] : items(node.children);
      // Whitespace at the edges of an inline element shows outside it.
      const lead = "space" in (inner[0] ?? {});
      const trail = "space" in (inner.at(-1) ?? {});
      if (lead) out.push({ space: true });
      out.push({ line: element(node), block });
      if (trail) out.push({ space: true });
    }
  }
  return out;
}

function element(el: MElement): string {
  const name = lower(el.name);
  const head = `<${el.name}${attrs(el)}>`;
  if (RAW.has(name)) return [head, ...rawContent(el).map((l) => `  ${l}`)].join("\n");
  if (PREFORMATTED.has(name)) return `${head}${JSON.stringify(preContent(el.children, true))}`;
  return [head, ...canonical(el.children).map((l) => `  ${l}`)].join("\n");
}

/** Siblings, one per line, with the whitespace that shows between them. */
export function canonical(nodes: MNode[]): string[] {
  const out: string[] = [];
  let space = false;
  // Whitespace shows only between two inline items; the edges count as blocks.
  let afterBlock = true;
  let text: string | null = null;
  const flush = () => {
    if (text !== null) out.push(JSON.stringify(text));
    text = null;
  };
  for (const item of items(nodes)) {
    if ("space" in item) {
      space = true;
      continue;
    }
    const shown = space && !afterBlock && !item.block ? " " : "";
    space = false;
    afterBlock = item.block;
    if ("text" in item) {
      text = (text ?? "") + shown + item.text;
      continue;
    }
    if (shown) text = (text ?? "") + shown;
    flush();
    out.push(...item.line.split("\n"));
  }
  flush();
  return out;
}
