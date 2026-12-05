// pug-lexer 5 and pug-parser 6 ship no types. These are the parts used
// here, as their source (index.js) builds them; see NOTES.md.

declare module "pug-lexer" {
  export interface Token {
    type: string;
    loc: { start: { line: number; column: number }; end: { line: number; column: number } };
  }
  export default function lex(source: string, options?: { filename?: string }): Token[];
}

declare module "pug-parser" {
  import type { Token } from "pug-lexer";

  interface Located {
    line: number;
    column?: number;
  }

  export interface Block extends Located {
    type: "Block" | "NamedBlock";
    nodes: Node[];
    name?: string;
  }

  export interface PugAttr extends Located {
    name: string;
    /** JavaScript source of the value, or `true` for a boolean attribute. */
    val: string | true;
    mustEscape: boolean;
  }

  export interface Tag extends Located {
    type: "Tag" | "InterpolatedTag";
    name: string;
    expr?: string;
    selfClosing: boolean;
    block: Block;
    attrs: PugAttr[];
    attributeBlocks: { val: string }[];
    isInline: boolean;
    /** `tag.`: the block is text. */
    textOnly?: boolean;
  }

  export interface Text extends Located {
    type: "Text";
    val: string;
    /** A line that starts with `<`. */
    isHtml?: boolean;
  }

  export interface Code extends Located {
    type: "Code";
    val: string;
    buffer: boolean;
    mustEscape: boolean;
    /** `#{}` or `!{}` in text. */
    isInline: boolean;
  }

  export interface Comment extends Located {
    type: "Comment";
    val: string;
    buffer: boolean;
  }

  export interface BlockComment extends Located {
    type: "BlockComment";
    val: string;
    block: Block;
    buffer: boolean;
  }

  export interface Doctype extends Located {
    type: "Doctype";
    val: string;
  }

  export interface Conditional extends Located {
    type: "Conditional";
    test: string;
    consequent: Block;
    alternate: Conditional | Block | null;
  }

  export interface Other extends Located {
    type:
      | "Case"
      | "When"
      | "Each"
      | "EachOf"
      | "While"
      | "Mixin"
      | "MixinBlock"
      | "YieldBlock"
      | "Include"
      | "RawInclude"
      | "Extends"
      | "Filter"
      | "IncludeFilter";
    block?: Block;
    alternate?: Block;
  }

  export type Node = Block | Tag | Text | Code | Comment | BlockComment | Doctype | Conditional | Other;

  export default function parse(tokens: Token[], options?: { filename?: string; src?: string }): Block;
}
