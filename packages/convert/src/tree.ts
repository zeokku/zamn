// The zamn tree the front ends (pug, HTML, Vue) build and the printer prints.
// Text is HTML source text: character references are kept as written, and
// every other character means itself. The printer escapes it for zamn.

export interface Attr {
  name: string;
  /** Absent for a boolean attribute. */
  value?: string;
  /** Written with `!=`: the value reaches the HTML unescaped. */
  unescaped?: boolean;
}

/** Text, or an element inside text (`#{...}`). */
export type Inline = string | Element;

export type Body =
  | { kind: "none" }
  /** `tag= expr` */
  | { kind: "expr"; expr: string }
  /** `tag text #{el} text`, on one line. */
  | { kind: "inline"; parts: Inline[] }
  /** `tag: child` */
  | { kind: "expand"; child: Element }
  /** `tag: |{ ... }`, a line per entry. */
  | { kind: "lines"; lines: Inline[][] }
  /** `script` or `style` content, ended by `/script` or `/style`. */
  | { kind: "raw"; lines: string[] }
  /** `tag { ... }` */
  | { kind: "children"; children: Statement[] };

export interface Element {
  type: "element";
  name: string;
  attrs: Attr[];
  body: Body;
}

export type Statement =
  | Element
  /** `| text` */
  | { type: "text"; parts: Inline[] }
  /** A bare `|`: one space. */
  | { type: "space" }
  /** `|{ ... }` */
  | { type: "lines"; lines: Inline[][] }
  /** `= expr` */
  | { type: "expr"; expr: string }
  /** A line comment (`//`, `//!`) or a block one, with everything after the marker. */
  | { type: "comment"; buffered: boolean; text: string }
  | { type: "doctype"; value: string }
  /** `// TODO CODE: excerpt`, for what could not be converted. */
  | { type: "todo"; code: string; excerpt: string };

export const element = (name: string, attrs: Attr[] = [], body: Body = { kind: "none" }): Element => ({
  type: "element",
  name,
  attrs,
  body,
});
