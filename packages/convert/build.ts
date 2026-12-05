// Bundles the converter for browsers into dist/browser.js, which `exports`
// serves under the `browser` condition. pug-lexer and pug-parser call Node's
// `assert`, which bundlers replace with an empty stub for the browser (Vite's
// throws "is not a function"), so the bundle carries a small one of its own.
import { resolve } from "node:path";

const assert = `module.exports = function assert(value, message) {
  if (!value) throw new Error(message || "Assertion failed");
};`;

const result = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "src/index.ts")],
  outdir: resolve(import.meta.dir, "dist"),
  naming: "browser.js",
  target: "browser",
  format: "esm",
  // @vue/compiler-dom's ESM build checks it.
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "assert",
      setup(build) {
        build.onResolve({ filter: /^assert$/ }, () => ({ path: "assert", namespace: "assert" }));
        build.onLoad({ filter: /.*/, namespace: "assert" }, () => ({ contents: assert, loader: "js" }));
      },
    },
  ],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log("built", result.outputs.map((o) => o.path).join(", "));
