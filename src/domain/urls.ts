export const routes = {
  home: () => "/",
  posts: (page?: number) => (page && page > 1 ? `/posts/page/${page}/` : "/posts/"),
  post: (slug: string) => `/posts/${encodeURIComponent(slug)}/`,
  categories: () => "/categories/",
  category: (slug: string, page?: number) =>
    page && page > 1
      ? `/categories/${encodeURIComponent(slug)}/page/${page}/`
      : `/categories/${encodeURIComponent(slug)}/`,
  tag: (slug: string, page?: number) =>
    page && page > 1
      ? `/tags/${encodeURIComponent(slug)}/page/${page}/`
      : `/tags/${encodeURIComponent(slug)}/`,
  author: (slug: string) => `/authors/${encodeURIComponent(slug)}/`,
  explore: () => "/explorar/",
  discoveryHub: (kind: "tema" | "formato", slug: string, page?: number) =>
    `/explorar/${kind}/${encodeURIComponent(slug)}/${page && page > 1 ? `page/${page}/` : ""}`,
  readingPaths: () => "/rutas/",
  readingPath: (slug: string) => `/rutas/${encodeURIComponent(slug)}/`,
  search: () => "/search/",
  page: (slug: string) => `/${encodeURIComponent(slug)}/`,
  rss: () => "/rss.xml",
  categoryRss: (slug: string) => `/categories/${encodeURIComponent(slug)}/rss.xml`,
  sitemap: () => "/sitemap-index.xml",
  newsSitemap: () => "/news-sitemap.xml",
  ogImage: (slug: string) => `/og/${encodeURIComponent(slug)}.png`,
} as const;

export function buildCanonicalUrl(siteUrl: string, pathname: string): string {
  const normalizedBase = siteUrl.endsWith("/") ? siteUrl.slice(0, -1) : siteUrl;
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function isActiveRoute(currentPathname: string, targetHref: string): boolean {
  const cleanCurrent = currentPathname.endsWith("/") ? currentPathname : `${currentPathname}/`;
  const cleanTarget = targetHref.endsWith("/") ? targetHref : `${targetHref}/`;
  if (cleanTarget === "/") {
    return cleanCurrent === "/";
  }
  return cleanCurrent === cleanTarget || cleanCurrent.startsWith(cleanTarget);
}
