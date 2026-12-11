import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";

export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
  const posts = await editorialService.getPublicPosts();
  const sitemapUrl = buildCanonicalUrl(site.url, routes.sitemap());
  const newsSitemapUrl = buildCanonicalUrl(site.url, routes.newsSitemap());

  const cutoffMs = Date.now() - 48 * 60 * 60 * 1000;
  const hasRecentNews = posts.some(
    (p) => p.type === "news" && p.publishedAt && Date.parse(p.publishedAt) >= cutoffMs
  );

  const allowTraining = site.integrations.crawlers.allowAiTraining;

  // Separate search discovery (allowed) from AI model training (independently configurable).
  // Note: /search/ is intentionally NOT disallowed so crawlers can read its `noindex` meta directive.
  const lines = [
    "# Search discovery crawlers (traditional & generative search)",
    "User-agent: Googlebot",
    "Allow: /",
    "",
    "User-agent: Bingbot",
    "Allow: /",
    "",
    "User-agent: OAI-SearchBot",
    "Allow: /",
    "",
    "User-agent: PerplexityBot",
    "Allow: /",
    "",
    "# AI model training crawlers (configured independently in config/site.json)",
    "User-agent: GPTBot",
    allowTraining ? "Allow: /" : "Disallow: /",
    "",
    "User-agent: Google-Extended",
    allowTraining ? "Allow: /" : "Disallow: /",
    "",
    "# Default policy",
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${sitemapUrl}`,
    ...(hasRecentNews ? [`Sitemap: ${newsSitemapUrl}`] : []),
    "",
  ];

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
