import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

// Three HTML entrypoints, one design system (@hotgap/design-system/styles.css,
// imported by app/src/bm/{calc,places}/main.ts so Vite bundles the CSS and
// hashes the local Libre Franklin and IBM Plex Mono .woff2 files into dist/assets/).
// Committed data is served as static assets from app/public/data, a symlink to
// core/data: /data/curves/{ST}.json, /data/states/{ST}.json, /data/summary.json,
// /data/smi.json, /data/state-empirical.json, and the civic/geographic tables.
// In development, /api/* is proxied to `wrangler dev` (worker/, port 8787).

/** Match Cloudflare Workers clean-URL asset routing (/caseworker, /places) in `vite dev`. */
const cleanUrlsPlugin = (): Plugin => ({
  name: "bm-clean-urls",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url) req.url = req.url.replace(/^\/(caseworker|places)\/?(?=\?|$)/, "/$1.html");
      next();
    });
  },
});

export default defineConfig({
  plugins: [cleanUrlsPlugin()],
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
