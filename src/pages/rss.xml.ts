import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";

export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
  const posts = await editorialService.getPublicPosts();

  return rss({
    title: site.name,
    description: site.description,
    site: site.url,
    xmlns: {
      atom: "http://www.w3.org/2005/Atom",
    },
    customData: `<language>${site.language}</language><atom:link href="${buildCanonicalUrl(site.url, routes.rss())}" rel="self" type="application/rss+xml" />`,
    items: posts.map((post) => ({
      title: post.title,
      description: post.description,
      pubDate: post.publishedAt ? new Date(post.publishedAt) : new Date(),
      link: routes.post(post.slug),
      author: post.author.name,
      categories: [post.category.name, ...post.tags.map((t) => t.name)],
    })),
  });
};
