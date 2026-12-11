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
      media: "http://search.yahoo.com/mrss/",
    },
    customData: `<language>${site.language}</language><atom:link href="${buildCanonicalUrl(site.url, routes.rss())}" rel="self" type="application/rss+xml" />`,
    items: posts.map((post) => {
      const canonical = buildCanonicalUrl(site.url, routes.post(post.slug));
      const imageUrl = post.cover
        ? post.cover.src.startsWith("http")
          ? post.cover.src
          : buildCanonicalUrl(site.url, post.cover.src)
        : buildCanonicalUrl(site.url, routes.ogImage(post.slug));

      return {
        title: post.title,
        description: post.description,
        pubDate: post.publishedAt ? new Date(post.publishedAt) : new Date(),
        link: canonical,
        author: post.author.name,
        categories: [post.category.name, ...post.tags.map((t) => t.name)],
        customData: `<guid isPermaLink="true">${canonical}</guid><media:content url="${imageUrl}" medium="image" />`,
      };
    }),
  });
};
