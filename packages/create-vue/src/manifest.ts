// The template's dist/template/manifest.json: written by build.ts from
// example/, read by the CLI.

/** Applied in this order; a later layer's files replace an earlier one's. */
export const LAYERS = ["base", "eslint", "prettier", "eslint-prettier"] as const;
export type Layer = (typeof LAYERS)[number];

export interface LayerManifest {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  /** VS Code extension ids for .vscode/extensions.json. */
  extensions: string[];
  /** What each of the layer's scripts does, for the project's README. */
  readme: Record<string, string>;
}

export interface Manifest {
  engines: Record<string, string>;
  layers: Record<Layer, LayerManifest>;
}
