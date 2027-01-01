import type { Post, SiteConfig } from "@domain/entities";
import { buildCanonicalUrl, routes } from "@domain/urls";

function escapeMarkup(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function absoluteHttpUrl(value: string, base: string): string {
  const url = new URL(value, base);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("RSS resource must use HTTP(S)");
  }
  // Existing absolute URLs are metadata, not a normalization target.
  return /^https?:\/\//i.test(value) ? value : url.href;
}

function escapedUrl(value: string, base: string): string {
  return escapeMarkup(absoluteHttpUrl(value, base));
}

function dimensionAttributes(width?: number, height?: number): string {
  const format = (key: string, value?: number) =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? ` ${key}="${value}"`
      : "";
  return format("width", width) + format("height", height);
}

/** Cover, actual sanitized Markdown, and the source references visible on the page. */
export function buildFeedContent(post: Post, canonical: string): string {
  if (!post.html.trim()) throw new Error(`Empty RSS article: ${post.slug}`);
  const parts: string[] = [];
  if (post.cover) {
    const cover = post.cover;
    const dims = dimensionAttributes(cover.width, cover.height);
    const captions = [cover.caption, cover.credit ? `Crédito: ${cover.credit}` : null]
      .filter((value): value is string => Boolean(value))
      .map(escapeMarkup);
    parts.push(
      `<figure><img src="${escapedUrl(cover.src, canonical)}" alt="${escapeMarkup(cover.alt)}"${dims}>` +
        (captions.length ? `<figcaption>${captions.join(" · ")}</figcaption>` : "") +
        "</figure>"
    );
  }
  parts.push(post.html);
  if (post.sources.length) {
    const links = post.sources.map(
      (source) =>
        `<li><a href="${escapedUrl(source.url, canonical)}">${escapeMarkup(source.title)}</a></li>`
    );
    parts.push(`<section><h2>Fuentes y referencias</h2><ul>${links.join("")}</ul></section>`);
  }
  return parts.join("\n");
}

export function buildFeedItemMetadata(post: Post, siteUrl: string): string {
  const canonical = buildCanonicalUrl(siteUrl, routes.post(post.slug));
  // Keep the exact pre-existing media URL, including the generated OG fallback.
  const cover = post.cover;
  const imageUrl = cover
    ? escapedUrl(cover.src, canonical)
    : escapedUrl(routes.ogImage(post.slug), canonical);
  // cardSrc is emitted only when a local image has been optimized to WebP;
  // remote MIME types must not be guessed from suffixes.
  const type = !cover ? ' type="image/png"' : cover.cardSrc ? ' type="image/webp"' : "";
  // Fallback OG PNG is generated at 1200 × 630 by the existing OG endpoint.
  const dimensions = cover
    ? dimensionAttributes(cover.width, cover.height)
    : dimensionAttributes(1200, 630);
  const details = cover
    ? `<media:description type="plain">${escapeMarkup(cover.alt)}</media:description>` +
      (cover.credit ? `<media:credit>${escapeMarkup(cover.credit)}</media:credit>` : "")
    : "";
  // RSS 2.0's author field requires an email address; our public author
  // contracts contain only a name, so expose the real name via Dublin Core.
  return (
    `<dc:creator>${escapeMarkup(post.author.name)}</dc:creator>` +
    (post.updatedAt
      ? `<atom:updated>${escapeMarkup(new Date(post.updatedAt).toISOString())}</atom:updated>`
      : "") +
    `<media:content url="${imageUrl}" medium="image"${type}${dimensions}>${details}</media:content>`
  );
}

export function buildFeedChannelMetadata(
  site: SiteConfig,
  feedPath: string = routes.rss()
): string {
  return (
    `<language>${escapeMarkup(site.language)}</language>` +
    `<atom:link href="${escapedUrl(feedPath, site.url)}" rel="self" type="application/rss+xml" />` +
    `<atom:logo>${escapedUrl(site.identity.logo, site.url)}</atom:logo>` +
    `<atom:icon>${escapedUrl(site.identity.favicon, site.url)}</atom:icon>`
  );
}
