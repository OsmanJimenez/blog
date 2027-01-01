import { POST_TYPE_LABELS, type PostSummary, type PostType, type Tag } from "./entities";
import { sortPostsByDateDesc } from "./publication-rules";
import { buildCanonicalUrl, routes } from "./urls";

export interface TechnologyHubDefinition {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly goal: string;
  readonly tagIds: readonly string[];
  readonly curatedPostSlugs: readonly string[];
  readonly readingPathSlugs: readonly string[];
}

export type HubKind = "tema" | "formato";
export interface DiscoveryHub {
  readonly kind: HubKind;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly goal?: string;
  readonly posts: readonly PostSummary[];
  readonly curated: readonly PostSummary[];
  readonly tags: readonly Tag[];
  readonly readingPathSlugs: readonly string[];
  readonly postType?: PostType;
}

export const MIN_HUB_POSTS = 3;

const FORMATS: readonly { type: PostType; slug: string; title: string; description: string }[] = [
  { type: "tutorial", slug: "tutoriales", title: "Tutoriales", description: "Procedimientos prácticos para configurar, construir o probar una solución paso a paso." },
  { type: "guide", slug: "guias", title: "Guías técnicas", description: "Explicaciones técnicas, criterios de diseño y recomendaciones aplicables a problemas de ingeniería." },
  { type: "troubleshooting", slug: "soluciones-tecnicas", title: "Soluciones técnicas", description: "Diagnóstico de errores y comportamientos inesperados, con las condiciones y acciones descritas en cada publicación." },
  { type: "comparison", slug: "comparativas", title: "Comparativas", description: "Contrastes entre herramientas o alternativas de implementación para identificar sus diferencias y límites." },
  { type: "case-study", slug: "casos-de-estudio", title: "Casos de estudio", description: "Decisiones y verificaciones en proyectos concretos, partiendo de los casos documentados en el portal." },
  { type: "research", slug: "investigaciones", title: "Investigaciones", description: "Exploraciones técnicas clasificadas por el equipo editorial como investigación, con sus fuentes y alcance documentados." },
  { type: "news", slug: "noticias", title: "Noticias técnicas", description: "Cambios de versiones, novedades y actualizaciones del ecosistema técnico que el portal publica como noticias." },
  { type: "article", slug: "articulos", title: "Artículos", description: "Publicaciones clasificadas como artículo general, distintas de las guías, tutoriales o noticias del catálogo." },
  { type: "opinion", slug: "opiniones", title: "Opiniones", description: "Reflexiones y perspectivas editoriales expresamente clasificadas como opinión." },
  { type: "review", slug: "resenas", title: "Reseñas", description: "Evaluaciones de productos o herramientas clasificadas como reseña por el equipo editorial." },
];

const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Input is already filtered for public visibility by the editorial service. */
export function resolveDiscoveryHubs(
  definitions: readonly TechnologyHubDefinition[],
  publicPosts: readonly PostSummary[],
  siteUrl: string
) {
  const eligible = sortPostsByDateDesc(publicPosts.filter((post) =>
    !post.seo?.noindex && (!post.seo?.canonicalUrl ||
      post.seo.canonicalUrl === buildCanonicalUrl(siteUrl, routes.post(post.slug)))));
  const seen = new Set<string>();
  const themes: DiscoveryHub[] = [];
  for (const definition of definitions) {
    if (!SAFE_SLUG.test(definition.slug) || seen.has(definition.slug) ||
      !definition.title.trim() || !definition.description.trim() || !definition.goal.trim() ||
      definition.tagIds.length < 2 ||
      new Set(definition.tagIds).size !== definition.tagIds.length ||
      new Set(definition.curatedPostSlugs).size !== definition.curatedPostSlugs.length ||
      ![...definition.tagIds, ...definition.curatedPostSlugs, ...definition.readingPathSlugs].every((slug) => SAFE_SLUG.test(slug))) {
      throw new Error(`Centro temático inválido: ${definition.slug}`);
    }
    seen.add(definition.slug);
    const wanted = new Set(definition.tagIds);
    const posts = eligible.filter((post) => post.tags.some((tag) => wanted.has(tag.id)));
    if (posts.length < MIN_HUB_POSTS) continue;
    const bySlug = new Map(posts.map((post) => [post.slug, post]));
    const availableTags = new Map(posts.flatMap((post) => post.tags.filter((tag) => wanted.has(tag.id)).map((tag) => [tag.id, tag] as const)));
    themes.push({
      kind: "tema", slug: definition.slug, title: definition.title,
      description: definition.description, goal: definition.goal, posts,
      curated: definition.curatedPostSlugs.flatMap((slug) => {
        const post = bySlug.get(slug);
        return post ? [post] : [];
      }),
      tags: definition.tagIds.flatMap((id) => {
        const tag = availableTags.get(id);
        return tag ? [tag] : [];
      }),
      readingPathSlugs: definition.readingPathSlugs,
    });
  }

  const formats: DiscoveryHub[] = [];
  const smallFormats: { type: PostType; label: string; posts: readonly PostSummary[] }[] = [];
  for (const format of FORMATS) {
    const posts = eligible.filter((post) => post.type === format.type);
    if (posts.length >= MIN_HUB_POSTS) {
      formats.push({
        kind: "formato", slug: format.slug, title: format.title, description: format.description,
        posts, curated: [], tags: [], readingPathSlugs: [], postType: format.type,
      });
    } else if (posts.length > 0) {
      // Preserve discoverability of sparse types without creating thin archives.
      smallFormats.push({ type: format.type, label: POST_TYPE_LABELS[format.type], posts });
    }
  }

  return { themes, formats, smallFormats };
}

/** Keep curated entries out of the chronological archive so they never repeat on the hub. */
export function hubArchive(hub: DiscoveryHub): PostSummary[] {
  const curatedIds = new Set(hub.curated.map((post) => post.id));
  return hub.posts.filter((post) => !curatedIds.has(post.id));
}

export function hubPageCount(hub: DiscoveryHub, pageSize: number): number {
  return Math.max(1, Math.ceil(hubArchive(hub).length / Math.max(1, pageSize)));
}
