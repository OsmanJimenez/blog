import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Google News Sitemap — strictly includes ONLY `type === "news"` public posts
 * published within the last 48 hours, per official Google News guidelines.
 */
export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
  const posts = await editorialService.getPublicPosts();
  const cutoffMs = Date.now() - 48 * 60 * 60 * 1000;

  const eligibleNews = posts.filter((post) => {
    if (post.type !== "news" || !post.publishedAt) return false;
    return Date.parse(post.publishedAt) >= cutoffMs;
  });

  const urlsXml = eligibleNews
    .map((post) => {
      const loc = buildCanonicalUrl(site.url, routes.post(post.slug));
      return [
        "  <url>",
        `    <loc>${escapeXml(loc)}</loc>`,
        "    <news:news>",
        "      <news:publication>",
        `        <news:name>${escapeXml(site.name)}</news:name>`,
        `        <news:language>${escapeXml(site.language)}</news:language>`,
        "      </news:publication>",
        `      <news:publication_date>${escapeXml(post.publishedAt!)}</news:publication_date>`,
        `      <news:title>${escapeXml(post.title)}</news:title>`,
        "    </news:news>",
        "  </url>",
      ].join("\n");
    })
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">',
    ...(urlsXml ? [urlsXml] : []),
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
};
