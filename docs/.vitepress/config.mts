import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import browserslist from "browserslist";
import { defineConfig, type DefaultTheme, type HeadConfig } from "vitepress";
import llmstxt, { copyOrDownloadAsMarkdownButtons } from "vitepress-plugin-llms";

const repo = "https://github.com/zeokku/zamn";
const site = "https://zeokku.github.io/zamn";
const ogImageAlt = ".zamn: HTML without the <angle brackets>, and the .z{} logo";
const fromRoot = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const json = (path: string) => JSON.parse(readFileSync(fromRoot(path), "utf8"));

// The grammars of the VS Code extension, so code blocks look like the editor.
const zamnGrammar = {
  ...json("packages/vscode-zamn/syntaxes/zamn.tmLanguage.json"),
  name: "zamn",
  embeddedLangs: ["typescript", "javascript", "css"],
};
const zamnInVue = {
  ...json("packages/vscode-zamn/syntaxes/zamn.vue-injection.tmLanguage.json"),
  name: "zamn-vue-injection",
  injectTo: ["text.html.vue"],
  embeddedLangs: ["zamn"],
};

// Browsers the CSS is built for. Vite gives Lightning CSS, its CSS minifier,
// targets from `build.cssTarget` only, in esbuild's format. Without targets,
// VitePress's `backdrop-filter` came out as `-webkit-backdrop-filter` alone,
// which Chromium ignores: no glass. See
// https://github.com/parcel-bundler/lightningcss/issues/826. (Our own CSS
// writes no `-webkit-backdrop-filter`: next to `backdrop-filter` with a
// `var()` value, Lightning CSS keeps only the last of the two.)
const esbuildBrowser: Record<string, string> = {
  chrome: "chrome",
  edge: "edge",
  firefox: "firefox",
  safari: "safari",
  ios_saf: "ios",
  opera: "opera",
};
const cssTarget = browserslist("defaults").flatMap((entry) => {
  const [name, version] = entry.split(" ");
  const browser = esbuildBrowser[name!];
  return browser ? [`${browser}${version!.split("-")[0]}`] : [];
});

// Files outside docs/ served as downloads: published path -> repo path.
const downloads: Record<string, string> = {
  "downloads/zamn-agent-rules.md": "agents/zamn.md",
  "downloads/SKILL.md": "skills/zamn/SKILL.md",
};

