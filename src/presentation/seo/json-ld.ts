import type {
  Article,
  BlogPosting,
  BreadcrumbList,
  ImageObject,
  NewsArticle,
  Person,
  ProfilePage,
  WebSite,
  WithContext,
} from "schema-dts";
import type { Author, Post, PostType, SiteConfig } from "@domain/entities";
import { buildCanonicalUrl, routes } from "@domain/urls";

export type EditorialSchemaType = "BlogPosting" | "Article" | "NewsArticle";

export function resolveEditorialSchemaType(type: PostType): EditorialSchemaType {
  if (type === "news") return "NewsArticle";
  if (type === "research" || type === "case-study") return "Article";
  return "BlogPosting";
}

export function buildWebsiteJsonLd(site: SiteConfig): WithContext<WebSite> {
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
): WithContext<BreadcrumbList> {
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

export function buildArticleJsonLd(
  site: SiteConfig,
  post: Post
): WithContext<BlogPosting | Article | NewsArticle> {
  const url = post.seo?.canonicalUrl ?? buildCanonicalUrl(site.url, routes.post(post.slug));
  const schemaType = resolveEditorialSchemaType(post.type);

  const imageUrl = post.cover
    ? post.cover.src.startsWith("http")
      ? post.cover.src
      : buildCanonicalUrl(site.url, post.cover.src)
    : buildCanonicalUrl(site.url, routes.ogImage(post.slug));

  const imageObject: ImageObject = {
    "@type": "ImageObject",
    url: imageUrl,
    width: String(post.cover?.width ?? 1200),
    height: String(post.cover?.height ?? 630),
    ...(post.cover?.alt ? { caption: post.cover.alt } : { caption: post.title }),
  };

  const authorEntity: Person = {
    "@type": "Person",
    name: post.author.name,
    url: buildCanonicalUrl(site.url, routes.author(post.author.slug)),
  };

  const base = {
    "@context": "https://schema.org" as const,
    "@type": schemaType,
    headline: post.seo?.title ?? post.title,
    description: post.seo?.description ?? post.description,
    url,
    mainEntityOfPage: {
      "@type": "WebPage" as const,
      "@id": url,
    },
    image: imageObject,
    datePublished: post.publishedAt ?? undefined,
    ...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
    inLanguage: site.language,
    wordCount: post.readingMetrics.wordCount,
    articleSection: post.category.name,
    keywords: post.tags.map((t) => t.name).join(", "),
    author: authorEntity,
    publisher: {
      "@type": "Organization" as const,
      name: site.name,
      url: site.url,
    },
  };

  return base as WithContext<BlogPosting | Article | NewsArticle>;
}

export function buildAuthorJsonLd(site: SiteConfig, author: Author): WithContext<ProfilePage> {
  const sameAs = [
    author.website,
    author.social.github,
    author.social.x,
    author.social.linkedin,
    author.social.mastodon,
  ].filter((v): v is string => Boolean(v));

  const authorUrl = buildCanonicalUrl(site.url, routes.author(author.slug));

  const person: Person = {
    "@type": "Person",
    name: author.name,
    jobTitle: author.role,
    description: author.bio,
    url: authorUrl,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    name: `${author.name} · ${site.name}`,
    url: authorUrl,
    inLanguage: site.language,
    mainEntity: person,
  };
}
