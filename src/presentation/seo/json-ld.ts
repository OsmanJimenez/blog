import type {
  Article,
  BlogPosting,
  BreadcrumbList,
  CollectionPage,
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

  const policyUrl = buildCanonicalUrl(site.url, "/editorial-policy/");
  const copyrightYear = post.publishedAt ? new Date(post.publishedAt).getUTCFullYear() : new Date().getUTCFullYear();

  const imageObject: ImageObject = {
    "@type": "ImageObject",
    url: imageUrl,
    contentUrl: imageUrl,
    width: String(post.cover?.width ?? 1200),
    height: String(post.cover?.height ?? 630),
    caption: post.cover?.alt ?? post.title,
    creditText: post.cover?.credit ?? site.name,
    creator: {
      "@type": "Organization",
      name: site.name,
      url: site.url,
    },
    copyrightNotice: `© ${copyrightYear} ${site.name}`,
    license: policyUrl,
    acquireLicensePage: policyUrl,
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

export function buildAuthorJsonLd(
  site: SiteConfig,
  author: Author,
  options?: { postCount?: number; lastModified?: string | null }
): WithContext<ProfilePage> {
  const sameAs = [
    author.website,
    author.social.github,
    author.social.x,
    author.social.linkedin,
    author.social.mastodon,
  ].filter((v): v is string => Boolean(v));

  const authorUrl = buildCanonicalUrl(site.url, routes.author(author.slug));
  const avatarUrl = author.avatar
    ? author.avatar.startsWith("http")
      ? author.avatar
      : buildCanonicalUrl(site.url, author.avatar)
    : undefined;

  const person: Person = {
    "@type": "Person",
    identifier: author.id,
    name: author.name,
    alternateName: author.slug,
    jobTitle: author.role,
    description: author.bio,
    url: authorUrl,
    ...(avatarUrl ? { image: avatarUrl } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(typeof options?.postCount === "number" && options.postCount > 0
      ? {
          interactionStatistic: {
            "@type": "InteractionCounter",
            interactionType: { "@type": "WriteAction" },
            userInteractionCount: options.postCount,
          },
        }
      : {}),
  };

  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    name: `${author.name} · ${site.name}`,
    url: authorUrl,
    inLanguage: site.language,
    ...(options?.lastModified ? { dateModified: options.lastModified } : {}),
    mainEntity: person,
  };
}

/** An ordered collection of already-public documents, not duplicated article bodies. */
export function buildReadingCollectionJsonLd(
  site: SiteConfig,
  name: string,
  description: string,
  pathname: string,
  items: readonly { name: string; href: string }[]
): WithContext<CollectionPage> {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url: buildCanonicalUrl(site.url, pathname),
    inLanguage: site.language,
    mainEntity: {
      "@type": "ItemList",
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      numberOfItems: items.length,
      itemListElement: items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: buildCanonicalUrl(site.url, item.href),
      })),
    },
  };
}
