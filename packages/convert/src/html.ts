// HTML to markup nodes with htmlparser2. Tags and attribute names keep their
// case (`viewBox`, components), text keeps its character references, and
// `<x />` is an empty element. Attribute values are decoded: zamn escapes
// them again.
import { decodeHTMLAttribute } from "entities/decode";
import { Parser } from "htmlparser2";
import { positions, type Pos } from "./context.js";
import type { MAttr, MNode } from "./markup.js";

type MElement = Extract<MNode, { type: "element" }>;

export function parseHtml(source: string, offset: (pos: Pos) => Pos = (p) => p): MNode[] {
  const at = positions(source);
  const root: MNode[] = [];
  const stack: MElement[] = [];
  let attrs: MAttr[] = [];
  const children = () => stack.at(-1)?.children ?? root;
  const pos = () => offset(at(parser.startIndex));

  const parser = new Parser(
    {
      onopentagname() {
        attrs = [];
      },
      onattribute(name, value, quote) {
        attrs.push(quote === undefined ? { name } : { name, value: decodeHTMLAttribute(value) });
      },
      onopentag(name) {
        const el: MElement = { type: "element", name, attrs, children: [], pos: pos(), source: "" };
        el.source = source.slice(parser.startIndex, parser.endIndex + 1);
        children().push(el);
        stack.push(el);
      },
      onclosetag() {
        stack.pop();
      },
      ontext(text) {
        const list = children();
        const last = list.at(-1);
        if (last?.type === "text") last.text += text;
        else list.push({ type: "text", text, pos: pos() });
      },
      oncomment(text) {
        children().push({ type: "comment", text, pos: pos() });
      },
      // htmlparser2 reads `<!doctype>` this way; other `<!...>` and `<?...>` are comments, as in HTML.
      onprocessinginstruction(name, data) {
        children().push(
          name.toLowerCase() === "!doctype"
            ? { type: "doctype", value: data.replace(/^!doctype\s*/i, ""), pos: pos() }
            : { type: "comment", text: data.slice(1), pos: pos() },
        );
      },
    },
    { decodeEntities: false, lowerCaseTags: false, lowerCaseAttributeNames: false, recognizeSelfClosing: true },
  );
  parser.end(source);
  return root;
}
