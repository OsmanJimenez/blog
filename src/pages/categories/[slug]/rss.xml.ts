import type { APIRoute } from "astro";
import { routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";
import { buildFullRssFeed } from "@infrastructure/feed/rss-feed";

export async function getStaticPaths() {
  const categories = await editorialService.getCategoriesWithCounts(false);
  return categories.map(({ category }) => ({
    params: { slug: category.slug },
    props: { category },
  }));
}

export const GET: APIRoute = async ({ props }) => {
  const site = editorialService.getSiteConfig();
  const category = props.category as { slug: string; name: string; description: string };
  const posts = await editorialService.getPostsByCategory(category.slug);
  return buildFullRssFeed(editorialService, posts, {
    title: `${category.name} · ${site.name}`,
    description: category.description,
    feedPath: routes.categoryRss(category.slug),
  });
};
