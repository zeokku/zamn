// pug to the zamn tree, from pug-parser's AST (see NOTES.md for its shape).
// pug text is HTML, so `| a <b>x</b>` gives an inline `b`; tags in
// `script` and `style` are written as HTML into their raw content. Logic,
// mixins, includes and filters have no zamn form: they are reported and
// left as `// TODO` comments, with what they hold kept below them.
import lex from "pug-lexer";
import parse, { type Block, type Code, type Node, type PugAttr, type Tag, type Text } from "pug-parser";
import { firstLine, type Context, type Pos } from "./context.js";
import { parseHtml } from "./html.js";
import { stringLiteral } from "./js-string.js";
import {
  elementKind,
  inlineBody,
  Markup,
  PREFORMATTED,
  RAW,
  preformattedBody,
  preformattedStatement,
  run,
  showsSpace,
  type Kind,
  type MNode,
} from "./markup.js";
import { isTagName } from "./names.js";
import { element, type Attr, type Body, type Element, type Inline, type Statement } from "./tree.js";

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
/** pug's doctype shortcuts other than `html`: zamn writes `doctype X` as `<!DOCTYPE X>`. */
const DOCTYPE_SHORTCUTS = new Set(["xml", "transitional", "strict", "frameset", "1.1", "basic", "mobile", "plist"]);

interface Mode {
  pre: boolean;
}

const isNewline = (node: Node) => node.type === "Text" && node.val === "\n";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** What a JavaScript attribute value means to zamn. */
type Value = { kind: "string"; value: string } | { kind: "true" } | { kind: "drop" } | { kind: "code" };

function value(val: string | true): Value {
  if (val === true || val === "true") return { kind: "true" };
  const string = stringLiteral(val);
  if (string !== undefined) return { kind: "string", value: string };
  const s = val.trim();
  if (s === "false" || s === "null" || s === "undefined") return { kind: "drop" };
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return { kind: "string", value: s };
  return { kind: "code" };
}

export class Pug {
  private readonly markup: Markup;
  private readonly lines: string[];

  constructor(
    private readonly ctx: Context,
    source: string,
    private readonly offset: (pos: Pos) => Pos,
  ) {
    this.markup = new Markup(ctx);
    this.lines = source.split("\n");
  }

