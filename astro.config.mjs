import { cpSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";

const siteConfig = JSON.parse(readFileSync(resolve("./config/site.json"), "utf-8"));
const redirectsConfig = JSON.parse(readFileSync(resolve("./config/redirects.json"), "utf-8"));

/** @type {Record<string, { status: 301 | 302 | 307 | 308; destination: string }>} */
const astroRedirects = {};
for (const entry of redirectsConfig.redirects ?? []) {
  astroRedirects[entry.from] = {
    status: entry.status ?? 301,
    destination: entry.to,
  };
}

export default defineConfig({
  site: siteConfig.url,
  output: "static",
  trailingSlash: "always",
  redirects: astroRedirects,
  build: {
    format: "directory",
  },
  integrations: [
    {
      name: "sync-generated-media",
      hooks: {
        "astro:build:done": ({ dir }) => {
          const sourceMedia = resolve("./public/media");
          if (existsSync(sourceMedia)) {
            const targetMedia = resolve(fileURLToPath(dir), "media");
            cpSync(sourceMedia, targetMedia, { recursive: true, force: true });
          }
        },
      },
    },
    sitemap({
      filter: (page) => {
        const pathname = new URL(page).pathname;
        if (pathname.startsWith("/search/")) return false;
        if (pathname.startsWith("/playground/")) return false;
        if (pathname.startsWith("/og/")) return false;
        if (pathname === "/404/" || pathname === "/404.html") return false;
        if (pathname === "/news-sitemap.xml") return false;
        return true;
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
