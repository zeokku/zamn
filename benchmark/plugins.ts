// Vue language tools: how long `compileSFCTemplate` takes for the same
// template written in pug (@vue/language-plugin-pug) and in zamn
// (vue-language-plugin-zamn), at several sizes. Prints a Markdown table.
//
// Needs the built packages: `bun run build` at the repository root first.
import * as core from "@vue/language-core";
import type { VueLanguagePlugin, VueLanguagePluginReturn } from "@vue/language-core";
import pugPlugin from "@vue/language-plugin-pug";
import { baseParse } from "@vue/language-plugin-pug/lib/baseParse.js";
import zamnPlugin from "vue-language-plugin-zamn";
import { compileForTooling } from "zamn";

const COPIES = [1, 5, 20, 80];
const ROUNDS = 40;

/** A plugin instance. Both read only `modules["@vue/language-core"]`. */
function load(plugin: VueLanguagePlugin): VueLanguagePluginReturn {
  const context = { modules: { "@vue/language-core": core } } as unknown as Parameters<VueLanguagePlugin>[0];
  return [plugin(context)].flat()[0]!;
}

const pug = load(pugPlugin);
const zamn = load(zamnPlugin);
const options = () => ({ onError() {}, onWarn() {} });

const compile = (plugin: VueLanguagePluginReturn, lang: string, source: string) =>
  plugin.compileSFCTemplate!(lang, source, options())!;

const median = (times: number[]) => times.sort((a, b) => a - b)[times.length >> 1]!;

/**
 * The median time of each task, in ms. The tasks take turns, round after
 * round, so that a slow moment of the machine hits all of them alike.
 */
function measure(tasks: Record<string, () => unknown>, repeat: number): Record<string, number> {
  const entries = Object.entries(tasks);
  for (const [, task] of entries) for (let i = 0; i < 5; i++) task();
  const times = new Map(entries.map(([name]) => [name, [] as number[]]));
  for (let round = 0; round < ROUNDS; round++) {
    for (const [name, task] of entries) {
      const start = performance.now();
      for (let i = 0; i < repeat; i++) task();
      times.get(name)!.push((performance.now() - start) / repeat);
    }
  }
  return Object.fromEntries([...times].map(([name, list]) => [name, median(list)]));
}

const pugTemplate = await Bun.file(new URL("template.pug", import.meta.url)).text();
const zamnTemplate = await Bun.file(new URL("template.zamn", import.meta.url)).text();

const ms = (time: number) => `${time.toFixed(2)} ms`;
console.log("| Lines | Elements | pug plugin | zamn plugin | pug ÷ zamn | pug to HTML | zamn to HTML | Vue parses zamn's HTML |");
console.log("|---:|---:|---:|---:|---:|---:|---:|---:|");
for (const copies of COPIES) {
  const pugSource = pugTemplate.repeat(copies);
  const zamnSource = zamnTemplate.repeat(copies);
  const html = compileForTooling(zamnSource).html;
  const elements = (source: string, lang: string, plugin: VueLanguagePluginReturn) =>
    [...core.forEachElementNode(compile(plugin, lang, source).ast)].length;
  const count = elements(zamnSource, "zamn", zamn);
  if (count !== elements(pugSource, "pug", pug)) throw new Error("the templates differ");

  const t = measure(
    {
      pug: () => compile(pug, "pug", pugSource),
      zamn: () => compile(zamn, "zamn", zamnSource),
      pugHtml: () => baseParse(pugSource),
      zamnHtml: () => compileForTooling(zamnSource),
      vue: () => core.compileTemplate(html, options()),
    },
    Math.max(2, Math.round(40 / copies)),
  );
  const lines = zamnSource.split("\n").length - 1;
  console.log(
    `| ${lines} | ${count} | ${ms(t.pug!)} | ${ms(t.zamn!)} | ${(t.pug! / t.zamn!).toFixed(1)}× | ${ms(t.pugHtml!)} | ${ms(t.zamnHtml!)} | ${ms(t.vue!)} |`,
  );
}
