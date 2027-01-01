import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { prerenderSeoDist } from "./src/seo/prerender.js";

// Three HTML entrypoints, one design system (@hotgap/design-system/styles.css,
// imported by app/src/bm/{calc,places}/main.ts so Vite bundles the CSS and
// hashes the local Libre Franklin and IBM Plex Mono .woff2 files into dist/assets/).
// Committed data is served as static assets from app/public/data, a symlink to
// core/data: /data/curves/{ST}.json, /data/states/{ST}.json, /data/summary.json,
// /data/smi.json, /data/state-empirical.json, and the civic/geographic tables.
// On production build, seoPrerenderPlugin enriches index.html, caseworker.html,
// and places.html with full SEO/GEO metadata + prerendered semantic HTML, generates
// 51 static state pages in dist/places/{slug}.html, and emits sitemap.xml + llms.txt.
// In development, /api/* is proxied to `wrangler dev` (worker/, port 8787).

/** Match Cloudflare Workers clean-URL asset routing in `vite dev` and `vite preview`. */
const cleanUrlsPlugin = (): Plugin => {
  const distDir = resolve(import.meta.dirname, "dist");
  const rewriteCleanUrl = (url: string): string =>
    url
      .replace(/^\/(caseworker|places|methodology)\/?(?=\?|$)/, "/$1.html")
      .replace(/^\/(places|guides)\/([a-z0-9-]+)\/?(?=\?|$)/, "/$1/$2.html");

  return {
    name: "bm-clean-urls",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();
        const pathname = req.url.split("?")[0] ?? "";
        const staticMatch = pathname.match(/^\/(methodology|(?:places|guides)\/[a-z0-9-]+)\/?$/);
        if (staticMatch) {
          const builtFile = resolve(distDir, `${staticMatch[1]}.html`);
          if (existsSync(builtFile)) {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(readFileSync(builtFile, "utf8"));
            return;
          }
        }
        req.url = rewriteCleanUrl(req.url);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url) req.url = rewriteCleanUrl(req.url);
        next();
      });
    },
  };
};

const seoPrerenderPlugin = (): Plugin => ({
  name: "bm-seo-prerender",
  apply: "build",
  closeBundle() {
    const distDir = resolve(import.meta.dirname, "dist");
    const repoRoot = resolve(import.meta.dirname, "..");
    prerenderSeoDist(distDir, repoRoot);
  },
});

export default defineConfig({
  plugins: [cleanUrlsPlugin(), seoPrerenderPlugin()],
  server: {
    fs: { allow: [resolve(import.meta.dirname, "..")] },
    proxy: { "/api": "http://localhost:8787" },
  },
  build: {
    rollupOptions: {
      input: {
        citizen: resolve(import.meta.dirname, "index.html"),
        caseworker: resolve(import.meta.dirname, "caseworker.html"),
        places: resolve(import.meta.dirname, "places.html"),
      },
    },
  },
});
