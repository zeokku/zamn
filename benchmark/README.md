# Benchmarks

## Vue language tools: Zamn and Pug templates

[plugins.ts](plugins.ts) times `compileSFCTemplate`, what Vue's language tools call each time a template changes, for the same template in [Pug](template.pug) (`@vue/language-plugin-pug`) and in [Zamn](template.zamn) (`vue-language-plugin-zamn`), repeated to several sizes. Each time is the median of 40 rounds in which the tasks take turns.

```sh
bun run build   # the zamn packages are read from their dist/
bun run bench
```

Results (2026-12-05: `@vue/language-core` and `@vue/language-plugin-pug` 3.4.0, Bun 1.4.2):

| Lines | Elements | Pug plugin | Zamn plugin | Pug ÷ Zamn | Pug to HTML | Zamn to HTML | Vue parses Zamn's HTML |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 23 | 9 | 1.61 ms | 0.46 ms | 3.5× | 1.01 ms | 0.07 ms | 0.10 ms |
| 115 | 45 | 6.28 ms | 1.81 ms | 3.5× | 4.72 ms | 0.30 ms | 0.36 ms |
| 460 | 180 | 25.99 ms | 7.48 ms | 3.5× | 19.71 ms | 1.15 ms | 1.41 ms |
| 1840 | 720 | 104.97 ms | 28.81 ms | 3.6× | 73.07 ms | 4.54 ms | 5.67 ms |

Both plugins write the template as HTML with a map of positions ("to HTML": Pug's `baseParse`, Zamn's `compileForTooling`), let Vue's compiler parse it, then move every position in Vue's AST back onto the source. That last step is the rest of each plugin's time, and most of Zamn's.
