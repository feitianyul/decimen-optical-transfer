// Minimal-sender build: one self-contained HTML, no export pipeline, no i18n
// framework. Kept as a separate config so `npm run build:standalone` (which
// still produces the full 105 KB sender) is untouched.
//
//   npx vite build --config vite.config.min.ts
//
// Output: dist-min/send-min/index.html

import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { licenseBanner } from "./build/license-banner";
import { compressInlinePage } from "./build/compress-inline-page";

const pkg = JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")) as {
  version: string;
};

export default defineConfig({
  base: "./",
  publicDir: false,
  // Order matters: singlefile inlines first, then the page is packed into one
  // deflate stream, and the license banner is prepended to that final page.
  plugins: [viteSingleFile(), compressInlinePage(), licenseBanner(pkg.version, true)],
  build: {
    target: "es2022",
    outDir: "dist-min",
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rollupOptions: { input: resolve(__dirname, "send-min/index.html") },
  },
});