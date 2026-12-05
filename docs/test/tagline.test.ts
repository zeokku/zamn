// The homepage's tagline (`hero.tagline` in docs/index.md) is the one source of
// zamn's main paragraph; the READMEs and llms.txt repeat it word for word, in
// Markdown.
import { expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const read = async (path: string) => (await Bun.file(resolve(root, path)).text()).replace(/\r\n/g, "\n");

// Parsed as YAML, so quoting the tagline (needed once it has a ": ") changes nothing.
const frontmatter = (await read("docs/index.md")).split(/^---$/m)[1]!;
const { hero } = Bun.YAML.parse(frontmatter) as { hero?: { tagline?: string } };
// `<code>{ }</code>` is `` `{ }` `` in Markdown.
const paragraph = hero?.tagline?.trim().replace(/<code>(.*?)<\/code>/g, "`$1`");

test("docs/index.md has a hero tagline", () => {
  expect(paragraph).toBeString();
});

for (const readme of ["README.md", "packages/zamn/README.md"]) {
  test(`${readme} has the homepage's tagline`, async () => {
    expect((await read(readme)).split("\n")).toContain(paragraph!);
  });
}

test("llms.txt has the homepage's tagline", async () => {
  const details = (await read("docs/.vitepress/config.mts")).match(/^\s*details:\s*"(.*)",$/m)?.[1];
  expect(details).toBe(paragraph!);
});
