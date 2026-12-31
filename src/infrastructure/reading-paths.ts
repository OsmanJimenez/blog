import definitions from "@config/reading-paths.json";
import type { PostSummary } from "@domain/entities";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { resolveReadingPaths } from "@domain/reading-paths";
import { editorialService } from "@infrastructure/composition";

export function getReadingPaths(posts?: readonly PostSummary[]) {
  const site = editorialService.getSiteConfig();
  const resolve = (publicPosts: readonly PostSummary[]) => resolveReadingPaths(
    definitions,
    publicPosts.filter((post) => !post.seo?.canonicalUrl ||
      post.seo.canonicalUrl === buildCanonicalUrl(site.url, routes.post(post.slug)))
  );
  return posts
    ? Promise.resolve(resolve(posts))
    : editorialService.getPublicPosts().then(resolve);
}
