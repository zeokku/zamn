// pug attribute values are JavaScript. A string literal is a constant zamn
// can write; anything else is code it can't.

const SIMPLE: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

/** The value of a JavaScript string literal, or `undefined` if `source` is not one. */
export function stringLiteral(source: string): string | undefined {
  const s = source.trim();
  const q = s[0];
  if ((q !== "'" && q !== '"' && q !== "`") || s.length < 2 || s.at(-1) !== q) return undefined;
  const body = s.slice(1, -1);
  if (q === "`" && /(?<!\\)\$\{/.test(body)) return undefined;
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === q) return undefined;
    if (c !== "\\") {
      if (c === "\n" && q !== "`") return undefined;
      out += c;
      continue;
    }
    const e = body[++i];
    if (e === undefined) return undefined;
    if (e === "\n") continue;
    if (e === "x") {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (e === "u" && body[i + 1] === "{") {
      const end = body.indexOf("}", i);
      out += String.fromCodePoint(parseInt(body.slice(i + 2, end), 16));
      i = end;
    } else if (e === "u") {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16));
      i += 4;
    } else {
      out += SIMPLE[e] ?? e;
    }
  }
  return out;
}
