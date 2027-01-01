import type { APIRoute } from "astro";
import { buildCanonicalUrl, routes } from "@domain/urls";
import { editorialService } from "@infrastructure/composition";
import { getReadingPaths } from "@infrastructure/reading-paths";
import { getDiscoveryHubs } from "@infrastructure/discovery-hubs";

// Keep link labels and descriptions on one line and escape Markdown metacharacters.
function markdownText(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[\\[\]`*_]/g, "\\$&");
}

export const GET: APIRoute = async () => {
  const site = editorialService.getSiteConfig();
  const [posts, categories] = await Promise.all([
    editorialService.getPublicPosts(),
    editorialService.getCategoriesWithCounts(false),
  ]);

  const canonical = (pathname: string) => buildCanonicalUrl(site.url, pathname);
  const link = (title: string, pathname: string, description: string) =>
    `- [${markdownText(title)}](${canonical(pathname)}): ${markdownText(description)}`;

  // Use the same publication rules as RSS and article pages; additionally omit
  // noindex articles and those with a different canonical destination.
  const eligible = posts.filter((post) => {
    const ownUrl = canonical(routes.post(post.slug));
    return !post.seo?.noindex &&
      (!post.seo?.canonicalUrl || post.seo.canonicalUrl === ownUrl);
  });

  const lines = [
    `# ${markdownText(site.name)}`,
    "",
    `> ${markdownText(site.description)}`,
    "",
    "Portal técnico en español. Las fichas de cada artículo incluyen el contenido completo, autoría, fechas y fuentes cuando constan en la publicación. Este índice se genera durante cada compilación con el mismo servicio editorial que el archivo de artículos y RSS; no incluye borradores ni publicaciones futuras.",
    "",
    "## Navegación y contexto editorial",
    "",
    link("Inicio", routes.home(), "Selección editorial y publicaciones recientes."),
    link("Todos los artículos", routes.posts(), "Archivo cronológico paginado."),
    link("Categorías", routes.categories(), "Temáticas editoriales y sus artículos."),
    link("Acerca del blog", routes.page("about"), "Propósito, equipo editorial y metodología."),
    link("Política editorial", routes.page("editorial-policy"), "Criterios de publicación y fuentes."),
    link("Búsqueda", routes.search(), "Búsqueda por título, contenido y filtros."),
    "",
  ];

  for (const { category } of categories) {
    const recent = eligible.filter((post) => post.category.id === category.id).slice(0, 5);
    if (!recent.length) continue;
    lines.push(
      `## ${markdownText(category.name)}`,
      "",
      link(category.name, routes.category(category.slug), category.description),
      ...recent.map((post) => link(post.title, routes.post(post.slug), post.description)),
      "",
    );
  }

  const discovery = await getDiscoveryHubs(eligible);
  if (discovery.themes.length || discovery.formats.length) {
    lines.push(
      "## Explorador temático y formatos editoriales",
      "",
      link("Explorar conocimiento", routes.explore(), "Áreas de interés por etiquetas, formatos editoriales y rutas de aprendizaje."),
      ...[...discovery.themes, ...discovery.formats].map((hub) => link(hub.title, routes.discoveryHub(hub.kind, hub.slug), hub.description)),
      "",
    );
  }

  const readingPaths = await getReadingPaths(eligible);
  if (readingPaths.length) {
    lines.push(
      "## Rutas de aprendizaje",
      "",
      link("Todas las rutas", routes.readingPaths(), "Recorridos editoriales ordenados a partir de artículos publicados."),
      ...readingPaths.map((path) => link(path.title, routes.readingPath(path.slug), path.description)),
      "",
    );
  }

  lines.push(
    "## Optional",
    "",
    link("RSS", routes.rss(), "Feed de publicaciones visibles."),
    link("Índice de sitemaps", routes.sitemap(), "Descubrimiento de todas las páginas públicas."),
    "",
  );

  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
