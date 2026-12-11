import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";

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
  const feedUrl = buildCanonicalUrl(site.url, routes.categoryRss(category.slug));

  return rss({
    title: `${category.name} · ${site.name}`,
    description: category.description,
    site: site.url,
    xmlns: {
      atom: "http://www.w3.org/2005/Atom",
      media: "http://search.yahoo.com/mrss/",
    },
    customData: `<language>${site.language}</language><atom:link href="${feedUrl}" rel="self" type="application/rss+xml" />`,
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
