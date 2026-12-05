// Text as zamn source. zamn copies text as written except for its escapes:
// `{{ }}` is a mustache, `#{` starts an inline element and `#[` is an error,
// and any other brace must be `\{` or `\}`. A leading `|`, `:`, `=`, `//`
// and the like are plain text wherever text can start, so they need nothing.

/** The end of the mustache opening at `start` (after its `}}`), or -1. */
function mustacheEnd(text: string, start: number): number {
  let depth = 0;
  for (let i = start + 2; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") return -1;
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth > 0) depth--;
      else if (text[i + 1] === "}") return i + 2;
      else return -1;
    }
  }
  return -1;
}

/** One line of text, as zamn source. */
export function escapeText(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "{" && text[i + 1] === "{" && text[i - 1] !== "\\") {
      const end = mustacheEnd(text, i);
      if (end > 0) {
        out += text.slice(i, end);
        i = end - 1;
        continue;
      }
    }
    if (c === "{" || c === "}") out += `\\${c}`;
    else if (c === "#" && text[i + 1] === "[") out += "\\#";
    else out += c;
  }
  return out;
}

/** Whitespace as a character reference, which zamn neither trims nor strips. */
export const whitespaceRef = (c: string) => `&#${c.codePointAt(0)};`;