  /**
   * `#{x}` or `!{x}` in text. pug-parser marks a tag's `= x` as inline
   * too (`parseCode(true)`), so the source at the node tells them apart.
   */
  private isInterpolation(node: Code): boolean {
    return /^[#!]\{/.test((this.lines[node.line - 1] ?? "").slice((node.column ?? 1) - 1));
  }

  /** `= x` on its own: escaped output. */
  private isOutput(node: Code): boolean {
    return node.buffer && node.mustEscape && !this.isInterpolation(node);
  }

  /** `#[...]` inside text: a tag on the line of the text around it. */
  private isInlineTag(nodes: Node[], i: number): boolean {
    const node = nodes[i]!;
    if (node.type !== "Tag" && node.type !== "InterpolatedTag") return false;
    const near = (other: Node | undefined) =>
      (other?.type === "Text" && !other.isHtml && !isNewline(other)) ||
      (other?.type === "Code" && this.isInterpolation(other));
    const prev = nodes[i - 1];
    const next = nodes[i + 1];
    return (near(prev) && prev!.line === node.line) || (near(next) && next!.line === node.line);
  }

  private isTextish(nodes: Node[], i: number): boolean {
    const node = nodes[i]!;
    if (node.type === "Text") return !node.isHtml;
    if (node.type === "Code") return this.isInterpolation(node);
    return this.isInlineTag(nodes, i);
  }

  private pos(node: { line: number; column?: number }): Pos {
    return this.offset({ line: node.line, column: node.column ?? 1 });
  }

  private excerpt(node: { line: number }): string {
    return firstLine(this.lines[node.line - 1] ?? "");
  }

  private todo(code: string, message: string, node: { line: number; column?: number }, excerpt = this.excerpt(node)) {
    return this.ctx.todo(code, message, this.pos(node), excerpt);
  }

  /** Statements, each preceded by the `// TODO`s found in it. */
  block(nodes: Node[], mode: Mode): Statement[] {
    const out: Statement[] = [];
    for (let i = 0; i < nodes.length; i++) {
      if (this.isTextish(nodes, i)) {
        let end = i;
        while (end + 1 < nodes.length && this.isTextish(nodes, end + 1)) end++;
        const pending: Statement[] = [];
        const before = this.kindOf(nodes, i - 1, -1);
        const after = this.kindOf(nodes, end + 1, 1);
        const statements = this.textRun(nodes.slice(i, end + 1), mode, before, after, pending);
        out.push(...pending, ...statements);
        i = end;
        continue;
      }
      const pending: Statement[] = [];
      const statements = this.node(nodes[i]!, mode, pending);
      out.push(...pending, ...statements);
    }
    return out;
  }

  /** How whitespace next to the sibling at `i` (and beyond comments) shows. */
  private kindOf(nodes: Node[], i: number, step: 1 | -1): Kind {
    for (; i >= 0 && i < nodes.length; i += step) {
      const node = nodes[i]!;
      if (node.type === "Comment" || node.type === "BlockComment") continue;
      if (node.type !== "Tag") return "block";
      const k = elementKind(node.name);
      if (k !== "transparent") return k;
    }
    return "edge";
  }

  private node(node: Node, mode: Mode, pending: Statement[]): Statement[] {
    switch (node.type) {
      case "Block":
        return this.block(node.nodes, mode);
      case "NamedBlock":
        return [this.todo("UNSUPPORTED_BLOCK", "zamn has no template inheritance.", node), ...this.block(node.nodes, mode)];
      case "Tag":
      case "InterpolatedTag":
        return this.tag(node, mode, pending);
      case "Text":
        // A line that starts with `<` is HTML.
        return this.markup.statements(parseHtml(node.val, (p) => this.lineOffset(node, p)));
      case "Code":
        return this.code(node);
      case "Comment":
        return [this.comment(node.buffer, node.val, node)];
      case "BlockComment": {
        const text = node.val + node.block.nodes.map((n) => (n.type === "Text" ? n.val : "")).join("");
        return [this.comment(node.buffer, text, node)];
      }
      case "Doctype": {
        const val = node.val.trim();
        if (!val || val.toLowerCase() === "html") return [{ type: "doctype", value: "html" }];
        if (DOCTYPE_SHORTCUTS.has(val.toLowerCase())) {
          return [this.todo("UNSUPPORTED_DOCTYPE", `zamn writes HTML5 only; pug's \`doctype ${val}\` has no equivalent.`, node)];
        }
        return [{ type: "doctype", value: val }];
      }
      case "Conditional": {
        const out = [this.todo("UNSUPPORTED_CONDITIONAL", "zamn has no conditionals: use your framework's (`v-if`).", node)];
        out.push(...this.block(node.consequent.nodes, mode));
        const alt = node.alternate;
        if (alt?.type === "Conditional") out.push(...this.node(alt, mode, pending));
        else if (alt) out.push({ type: "todo", code: "UNSUPPORTED_CONDITIONAL", excerpt: "else" }, ...this.block(alt.nodes, mode));
        return out;
      }
      default: {
        const [code, message] = this.unsupported(node.type);
        const out = [this.todo(code, message, node)];
        // A filter's block is its input, not markup.
        if (node.block && code !== "UNSUPPORTED_FILTER") out.push(...this.block(node.block.nodes, mode));
        if (node.alternate) out.push({ type: "todo", code, excerpt: "else" }, ...this.block(node.alternate.nodes, mode));
        return out;
      }
    }
  }

  private unsupported(type: string): [string, string] {
    switch (type) {
      case "Case":
      case "When":
        return ["UNSUPPORTED_CASE", "zamn has no `case`: use your framework's conditionals."];
      case "Each":
      case "EachOf":
      case "While":
        return ["UNSUPPORTED_EACH", "zamn has no loops: use your framework's (`v-for`)."];
      case "Mixin":
      case "MixinBlock":
      case "YieldBlock":
        return ["UNSUPPORTED_MIXIN", "zamn has no mixins: use components."];
      case "Filter":
      case "IncludeFilter":
        return ["UNSUPPORTED_FILTER", "zamn has no filters."];
      default:
        return ["UNSUPPORTED_INCLUDE", "zamn has no includes or template inheritance: use components."];
    }
  }

  /** Positions inside a node's text, as positions in the file. */
  private lineOffset(node: { line: number; column?: number }, p: Pos): Pos {
    return this.offset(p.line === 1 ? { line: node.line, column: (node.column ?? 1) + p.column - 1 } : { line: node.line + p.line - 1, column: p.column });
  }

  private code(node: Code): Statement[] {
    if (this.isOutput(node)) return [{ type: "expr", expr: node.val.trim() }];
    const message = node.buffer
      ? "zamn has no unescaped output: use your framework's (`v-html`)."
      : "zamn runs no code: compute values in your component.";
    return [this.todo("UNSUPPORTED_CODE", message, node)];
  }

  private comment(buffered: boolean, text: string, node: Node): Statement {
    const value = text.replace(/[ \t]+$/, "");
    if (value.includes("\n") && value.includes("*/")) {
      if (buffered) return this.todo("UNSUPPORTED_COMMENT", "A comment over several lines that holds `*/` can't be written in zamn.", node);
      return { type: "comment", buffered, text: value.replaceAll("*/", "* /") };
    }
    return { type: "comment", buffered, text: value };
  }

  private attrs(tag: Tag, pending: Statement[]): Attr[] {
    const out: Attr[] = [];
    for (const attr of tag.attrs) {
      const v = value(attr.val);
      if (v.kind === "true") out.push({ name: attr.name });
      else if (v.kind === "string") {
        out.push({ name: attr.name, value: v.value, unescaped: !attr.mustEscape && /[&<>"]/.test(v.value) });
      } else if (v.kind === "code") {
        pending.push(this.attrTodo(attr));
      }
    }
    for (const block of tag.attributeBlocks) {
      pending.push(this.todo("UNSUPPORTED_ATTRIBUTES_BLOCK", "zamn has no `&attributes`: use `v-bind`.", tag, `&attributes(${block.val})`));
    }
    return out;
  }

  private attrTodo(attr: PugAttr): Statement {
    return this.todo(
      "UNSUPPORTED_ATTRIBUTE_VALUE",
      `The value of \`${attr.name}\` is JavaScript, which zamn doesn't run: bind it instead (\`:${attr.name}\`).`,
      attr,
      `${attr.name}=${attr.val}`,
    );
  }

  private tag(node: Tag, mode: Mode, pending: Statement[]): Statement[] {
    const children = node.block.nodes;
    if (node.type === "InterpolatedTag" || !isTagName(node.name)) {
      const todo =
        node.type === "InterpolatedTag"
          ? this.todo("UNSUPPORTED_INTERPOLATION", "zamn has no tag names from code: use `component(:is=...)`.", node)
          : this.todo("INVALID_TAG_NAME", `zamn can't write the tag name \`${node.name}\`; its content is kept.`, node);
      return [todo, ...this.block(children, mode)];
    }
    const attrs = this.attrs(node, pending);
    if (VOID.has(node.name.toLowerCase()) && children.length) {
      pending.push(this.voidTodo(node));
      return [element(node.name, attrs)];
    }
    return [element(node.name, attrs, this.body(node, mode, pending))];
  }

  private voidTodo(node: Tag): Statement {
    return this.todo("VOID_CONTENT", `\`${node.name}\` is a void element in HTML and takes no content; its content is left out.`, node);
  }

  private body(node: Tag, mode: Mode, pending: Statement[]): Body {
    const name = node.name.toLowerCase();
    const children = node.block.nodes;
    if (RAW.has(name)) return this.raw(node, pending);
    const pre = mode.pre || PREFORMATTED.has(name);
    if (!children.length) return { kind: "none" };
    const only = children.length === 1 ? children[0] : undefined;
    if (only?.type === "Code" && !this.isInterpolation(only)) {
      if (this.isOutput(only)) return { kind: "expr", expr: only.val.trim() };
      pending.push(...this.code(only));
      return { kind: "none" };
    }
    if (only?.type === "Tag" && only.line === node.line && !pre) {
      const statements = this.tag(only, mode, pending);
      const [child] = statements;
      if (statements.length === 1 && child?.type === "element") return { kind: "expand", child };
      return { kind: "children", children: statements };
    }
    if (children.every((_, i) => this.isTextish(children, i))) {
      const lines = this.textLines(children, pending);
      if (pre) return preformattedBody(this.preLines(lines, pending));
      if (lines.length === 1) return inlineBody(run(lines[0]!).parts);
      if (node.textOnly) return this.textBlock(lines);
    }
    return { kind: "children", children: this.block(children, { pre }) };
  }

  /** `tag.` text outside `pre`: one `|{ }` line per line of text, indented as written. */
  private textBlock(lines: MNode[][]): Body {
    const parts = lines.map((line) => {
      const { parts } = run(line);
      const [first] = line;
      const indent = first?.type === "text" ? first.text.match(/^[ \t]*/)![0] : "";
      if (!indent || !parts.length) return parts;
      return typeof parts[0] === "string" ? [indent + parts[0], ...parts.slice(1)] : [indent, ...parts];
    });
    while (parts.length && !parts[0]!.length) parts.shift();
    while (parts.length && !parts.at(-1)!.length) parts.pop();
    if (parts.length <= 1) return inlineBody(parts[0] ?? []);
    return { kind: "lines", lines: parts };
  }

  /** Text nodes as lines of markup nodes: the HTML in pug text parsed. */
  private textLines(nodes: Node[], pending: Statement[]): MNode[][] {
    const lines: MNode[][] = [[]];
    nodes.forEach((node, i) => {
      const line = lines.at(-1)!;
      if (isNewline(node)) {
        lines.push([]);
      } else if (node.type === "Text") {
        line.push(...parseHtml(node.val, (p) => this.lineOffset(node, p)));
      } else if (node.type === "Code") {
        pending.push(this.todo("UNSUPPORTED_INTERPOLATION", "zamn has no `#{}` interpolation: write a mustache (`{{ }}`) or `= expr`.", node));
        line.push({ type: "text", text: `${node.mustEscape ? "#" : "!"}{${node.val}}`, pos: this.pos(node) });
      } else if (node.type === "Tag" && this.isInlineTag(nodes, i)) {
        line.push({ type: "zamn", element: this.inlineTag(node, pending), pos: this.pos(node) });
      }
    });
    return lines;
  }

  /** Markup lines as preformatted lines, with pug's text kept exactly. */
  private preLines(lines: MNode[][], pending: Statement[]): Inline[][] {
    const joined: MNode[] = lines.flatMap((line, i) => (i ? [{ type: "text", text: "\n", pos: { line: 1, column: 1 } }, ...line] : line));
    return this.markup.preLines(joined, pending);
  }

  /** `#[tag ...]`: an element that fits on one line inside text. */
  private inlineTag(node: Tag, pending: Statement[]): Element {
    const attrs = this.attrs(node, pending);
    const children = node.block.nodes;
    if (VOID.has(node.name.toLowerCase()) && children.length) {
      pending.push(this.voidTodo(node));
      return element(node.name, attrs);
    }
    const only = children.length === 1 ? children[0] : undefined;
    if (only?.type === "Code" && this.isOutput(only)) {
      return element(node.name, attrs, { kind: "expr", expr: only.val.trim() });
    }
    if (only?.type === "Tag") {
      return element(node.name, attrs, { kind: "expand", child: this.inlineTag(only, pending) });
    }
    if (children.every((_, i) => this.isTextish(children, i))) {
      const lines = this.textLines(children, pending);
      return element(node.name, attrs, inlineBody(run(lines.flat()).parts));
    }
    pending.push(this.todo("UNSUPPORTED_INLINE", "This doesn't fit inside text in zamn; its content is left out.", node));
    return element(node.name, attrs);
  }

  /**
   * Text among other children. Pipes on consecutive lines are joined by a
   * line break in pug, which is a space outside `pre`: a bare `|`.
   */
  private textRun(nodes: Node[], mode: Mode, before: Kind, after: Kind, pending: Statement[]): Statement[] {
    const lines = this.textLines(nodes, pending);
    if (mode.pre) return preformattedStatement(this.preLines(lines, pending));
    const first = nodes.find((n): n is Text => n.type === "Text");
    const piped = first ? /^\s*\|/.test(this.lines[first.line - 1] ?? "") : true;
    if (!piped && lines.length > 1) {
      const body = this.textBlock(lines);
      if (body.kind === "lines") return [{ type: "lines", lines: body.lines }];
      if (body.kind === "inline") return [{ type: "text", parts: body.parts }];
      if (body.kind === "expand") return [body.child];
      return [];
    }
    const out: Statement[] = [];
    let space = false;
    lines.forEach((line, i) => {
      if (i) space = true;
      const { parts, lead, trail } = run(line);
      space ||= lead;
      if (!parts.length) return;
      if (space && (out.length || showsSpace(before))) out.push({ type: "space" });
      if (parts.some((p) => typeof p === "string" && p.trim())) out.push({ type: "text", parts });
      else for (const part of parts) out.push(typeof part === "string" ? { type: "space" } : part);
      space = trail;
    });
    if (space && out.length && showsSpace(after)) out.push({ type: "space" });
    return out;
  }

  /** `script` and `style`: the HTML pug writes for their content, unparsed. */
  private raw(node: Tag, pending: Statement[]): Body {
    const src = node.attrs.some((a) => a.name === "src" || a.name === ":src");
    const children = node.block.nodes;
    if (src) {
      if (children.length) {
        pending.push(this.todo("UNSUPPORTED_RAW", "A script with `src` takes no content in zamn; its content is left out.", node));
      }
      return { kind: "none" };
    }
    const content = children.map((child) => this.html(child, pending)).join("");
    const close = `/${node.name.toLowerCase()}`;
    const lines = content.split("\n");
    if (lines.some((l) => l.trim() === close)) {
      pending.push(this.todo("RAW_CLOSE_IN_CONTENT", `A line \`${close}\` in the content would end it in zamn; the content is left out.`, node));
      return { kind: "raw", lines: [] };
    }
    return { kind: "raw", lines };
  }

  /** A node as the HTML pug writes for it. */
  private html(node: Node, pending: Statement[]): string {
    switch (node.type) {
      case "Text":
        return node.val;
      case "Block":
        return node.nodes.map((n) => this.html(n, pending)).join("");
      case "Comment":
        return node.buffer ? `<!--${node.val}-->` : "";
      case "BlockComment":
        return node.buffer ? `<!--${node.val}${this.html(node.block, pending)}-->` : "";
      case "Tag": {
        const attrs = node.attrs
          .map((attr) => {
            const v = value(attr.val);
            if (v.kind === "true") return ` ${attr.name}`;
            if (v.kind === "string") return ` ${attr.name}="${attr.mustEscape ? escapeHtml(v.value) : v.value}"`;
            if (v.kind === "code") pending.push(this.attrTodo(attr));
            return "";
          })
          .join("");
        const inner = node.block.nodes.map((n) => this.html(n, pending)).join("");
        const name = node.name;
        return VOID.has(name.toLowerCase()) ? `<${name}${attrs}>` : `<${name}${attrs}>${inner}</${name}>`;
      }
      default: {
        pending.push(this.todo("UNSUPPORTED_RAW", "pug code inside `script` or `style` can't be written as its content.", node));
        return "";
      }
    }
  }
}

/** pug source as zamn statements, or `null` if pug can't parse it. */
export function convertPug(source: string, ctx: Context, offset: (pos: Pos) => Pos = (p) => p): Statement[] | null {
  let ast: Block;
  try {
    ast = parse(lex(source), { src: source });
  } catch (error) {
    const e = error as { msg?: string; message?: string; line?: number; column?: number };
    ctx.error("PARSE_ERROR", e.msg ?? e.message ?? String(error), offset({ line: e.line ?? 1, column: e.column ?? 1 }));
    return null;
  }
  return new Pug(ctx, source, offset).block(ast.nodes, { pre: false });
}
