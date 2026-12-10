import type { Author, Post, SiteConfig } from "@domain/entities";
import { buildCanonicalUrl, routes } from "@domain/urls";

export function buildWebsiteJsonLd(site: SiteConfig): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    description: site.description,
    url: site.url,
    inLanguage: site.language,
  };
}

export function buildBreadcrumbJsonLd(
  site: SiteConfig,
  items: ReadonlyArray<{ name: string; href?: string }>
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      ...(item.href ? { item: buildCanonicalUrl(site.url, item.href) } : {}),
    })),
  };
}

export function buildArticleJsonLd(site: SiteConfig, post: Post): Record<string, unknown> {
  const url = buildCanonicalUrl(site.url, routes.post(post.slug));
  const image = post.cover
    ? post.cover.src.startsWith("http")
      ? post.cover.src
      : buildCanonicalUrl(site.url, post.cover.src)
    : buildCanonicalUrl(site.url, site.identity.socialImage);

  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.seo?.title ?? post.title,
    description: post.seo?.description ?? post.description,
    url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    image,
    datePublished: post.publishedAt,
    ...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
    inLanguage: site.language,
    wordCount: post.readingMetrics.wordCount,
    articleSection: post.category.name,
    keywords: post.tags.map((t) => t.name).join(", "),
    author: {
      "@type": "Person",
      name: post.author.name,
      url: buildCanonicalUrl(site.url, routes.author(post.author.slug)),
    },
    publisher: {
      "@type": "WebSite",
      name: site.name,
      url: site.url,
    },
  };
}

export function buildAuthorJsonLd(site: SiteConfig, author: Author): Record<string, unknown> {
  const sameAs = [
    author.website,
    author.social.github,
    author.social.x,
    author.social.linkedin,
    author.social.mastodon,
  ].filter((v): v is string => Boolean(v));

  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: author.name,
    jobTitle: author.role,
    description: author.bio,
    url: buildCanonicalUrl(site.url, routes.author(author.slug)),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}
