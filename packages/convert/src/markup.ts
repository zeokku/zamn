// HTML-like nodes (from htmlparser2, Vue's compiler, or the HTML in pug
// text) to the zamn tree. zamn writes no whitespace it is not given, so this
// decides which whitespace matters: it collapses outside `pre`, `textarea`,
// `script` and `style`, is dropped next to block-level elements and at the
// edges of a block, moves out of inline elements, and is written as a bare
// `|` or inside text everywhere else.
import { firstLine, type Context, type Pos } from "./context.js";
import { whitespaceRef } from "./escape.js";
import { isTagName } from "./names.js";
import { element, type Attr, type Body, type Element, type Inline, type Statement } from "./tree.js";

export interface MAttr {
  name: string;
  /** Decoded; absent when the attribute has no value. */
  value?: string;
}

export type MNode =
  | { type: "element"; name: string; attrs: MAttr[]; children: MNode[]; pos: Pos; source: string }
  /** Text as written: character references are not decoded. */
  | { type: "text"; text: string; pos: Pos }
  /** `{{ ... }}` as written. */
  | { type: "mustache"; text: string; pos: Pos }
  | { type: "comment"; text: string; pos: Pos }
  | { type: "doctype"; value: string; pos: Pos }
  /** An element already converted, such as pug's `#[...]` in text. */
  | { type: "zamn"; element: Element; pos: Pos };

type MElement = Extract<MNode, { type: "element" }>;

/** Elements next to which whitespace doesn't show. */
export const BLOCK = new Set(
  (
    "address article aside base blockquote body caption col colgroup dd details dialog div dl dt " +
    "fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html legend li " +
    "link main menu meta nav noscript ol optgroup option p pre search section summary table tbody td " +
    "tfoot th thead title tr ul"
  ).split(" "),
);
export const RAW = new Set(["script", "style"]);
export const PREFORMATTED = new Set(["pre", "textarea"]);

const WHITESPACE = /[ \t\n\r\f]+/g;
const lower = (name: string) => name.toLowerCase();

/**
 * `phrasing` goes in text; `inline` is a statement of its own that
 * whitespace still shows next to (a `textarea`, a component holding blocks);
 * whitespace next to `block` or at an `edge` doesn't show; and `transparent`
 * nodes (comments, scripts) are looked past.
 */
export type Kind = "phrasing" | "inline" | "block" | "transparent" | "edge";

function kind(node: MNode): Kind {
  if (node.type === "text" || node.type === "mustache" || node.type === "zamn") return "phrasing";
  if (node.type !== "element" || RAW.has(lower(node.name))) return "transparent";
  if (isPhrasing(node)) return "phrasing";
  return BLOCK.has(lower(node.name)) ? "block" : "inline";
}

/** The kind of an element by its name alone, taking its content as phrasing. */
export function elementKind(name: string): Kind {
  const tag = lower(name);
  if (RAW.has(tag)) return "transparent";
  if (BLOCK.has(tag)) return "block";
  return PREFORMATTED.has(tag) ? "inline" : "phrasing";
}

export const showsSpace = (k: Kind) => k === "phrasing" || k === "inline";

/** Whether a node can go inside text as `#{...}`. */
function isPhrasing(node: MNode): boolean {
  if (node.type === "text" || node.type === "mustache" || node.type === "zamn") return true;
  if (node.type !== "element") return false;
  const name = lower(node.name);
  return (
    !BLOCK.has(name) &&
    !RAW.has(name) &&
    !PREFORMATTED.has(name) &&
    isTagName(node.name) &&
    node.attrs.every((a) => !a.value?.includes("\n")) &&
    node.children.every(isPhrasing)
  );
}

const attrs = (node: MElement): Attr[] =>
  node.attrs.map((a) => (a.value === undefined ? { name: a.name } : { name: a.name, value: a.value }));

/** Inline content, trimmed, and whether whitespace was trimmed at each end. */
export interface Run {
  parts: Inline[];
  lead: boolean;
  trail: boolean;
}

export function run(nodes: MNode[]): Run {
  const parts: Inline[] = [];
  const text = (s: string) => {
    const last = parts.at(-1);
    if (typeof last !== "string") return void parts.push(s);
    parts[parts.length - 1] = last.endsWith(" ") && s.startsWith(" ") ? last + s.slice(1) : last + s;
  };
  for (const node of nodes) {
    if (node.type === "text" || node.type === "mustache") {
      text(node.text.replace(WHITESPACE, " "));
    } else if (node.type === "zamn") {
      parts.push(node.element);
    } else if (node.type === "element") {
      const inner = inlineElement(node);
      if (inner.lead) text(" ");
      parts.push(inner.element);
      if (inner.trail) text(" ");
    }
  }
  const first = parts[0];
  const lead = typeof first === "string" && first.startsWith(" ");
  if (lead) parts[0] = first.slice(1);
  const last = parts.at(-1);
  const trail = typeof last === "string" && last.endsWith(" ");
  if (trail) parts[parts.length - 1] = last.slice(0, -1);
  return { parts: parts.filter((p) => p !== ""), lead, trail };
}

