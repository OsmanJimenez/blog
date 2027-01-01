import type { APIRoute } from "astro";
import { routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";
import { buildFullRssFeed } from "@infrastructure/feed/rss-feed";

export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
  const posts = await editorialService.getPublicPosts();
  return buildFullRssFeed(editorialService, posts, {
    title: site.name,
    description: site.description,
    feedPath: routes.rss(),
  });
};
