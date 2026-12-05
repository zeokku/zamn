// What zamn accepts as a tag, a class shorthand, an id shorthand and an
// attribute name (docs/guide/syntax/classes-ids.md, elements.md,
// attributes.md). Anything else is written another way, or reported.

const CLASS_CHAR = /[A-Za-z0-9_\-@*%]/;
const LETTER = /[A-Za-z_]/;

/** The index after the bracket group opened at `start`, or -1. */
function closeGroup(name: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let i = start; i < name.length; i++) {
    const c = name[i]!;
    if (/[\s{}]/.test(c)) return -1;
    if (c === open) depth++;
    else if (c === close && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Whether `.name` reads back as the class `name`. Stricter than zamn where
 * the rules depend on what follows: a class never ends in `-` (a `(` after
 * it would join it), `!` (an `=` after it would be `!=`), `:` or `/`.
 */
export function isClassShorthand(name: string): boolean {
  if (!name || /[-!:/]$/.test(name)) return false;
  let letter = false;
  let i = 0;
  while (i < name.length) {
    const c = name[i]!;
    const next = name[i + 1] ?? "";
    if (CLASS_CHAR.test(c) || c === "!") {
      letter ||= LETTER.test(c);
      i++;
    } else if ((c === ":" || c === "/") && (CLASS_CHAR.test(next) || "[!".includes(next))) {
      i++;
    } else if (c === "." && /\d/.test(next)) {
      i++;
    } else if (c === "[" || (c === "(" && name[i - 1] === "-")) {
      const end = closeGroup(name, i, c, c === "[" ? "]" : ")");
      if (end < 0) return false;
      letter ||= LETTER.test(name.slice(i, end));
      i = end;
    } else {
      return false;
    }
  }
  return letter;
}

export const isIdShorthand = (id: string) => /^[A-Za-z0-9_-]+$/.test(id);

export const isTagName = (name: string) => /^[A-Za-z][A-Za-z0-9_-]*(?::[A-Za-z0-9_-]+)*$/.test(name);

/** An attribute name zamn reads without quotes. */
export const isBareAttrName = (name: string) => /^[^\s=,()"'`<>]+$/.test(name) && !name.startsWith("!");
