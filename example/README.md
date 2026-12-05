# Zamn example

Vue's starter app (`bun create vue`), with every template written in
[Zamn](../README.md) and the tooling set up around it. The packages come from
this repository's workspace. For a new project, `bun create @zamn/vue`
([@zamn/create-vue](../packages/create-vue)) generates this app, without
LintProblems.vue.

```sh
bun install          # in the repository root
bun run build        # in the repository root: builds the zamn WASM package
cd example
bun dev
```

| Script                     | What                                                                                                | Set up in                                |
| -------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `bun dev`, `bun run build` | Vite compiles `<template lang="zamn">` with `zamn`                                                  | [vite.config.ts](vite.config.ts)         |
| `bun run type-check`       | `vue-tsc` checks the templates through `vue-language-plugin-zamn`; the editor uses the same plugin  | [tsconfig.app.json](tsconfig.app.json)   |
| `bun run lint`             | ESLint and eslint-plugin-vue read the templates, set up by `eslint-plugin-vue-zamn`                  | [eslint.config.ts](eslint.config.ts)     |
| `bun run format`           | Prettier formats the templates with `prettier-plugin-zamn`                                          | [prettier.config.ts](prettier.config.ts) |

To see them at work, change `h1.zamn= msg` in
[src/components/HelloWorld.vue](src/components/HelloWorld.vue) to `= mgs` and
run `bun run type-check`, or add `v-for="n in 2"` to a tag and run
`bun run lint`.

## Seeing problems in the editor

[src/components/LintProblems.vue](src/components/LintProblems.vue) is wrong on
purpose: every line of its template has a comment saying what ESLint, the Vue
language tools or Zamn should report there. Open it with the Vue - Official and
ESLint extensions installed. The app does not use it; while it exists,
`bun run lint`, `bun run type-check` and `bun run build` fail (`bunx vite build`
still works). Delete it to get them passing again.

## Prettier in VS Code

The Prettier extension loads [prettier.config.ts](prettier.config.ts) once and
keeps using that copy: Node caches imported modules, and the extension cannot
clear that cache. After editing the config, run "Developer: Restart Extension
Host" (or reload the window); the Prettier output channel shows the options it
actually used. `bun run format` always reads the current file.
