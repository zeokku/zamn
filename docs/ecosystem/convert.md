# Convert

`@zamn/convert` turns pug, HTML and Vue templates into zamn that compiles to the same page. What has no zamn form is reported and left in place as a `// TODO` comment. Try it in the [playground](/playground): set the input to HTML or pug.

```sh
bunx @zamn/convert page.pug index.html src/components/*.vue
```

A `.pug` or `.html` file becomes a `.zamn` file next to it. A `.vue` file is rewritten in place: its root `<template>`, in HTML or `lang="pug"`, becomes `<template lang="zamn">`, and its scripts and styles stay as they are. So that git can undo it, this happens only in a git working tree with no uncommitted changes; otherwise nothing is written.

| Flag | |
|---|---|
| `--from pug`, `html`, `vue` | the input language, for a file with another extension or for stdin: `bunx @zamn/convert --from html < page.html` |
| `--stdout` | print the result instead of writing files |
| `--force` | overwrite an existing `.zamn` file, which is kept otherwise, and rewrite `.vue` files without the git check |

Diagnostics go to stderr as `file:line:column: severity CODE: message`. The command fails on errors, such as a file pug can't parse, on a `.zamn` file it didn't overwrite, and on the git check, but not on TODOs.

## API

```sh
bun add -d @zamn/convert
```

```ts
import { convert } from "@zamn/convert";

const { code, diagnostics } = convert(source, { from: "pug" });
```

`from` is `"pug"`, `"html"`, `"vue"` (a whole `.vue` file, returned whole) or `"vue-template"` (the content of a Vue `<template>`). `convert` never throws: an `error` diagnostic means `code` is empty, and each `warning` marks a `// TODO` in it. Lines and columns start at 1. It works in the browser too.

## Output

The zamn is laid out as [Prettier](./prettier) lays it out, so formatting it changes nothing.

- An element holding only text and inline elements goes on one line: `<p>Hi <b>you</b></p>` is `p Hi #{b you}`, and `<li><a href="/">Home</a></li>` is `li: a(href="/") Home`.
- Literal classes and ids become shorthands, utility names included (`.w-1/2.md:flex`); names a shorthand can't hold stay in `class="..."`.
- Character references stay as written. Braces in text are escaped (`\{`, `\}`), and `{{ }}` stays a mustache. In a Vue template, an element holding only `{{ expr }}` becomes `tag= expr`.
- Whitespace collapses, except in `pre` and `textarea`; it's dropped next to block-level elements, and written as a bare `|` between inline ones. In Vue templates, the whitespace Vue condenses away is not written.
- In `pre` and `textarea`, whitespace zamn would strip is written as a character reference (`&#32;`, `&#10;`), and the line break at the very end is dropped.
- HTML comments become `//!` or `/*! */`.

From pug:

- `#[...]` becomes `#{...}`, and HTML in text (`| a <b>x</b>`) becomes inline elements.
- `//` becomes `//!`, `//-` becomes `//`, and `tag.` text becomes `|{ }`.
- Lines of piped text are joined by a bare `|`, since pug puts a line break between them. In `pre` they become one `|{ }`.
- Tags inside `script` and `style` become their HTML in the raw content.

## Reported

| Code | |
|---|---|
| `UNSUPPORTED_CONDITIONAL`, `UNSUPPORTED_CASE`, `UNSUPPORTED_EACH` | pug's `if`, `case`, `each` and `while`; what they hold is kept below the TODO. Use `v-if` and `v-for`. |
| `UNSUPPORTED_MIXIN`, `UNSUPPORTED_INCLUDE`, `UNSUPPORTED_BLOCK` | mixins, `include`, `extends` and `block`. Use components. |
| `UNSUPPORTED_FILTER` | filters such as `:markdown` |
| `UNSUPPORTED_CODE` | `- code` and `!= expr` |
| `UNSUPPORTED_INTERPOLATION` | `#{expr}` in text, left as literal text; write `{{ expr }}`. Also `#{expr}` as a tag name. |
| `UNSUPPORTED_ATTRIBUTE_VALUE`, `UNSUPPORTED_ATTRIBUTES_BLOCK` | an attribute value that is code, not a string, number or boolean; and `&attributes`. Bind it instead (`:href`). |
| `UNSUPPORTED_DOCTYPE` | pug's doctype shortcuts other than `html`, such as `doctype xml` |
| `VOID_CONTENT` | content in a void element such as `link` |
| `INVALID_TAG_NAME` | a tag zamn can't write, such as `Form.Input`; its content is kept |
| `UNSUPPORTED_RAW`, `RAW_CLOSE_IN_CONTENT` | content in a script with `src`, or a line `/script` inside a script |
| `UNSUPPORTED_COMMENT` | a comment over several lines that holds `*/` |
| `UNSUPPORTED_IN_PRE`, `UNSUPPORTED_INLINE` | an element that can't go inside `pre` text or `#{...}` |

Errors, with no output: `PARSE_ERROR` (pug's syntax errors; in Vue templates, a warning), and for `.vue` files `TEMPLATE_NOT_FOUND`, `ALREADY_ZAMN` and `UNSUPPORTED_TEMPLATE_LANG`.
