import rss, { type RSSFeedItem } from "@astrojs/rss";
import type { EditorialService } from "@application/editorial-service";
import type { PostSummary } from "@domain/entities";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { buildFeedChannelMetadata, buildFeedContent, buildFeedItemMetadata } from "./rss-content";

interface FeedOptions {
  title: string;
  description: string;
  feedPath: string;
}

/** Shared by the complete site feed and its existing category-specific feeds. */
export async function buildFullRssFeed(
  service: EditorialService,
  summaries: readonly PostSummary[],
  options: FeedOptions
): Promise<Response> {
  const site = service.getSiteConfig();
  const items: RSSFeedItem[] = [];
  // Render sequentially with the shared repository cache, preserving every
  // selected public item and bounding concurrent work on static build runners.
  for (const summary of summaries) {
    const canonical = buildCanonicalUrl(site.url, routes.post(summary.slug));
    const post = await service.getPublicPostBySlug(summary.slug, { feedBaseUrl: canonical });
    if (!post || !post.publishedAt) throw new Error(`Missing public RSS article: ${summary.slug}`);
    items.push({
      title: post.title,
      description: post.description,
      pubDate: new Date(post.publishedAt),
      link: canonical,
      content: buildFeedContent(post, canonical),
      categories: [post.category.name, ...post.tags.map((t) => t.name)],
      customData: buildFeedItemMetadata(post, site.url),
    });
  }

  return rss({
    title: options.title,
    description: options.description,
    site: site.url,
    xmlns: {
      atom: "http://www.w3.org/2005/Atom",
      media: "http://search.yahoo.com/mrss/",
      dc: "http://purl.org/dc/elements/1.1/",
    },
    customData: buildFeedChannelMetadata(site, options.feedPath),
    items,
  });
}