/** `{{ expr }}` alone among whitespace: Vue's interpolation, written `= expr`. */
function soleMustache(nodes: MNode[]): string | undefined {
  const filled = nodes.filter((n) => n.type !== "text" || n.text.trim());
  const [only] = filled;
  if (filled.length !== 1 || only?.type !== "mustache") return undefined;
  return only.text.slice(2, -2).replace(WHITESPACE, " ").trim() || undefined;
}

/** The body for inline content: `tag: child` for a lone element. */
export function inlineBody(parts: Inline[]): Body {
  if (!parts.length) return { kind: "none" };
  const [only] = parts;
  if (parts.length === 1 && typeof only === "object") return { kind: "expand", child: only };
  return { kind: "inline", parts };
}

function inlineElement(node: MElement): { element: Element; lead: boolean; trail: boolean } {
  const { parts, lead, trail } = run(node.children);
  const expr = soleMustache(node.children);
  const body: Body = expr ? { kind: "expr", expr } : inlineBody(parts);
  return { element: element(node.name, attrs(node), body), lead, trail };
}

export class Markup {
  constructor(private readonly ctx: Context) {}

  /** Siblings as statements, with the `// TODO`s found in each before it. */
  statements(nodes: MNode[]): Statement[] {
    const out: Statement[] = [];
    const neighbour = (from: number, step: 1 | -1): Kind => {
      for (let i = from; i >= 0 && i < nodes.length; i += step) {
        const k = kind(nodes[i]!);
        if (k !== "transparent") return k;
      }
      return "edge";
    };
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      if (kind(node) !== "phrasing") {
        out.push(...this.statement(node));
        continue;
      }
      let end = i;
      while (end + 1 < nodes.length && kind(nodes[end + 1]!) === "phrasing") end++;
      out.push(...this.runStatements(nodes.slice(i, end + 1), neighbour(i - 1, -1), neighbour(end + 1, 1)));
      i = end;
    }
    return out;
  }

  /**
   * Phrasing content among block-level siblings: one `| text` line, or its
   * elements one per line with a bare `|` for each space between them.
   * Whitespace at either end is kept only where phrasing content lies
   * beyond the comments or scripts next to it.
   */
  runStatements(nodes: MNode[], before: Kind, after: Kind): Statement[] {
    const { parts, lead, trail } = run(nodes);
    const out: Statement[] = [];
    if (!parts.length) {
      if ((lead || trail) && showsSpace(before) && showsSpace(after)) out.push({ type: "space" });
      return out;
    }
    if (lead && showsSpace(before)) out.push({ type: "space" });
    if (parts.some((p) => typeof p === "string" && p.trim())) {
      out.push({ type: "text", parts });
    } else {
      for (const part of parts) out.push(typeof part === "string" ? { type: "space" } : part);
    }
    if (trail && showsSpace(after)) out.push({ type: "space" });
    return out;
  }

  private statement(node: MNode): Statement[] {
    switch (node.type) {
      case "comment":
        if (node.text.includes("\n") && node.text.includes("*/")) {
          const message = "A comment over several lines that holds `*/` can't be written in Zamn.";
          return [this.ctx.todo("UNSUPPORTED_COMMENT", message, node.pos, firstLine(node.text))];
        }
        return [{ type: "comment", buffered: true, text: node.text }];
      case "doctype":
        return [{ type: "doctype", value: node.value }];
      case "element":
        return this.element(node);
      case "zamn":
        return [node.element];
      default:
        return this.runStatements([node], "edge", "edge");
    }
  }

  element(node: MElement): Statement[] {
    if (!isTagName(node.name)) {
      const todo = this.ctx.todo(
        "INVALID_TAG_NAME",
        `Zamn can't write the tag name \`${node.name}\`; its content is kept.`,
        node.pos,
        firstLine(node.source),
      );
      return [todo, ...this.statements(node.children)];
    }
    const pending: Statement[] = [];
    const el = element(node.name, attrs(node), this.body(node, pending));
    return [...pending, el];
  }

  private body(node: MElement, pending: Statement[]): Body {
    const name = lower(node.name);
    if (RAW.has(name)) return this.raw(node, pending);
    if (PREFORMATTED.has(name)) return this.preformatted(node, pending);
    const expr = soleMustache(node.children);
    if (expr) return { kind: "expr", expr };
    if (node.children.every(isPhrasing)) return inlineBody(run(node.children).parts);
    return { kind: "children", children: this.statements(node.children) };
  }

  /** `script` and `style`: their text, unparsed. */
  private raw(node: MElement, pending: Statement[]): Body {
    const content = node.children.map((c) => (c.type === "text" ? c.text : "")).join("");
    const src = node.attrs.some((a) => /^(?:src|:src|v-bind:src)$/.test(a.name));
    const close = `/${lower(node.name)}`;
    if (src) {
      if (content.trim()) {
        pending.push(
          this.ctx.todo("UNSUPPORTED_RAW", "A script with `src` takes no content in Zamn; its content is left out.", node.pos, firstLine(node.source)),
        );
      }
      return { kind: "none" };
    }
    const lines = content.split("\n");
    if (lines.some((l) => l.trim() === close)) {
      pending.push(
        this.ctx.todo("RAW_CLOSE_IN_CONTENT", `A line \`${close}\` in the content would end it in Zamn; the content is left out.`, node.pos, firstLine(node.source)),
      );
      return { kind: "raw", lines: [] };
    }
    return { kind: "raw", lines };
  }

  /** `pre` and `textarea`: every character kept. */
  private preformatted(node: MElement, pending: Statement[]): Body {
    return preformattedBody(this.preLines(node.children, pending));
  }

  /** Preformatted nodes as lines of text and inline elements. */
  preLines(children: MNode[], pending: Statement[]): Inline[][] {
    const lines: Inline[][] = [[]];
    const add = (part: Inline) => {
      const line = lines.at(-1)!;
      const last = line.at(-1);
      if (typeof part === "string" && typeof last === "string") line[line.length - 1] = last + part;
      else line.push(part);
    };
    children.forEach((child, i) => {
      if (child.type === "text" || child.type === "mustache") {
        // HTML drops a line break straight after the start tag.
        const text = i === 0 ? child.text.replace(/^\r?\n/, "") : child.text;
        text.split("\n").forEach((piece, j) => {
          if (j) lines.push([]);
          if (piece) add(piece);
        });
      } else if (child.type === "zamn") {
        add(child.element);
      } else if (child.type === "element" && isPhrasing(child)) {
        add(preElement(child));
      } else {
        const excerpt = child.type === "element" ? firstLine(child.source) : child.type;
        pending.push(this.ctx.todo("UNSUPPORTED_IN_PRE", "Zamn can't write this inside preformatted text; it is left out.", child.pos, excerpt));
      }
    });
    return lines;
  }
}