// Serves them in dev; `buildEnd` below copies them into the build.
function downloadsPlugin() {
  return {
    name: "zamn-docs:downloads",
    configureServer(server: { middlewares: { use: Function } }) {
      server.middlewares.use((req: { url?: string }, res: any, next: () => void) => {
        const path = req.url?.replace(/^\/zamn\//, "").split("?")[0];
        const source = path && downloads[path];
        if (!source) return next();
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.end(readFileSync(fromRoot(source)));
      });
    },
  };
}

const guide: DefaultTheme.SidebarItem[] = [
  {
    text: "Guide",
    items: [
      { text: "Introduction", link: "/guide/introduction" },
      { text: "Getting started", link: "/guide/getting-started" },
    ],
  },
  {
    text: "Syntax",
    items: [
      { text: "Elements", link: "/guide/syntax/elements" },
      { text: "Brace blocks", link: "/guide/syntax/brace-blocks" },
      { text: "Classes and ids", link: "/guide/syntax/classes-ids" },
      { text: "Attributes", link: "/guide/syntax/attributes" },
      { text: "Text", link: "/guide/syntax/text" },
      { text: "Scripts and styles", link: "/guide/syntax/script-style" },
      { text: "Interpolation", link: "/guide/syntax/interpolation" },
      { text: "Comments", link: "/guide/syntax/comments" },
      { text: "Doctype", link: "/guide/syntax/doctypes" },
    ],
  },
];

const ecosystem: DefaultTheme.SidebarItem[] = [
  {
    text: "Ecosystem",
    items: [
      { text: "Overview", link: "/ecosystem/overview" },
      { text: "Vite and Vue", link: "/ecosystem/vite" },
      { text: "TypeScript", link: "/ecosystem/typescript" },
      { text: "ESLint", link: "/ecosystem/eslint" },
      { text: "Prettier", link: "/ecosystem/prettier" },
      { text: "VS Code", link: "/ecosystem/vscode" },
      { text: "Convert", link: "/ecosystem/convert" },
    ],
  },
];

const reference: DefaultTheme.SidebarItem[] = [
  {
    text: "Reference",
    items: [
      { text: "JavaScript API", link: "/reference/api" },
      { text: "CLI", link: "/reference/cli" },
      { text: "Diagnostics", link: "/reference/diagnostics" },
      { text: "Rust crates", link: "/reference/rust" },
    ],
  },
];

const ai: DefaultTheme.SidebarItem[] = [
  {
    text: "AI agents",
    items: [
      { text: "Writing Zamn with agents", link: "/ai/" },
      { text: "Agent rules", link: "/ai/rules" },
      { text: "Claude Code skill", link: "/ai/skill" },
    ],
  },
];

export default defineConfig({
  title: "Zamn",
  // For meta tags and link previews, which show about 125 characters: shorter
  // than the homepage's tagline.
  description:
    "A modern and fast way to write HTML: .class and #id shorthands, { } instead of closing tags, and support for AI coding agents.",
  base: "/zamn/",
  cleanUrls: true,
  srcExclude: ["README.md", "data/**", "parts/**"],
  lastUpdated: true,
  // Dark by default; the switch in the nav still turns it light.
  appearance: "dark",
  sitemap: { hostname: `${site}/` },
  // `head` hrefs don't get `base`. The link preview's tags that every page
  // shares; `transformHead` adds each page's own.
  head: [
    ["link", { rel: "icon", href: "/zamn/favicon.ico", sizes: "16x16 32x32 48x48" }],
    ["meta", { name: "theme-color", content: "#212121" }],
    ["meta", { property: "og:site_name", content: "Zamn" }],
    // docs/public/og.jpg, written by `bun run docs:og`.
    ["meta", { property: "og:image", content: `${site}/og.jpg` }],
    ["meta", { property: "og:image:type", content: "image/jpeg" }],
    ["meta", { property: "og:image:width", content: "1200" }],
    ["meta", { property: "og:image:height", content: "630" }],
    ["meta", { property: "og:image:alt", content: ogImageAlt }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ["meta", { name: "twitter:image", content: `${site}/og.jpg` }],
    ["meta", { name: "twitter:image:alt", content: ogImageAlt }],
  ],
  transformHead({ pageData, title, description }) {
    // cleanUrls: `guide/introduction.md` is served at `guide/introduction`,
    // `blog/index.md` at `blog/`.
    const url = `${site}/${pageData.relativePath.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "")}`;
    const post = pageData.relativePath.startsWith("blog/") && pageData.frontmatter.date;
    const head: HeadConfig[] = [
      ["link", { rel: "canonical", href: url }],
      ["meta", { property: "og:url", content: url }],
      ["meta", { property: "og:type", content: post ? "article" : "website" }],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
      ["meta", { name: "twitter:title", content: title }],
      ["meta", { name: "twitter:description", content: description }],
    ];
    if (post) head.push(["meta", { property: "article:published_time", content: new Date(post).toISOString() }]);
    return head;
  },

  themeConfig: {
    nav: [
      { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
      { text: "Ecosystem", link: "/ecosystem/overview", activeMatch: "/ecosystem/" },
      { text: "Reference", link: "/reference/api", activeMatch: "/reference/" },
      { text: "AI", link: "/ai/", activeMatch: "/ai/" },
      { text: "Playground", link: "/playground" },
      { text: "Blog", link: "/blog/", activeMatch: "/blog/" },
    ],
    sidebar: {
      "/guide/": guide,
      "/ecosystem/": ecosystem,
      "/reference/": reference,
      "/ai/": ai,
      // No sidebar for /blog/: posts read better without one.
    },
    socialLinks: [
      { icon: "github", link: repo },
      { icon: "discord", link: "https://zeokku.com/discord" },
    ],
    editLink: { pattern: `${repo}/edit/main/docs/:path`, text: "Edit this page on GitHub" },
    search: { provider: "local" },
    outline: { level: [2, 3] },
    footer: { message: "Released under the MIT License.", copyright: '© <a href="https://zeokku.com">ZEOKKU</a>' },
  },

  markdown: {
    // Built-in languages the zamn grammars embed come first.
    languages: ["typescript", "javascript", "css", "vue", zamnGrammar, zamnInVue],
    config(md) {
      md.use(copyOrDownloadAsMarkdownButtons);
      // Inline code is full of `{{ }}`, which Vue would otherwise interpolate.
      const codeInline = md.renderer.rules.code_inline!;
      md.renderer.rules.code_inline = (...args) =>
        codeInline(...args).replace(/^<code/, "<code v-pre");
    },
  },

  buildEnd({ outDir }) {
    for (const [path, source] of Object.entries(downloads)) {
      mkdirSync(dirname(join(outDir, path)), { recursive: true });
      copyFileSync(fromRoot(source), join(outDir, path));
    }
  },

  vite: {
    plugins: [
      llmstxt({
        domain: "https://zeokku.github.io",
        ignoreFiles: ["blog/index.md", "parts/**"],
        // Otherwise llms.txt copies the homepage hero as it is, HTML tags
        // included.
        customTemplateVariables: {
          title: "Zamn",
          description: "HTML without the angle brackets",
          details:
            "A modern and fast way to write HTML: `.class` and `#id` shorthands, `{ }` blocks instead of closing tags. Easy to read, quick to write, and with AI coding agent support for code generation.",
        },
      }),
      downloadsPlugin(),
    ],
    server: { fs: { allow: [fromRoot("")] } },
    build: { cssTarget },
  },
});
