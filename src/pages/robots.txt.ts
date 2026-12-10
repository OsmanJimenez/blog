import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";

export const GET: APIRoute = () => {
  const site = editorialService.getSiteConfig();
  const sitemapUrl = buildCanonicalUrl(site.url, routes.sitemap());

  // Note: /search/ is intentionally NOT disallowed in robots.txt so crawlers can read its `noindex` meta tag.
  const body = [
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${sitemapUrl}`,
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
