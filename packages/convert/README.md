# @zamn/convert

[Documentation](https://zeokku.github.io/zamn/ecosystem/convert)

Converts pug, HTML and Vue templates to [zamn](../../README.md) that compiles to the same page. What has no zamn form is reported and left in place as a `// TODO` comment.

```sh
bunx @zamn/convert page.pug index.html src/components/*.vue
```

A `.pug` or `.html` file becomes a `.zamn` file next to it, unless one exists (`--force` overwrites it). A `.vue` file's root `<template>`, in HTML or `lang="pug"`, is rewritten in place as `lang="zamn"`, only in a git working tree with no uncommitted changes (`--force` skips the check). `--stdout` prints instead of writing, and `--from pug|html|vue` reads stdin.

```ts
import { convert } from "@zamn/convert";

const { code, diagnostics } = convert(source, { from: "html" }); // "pug", "html", "vue" or "vue-template"
```

`convert` never throws: an `error` diagnostic means `code` is empty, and each `warning` marks a `// TODO` in it.

## Develop

```sh
bun run build   # src/*.ts to dist/, and dist/browser.js
bun test        # needs the built zamn and prettier-plugin-zamn packages
```

`test/fixtures/pug` holds pug's own test cases: each `.pug` is converted, compiled, and compared with pug's `.html`.