/** An element inside `pre`: its whitespace kept as character references where zamn would trim it. */
function preElement(node: MElement): Element {
  const parts: Inline[] = node.children.flatMap((child): Inline[] => {
    if (child.type === "element") return [preElement(child)];
    if (child.type === "text" || child.type === "mustache") return [child.text.replace(/\n/g, "&#10;")];
    return [];
  });
  const first = parts[0];
  if (typeof first === "string") parts[0] = first.replace(/^[ \t]/, whitespaceRef);
  const last = parts.at(-1);
  if (typeof last === "string") parts[parts.length - 1] = last.replace(/[ \t]$/, whitespaceRef);
  return element(node.name, attrs(node), inlineBody(parts.filter((p) => p !== "")));
}

/** `|{ }` lines, or `| text`, for preformatted text among other children. */
export function preformattedStatement(lines: Inline[][]): Statement[] {
  const body = preformattedBody(lines);
  if (body.kind === "lines") return [{ type: "lines", lines: body.lines }];
  return body.kind === "inline" ? [{ type: "text", parts: body.parts }] : [];
}

const isBlank = (line: Inline[]) => line.every((p) => typeof p === "string" && !p);

/**
 * Lines of preformatted text as zamn keeps them: `|{ }` drops blank first
 * and last lines, the indentation the lines share and whitespace at the end
 * of a line, so those are written as character references.
 */
export function preformattedBody(input: Inline[][]): Body {
  const lines = input.map((line) => [...line]);
  // A line break at the very end doesn't show.
  if (lines.length > 1 && isBlank(lines.at(-1)!)) lines.pop();
  let leading = 0;
  while (leading < lines.length - 1 && isBlank(lines[leading]!)) leading++;
  let trailing = 0;
  while (trailing < lines.length - 1 - leading && isBlank(lines[lines.length - 1 - trailing]!)) trailing++;
  const kept = lines.slice(leading, lines.length - trailing);
  if (!kept.length || (kept.length === 1 && isBlank(kept[0]!))) return { kind: "none" };
  if (leading) kept[0]!.unshift("&#10;".repeat(leading));
  if (trailing) kept.at(-1)!.push("&#10;".repeat(trailing));
  for (const line of kept) {
    const last = line.at(-1);
    if (typeof last === "string") line[line.length - 1] = last.replace(/[ \t]$/, whitespaceRef);
  }
  const indent = (line: Inline[]) => {
    const first = line[0];
    return typeof first === "string" ? first.match(/^[ \t]*/)![0].length : 0;
  };
  const filled = kept.filter((l) => !isBlank(l));
  const common = Math.min(...filled.map(indent));
  if (common > 0) {
    const line = filled.find((l) => indent(l) === common)!;
    line[0] = (line[0] as string).replace(/^[ \t]/, whitespaceRef);
  }
  const merged = kept.map((line) => line.reduce<Inline[]>((acc, part) => {
    const last = acc.at(-1);
    if (typeof part === "string" && typeof last === "string") acc[acc.length - 1] = last + part;
    else acc.push(part);
    return acc;
  }, []));
  return merged.length === 1 ? { kind: "inline", parts: merged[0]! } : { kind: "lines", lines: merged };
}
