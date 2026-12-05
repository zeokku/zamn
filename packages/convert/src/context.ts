import type { Statement } from "./tree.js";

export interface Diagnostic {
  code: string;
  /** An `error` means no output; a `warning` marks a `// TODO` left in it. */
  severity: "error" | "warning";
  message: string;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

export interface Pos {
  line: number;
  column: number;
}

/** Collects diagnostics, and the `// TODO` comments that go with them. */
export class Context {
  readonly diagnostics: Diagnostic[] = [];

  /** Reports what is left as a `// TODO`; push the result where it stood. */
  todo(code: string, message: string, pos: Pos, excerpt: string): Statement {
    this.diagnostics.push({ code, severity: "warning", message, ...pos });
    return { type: "todo", code, excerpt };
  }

  error(code: string, message: string, pos: Pos): void {
    this.diagnostics.push({ code, severity: "error", message, ...pos });
  }
}

/** 1-based line and column of each offset into `source`. */
export function positions(source: string): (offset: number) => Pos {
  const starts = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - starts[lo]! + 1 };
  };
}

/** The first line of `text`, for a `// TODO`. */
export const firstLine = (text: string) => text.trim().split("\n")[0]!.trim();
