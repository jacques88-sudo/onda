import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { copyFileSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

/** The folder the site lives in: "/onda/" on GitHub Pages, "/" elsewhere. */
const base = process.env["BASE_PATH"] ?? "/";

export default defineConfig({
  base,
  define: { "import.meta.env.VITE_BUILT": JSON.stringify(new Date().toISOString()) },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: null,
      filename: "sw.js",
      manifest: false,
      workbox: {
        navigateFallback: `${base}index.html`,
        globPatterns: ["**/*.{html,js,css,svg,png,jpg,webmanifest,woff2}"],
        globIgnores: ["404.html"],
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.origin === "https://fonts.googleapis.com" ||
              url.origin === "https://fonts.gstatic.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "onda-fonts" },
          },
        ],
      },
    }),
    {
      // GitHub Pages answers unknown addresses with 404.html: the app opens the right page itself.
      name: "pages-fallback",
      apply: "build",
      closeBundle: () => copyFileSync("dist/index.html", "dist/404.html"),
    },
  ],
});
