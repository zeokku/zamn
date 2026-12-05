# @zamn/create-vue

[Documentation](https://zeokku.github.io/zamn/guide/getting-started#in-a-vue-project)

Creates a Vite + Vue 3 project with its templates written in [zamn](../../README.md), type checked by `vue-tsc` through `vue-language-plugin-zamn`.

```sh
bun create @zamn/vue    # or: npm create @zamn/vue, pnpm create @zamn/vue
```

It asks for the project's directory, whether to add ESLint (`eslint-plugin-vue-zamn`) and Prettier (`prettier-plugin-zamn`), and whether to install the dependencies and start the dev server. Flags answer instead:

```sh
npm create @zamn/vue my-app -- --eslint --prettier --no-install
```

| Flag | What |
| --- | --- |
| `--eslint`, `--prettier` | add these; given either, the features aren't asked |
| `--force` | empty the directory first if it holds files |
| `--install`, `--no-install` | install and start, or don't, without asking |

Without a terminal, nothing is asked: the directory defaults to `zamn-vue-app`, and only the flags given are added.

## Develop

```sh
bun run build   # dist/index.js, and dist/template/ from the repository's example/ app
bun test        # runs the built CLI
```

The project it creates is [example/](../../example) without `LintProblems.vue`: change the app there. `build.ts` says which of its files, dependencies, scripts and VS Code extensions belong to ESLint or Prettier, and fails when example/ no longer matches.
