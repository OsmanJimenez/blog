import { hubArchive, hubPageCount, resolveDiscoveryHubs } from "@domain/discovery-hubs";
import { findReadingPathMemberships, resolveReadingPaths, type ReadingPathDefinition } from "@domain/reading-paths";
import { describe, expect, it } from "vitest";
import {
  buildCanonicalUrl,
  calculateReadingMetrics,
  findRelatedPosts,
  formatPostDate,
  isActiveRoute,
  isPostPublic,
  routes,
  selectFeaturedRotations,
  sortPostsByDateDesc,
  type Author,
  type Category,
  type PostSummary,
  type Tag,
} from "@domain/index";

const author: Author = {
  id: "osman-jimenez",
  slug: "osman-jimenez",
  name: "Osman Jimenez",
  role: "Systems Engineer",
  bio: "Ingeniero de sistemas.",
  avatar: null,
  website: "https://osmanjimenez.dev",
  social: {},
};

const catSoftware: Category = {
  id: "software",
  slug: "software",
  name: "Software",
  description: "Ingeniería de software",
  icon: "code",
  color: "#1D4ED8",
  order: 1,
};

const catInfra: Category = {
  id: "infra",
  slug: "infra",
  name: "Infra",
  description: "Infraestructura",
  icon: "server",
  color: "#0F766E",
  order: 2,
};

const tagAstro: Tag = { id: "astro", slug: "astro", name: "Astro", description: "Astro" };
const tagTs: Tag = { id: "ts", slug: "ts", name: "TypeScript", description: "TS" };
const tagSeo: Tag = { id: "seo", slug: "seo", name: "SEO", description: "SEO" };

function makePost(overrides: Partial<PostSummary>): PostSummary {
  return {
    id: "p1",
    slug: "p1",
    title: "Post 1",
    description: "Descripción de prueba suficientemente larga.",
    author,
    category: catSoftware,
    tags: [tagAstro],
    cover: null,
    type: "article",
    status: "published",
    featured: false,
    publishedAt: "2026-04-01T10:00:00Z",
    updatedAt: null,
    sources: [],
    readingMetrics: { minutes: 3, wordCount: 600 },
    ...overrides,
  };
}

describe("Domain publication rules", () => {
  const refDate = new Date("2026-04-10T12:00:00Z");

  it("evaluates editorial statuses accurately", () => {
    expect(isPostPublic({ status: "draft", publishedAt: "2026-01-01T00:00:00Z" }, refDate)).toBe(false);
    expect(isPostPublic({ status: "archived", publishedAt: "2026-01-01T00:00:00Z" }, refDate)).toBe(false);
    expect(isPostPublic({ status: "published", publishedAt: null }, refDate)).toBe(false);
    expect(isPostPublic({ status: "published", publishedAt: "2026-04-01T10:00:00Z" }, refDate)).toBe(true);
    expect(isPostPublic({ status: "scheduled", publishedAt: "2026-04-10T11:59:59Z" }, refDate)).toBe(true);
    expect(isPostPublic({ status: "scheduled", publishedAt: "2026-04-10T12:00:01Z" }, refDate)).toBe(false);
  });

  it("sorts posts chronologically descending", () => {
    const a = makePost({ id: "a", publishedAt: "2026-01-01T00:00:00Z" });
    const b = makePost({ id: "b", publishedAt: "2026-04-01T00:00:00Z" });
    const c = makePost({ id: "c", publishedAt: "2026-02-01T00:00:00Z" });
    expect(sortPostsByDateDesc([a, b, c]).map((p) => p.id)).toEqual(["b", "c", "a"]);
  });

  it("calculates reading metrics deterministically", () => {
    const text = Array.from({ length: 440 }, () => "palabra").join(" ");
    const metrics = calculateReadingMetrics(text, 220);
    expect(metrics.wordCount).toBe(440);
    expect(metrics.minutes).toBe(2);
    expect(calculateReadingMetrics("breve").minutes).toBe(1);
  });

  it("ranks related posts by shared tags, category, and date while excluding self and drafts", () => {
    const target = makePost({ id: "target", category: catSoftware, tags: [tagAstro, tagTs] });
    const bestMatch = makePost({ id: "best", category: catSoftware, tags: [tagAstro, tagTs] });
    const tagMatch = makePost({ id: "tag-only", category: catInfra, tags: [tagAstro] });
    const catMatch = makePost({ id: "cat-only", category: catSoftware, tags: [tagSeo] });
    const draftMatch = makePost({ id: "draft", status: "draft", category: catSoftware, tags: [tagAstro, tagTs] });
    const unrelated = makePost({ id: "unrelated", category: catInfra, tags: [tagSeo] });

    const related = findRelatedPosts(
      target,
      [target, unrelated, catMatch, draftMatch, tagMatch, bestMatch],
      4,
      refDate
    );

    expect(related.map((p) => p.id)).toEqual(["best", "tag-only", "cat-only"]);
  });

  it("builds canonical URLs and detects active routes", () => {
    expect(routes.post("hola-mundo")).toBe("/posts/hola-mundo/");
    expect(routes.posts(1)).toBe("/posts/");
    expect(routes.posts(3)).toBe("/posts/page/3/");
    expect(buildCanonicalUrl("https://blog.osmanjimenez.dev/", "/posts/hola/")).toBe(
      "https://blog.osmanjimenez.dev/posts/hola/"
    );
    expect(isActiveRoute("/posts/mi-post/", "/posts/")).toBe(true);
    expect(isActiveRoute("/categories/", "/")).toBe(false);
    expect(isActiveRoute("/", "/")).toBe(true);
  });

  it("formats publication dates with 24-hour time in configured timezone", () => {
    const formatted = formatPostDate("2026-01-14T09:00:00-05:00", "es-ES", "America/Bogota");
    expect(formatted).toContain("14 de enero de 2026");
    expect(formatted).toContain("09:00");
  });

  it("rotates featured post slides deterministically by date without duplicates", () => {
    const catalog = Array.from({ length: 15 }, (_, idx) =>
      makePost({
        id: `post-${idx + 1}`,
        slug: `post-${idx + 1}`,
        featured: idx < 3,
        cover: { src: `/cover-${idx + 1}.webp`, alt: "Cover" },
      })
    );

    const dayA1 = selectFeaturedRotations(catalog, new Date("2026-05-01T12:00:00Z"), { slides: 5, perSlide: 3 });
    const dayA2 = selectFeaturedRotations(catalog, new Date("2026-05-01T18:00:00Z"), { slides: 5, perSlide: 3 });
    const dayB = selectFeaturedRotations(catalog, new Date("2026-05-02T12:00:00Z"), { slides: 5, perSlide: 3 });

    expect(dayA1).toHaveLength(5);
    expect(dayA1.map((g) => g.map((p) => p.id))).toEqual(dayA2.map((g) => g.map((p) => p.id)));
    expect(dayA1.map((g) => g.map((p) => p.id))).not.toEqual(dayB.map((g) => g.map((p) => p.id)));

    const flatIds = dayA1.flat().map((p) => p.id);
    expect(new Set(flatIds).size).toBe(flatIds.length);
  });
});

describe("Editorial reading paths", () => {
  const definition: ReadingPathDefinition = {
    slug: "ruta-prueba",
    topic: "Software",
    title: "Ruta de prueba",
    description: "Descripción de ruta.",
    goal: "Aprender algo.",
    steps: [
      { label: "Primero", postSlug: "uno" },
      { label: "Segundo", postSlug: "dos" },
      { label: "Tercero", postSlug: "tres" },
    ],
  };
  const posts = [
    makePost({ id: "tres", slug: "tres", readingMetrics: { minutes: 5, wordCount: 1000 } }),
    makePost({ id: "uno", slug: "uno" }),
    makePost({ id: "dos", slug: "dos", readingMetrics: { minutes: 4, wordCount: 800 } }),
  ];

  it("preserves curated order and calculates reading time rather than duplicating metadata", () => {
    const paths = resolveReadingPaths([definition], posts);
    expect(paths[0]?.steps.map(({ post }) => post.slug)).toEqual(["uno", "dos", "tres"]);
    expect(paths[0]?.readingMinutes).toBe(12);
    expect(findReadingPathMemberships(paths, "uno")[0]?.next?.post.slug).toBe("dos");
    expect(findReadingPathMemberships(paths, "tres")[0]?.next).toBeUndefined();
    expect(findReadingPathMemberships(paths, "cuatro")).toEqual([]);
  });

  it("omits paths with missing or noindex entries, preventing incomplete paths and dead links", () => {
    expect(resolveReadingPaths([definition], posts.slice(0, 2))).toEqual([]);
    const noindex = posts.map((post) => post.slug === "dos" ? { ...post, seo: { noindex: true } } : post);
    expect(resolveReadingPaths([definition], noindex)).toEqual([]);
  });

  it("rejects duplicate paths, duplicated steps, invalid slugs and thin paths", () => {
    expect(() => resolveReadingPaths([definition, definition], posts)).toThrow();
    expect(() => resolveReadingPaths([{ ...definition, slug: "../bad" }], posts)).toThrow();
    expect(() => resolveReadingPaths([{ ...definition, steps: definition.steps.slice(0, 2) }], posts)).toThrow();
    expect(() => resolveReadingPaths([{ ...definition, steps: [{ label: "Duplicado", postSlug: "uno" }, ...definition.steps] }], posts)).toThrow();
  });
});

describe("Discovery hubs", () => {
  const siteUrl = "https://example.com";
  const definition = {
    slug: "front-web",
    title: "Frontend",
    description: "Frontend y web",
    goal: "Entender una interfaz",
    tagIds: ["astro", "ts"],
    curatedPostSlugs: ["c", "external", "other"],
    readingPathSlugs: ["interfaces"],
  };

  it("resolves only indexable posts matching actual tags or exact editorial type, without duplicate curated items", () => {
    const posts = [
      makePost({ id: "a", slug: "a", type: "guide", publishedAt: "2026-04-04T10:00:00Z" }),
      makePost({ id: "b", slug: "b", type: "guide", tags: [tagTs], publishedAt: "2026-04-03T10:00:00Z" }),
      makePost({ id: "c", slug: "c", type: "guide", publishedAt: "2026-04-02T10:00:00Z" }),
      makePost({ id: "other", slug: "other", type: "opinion", tags: [tagSeo] }),
      makePost({ id: "private", slug: "private", type: "guide", seo: { noindex: true } }),
      makePost({ id: "external", slug: "external", type: "guide", seo: { canonicalUrl: "https://other.example/article/" } }),
    ];
    const result = resolveDiscoveryHubs([definition], posts, siteUrl);
    const hub = result.themes[0]!;
    expect(hub.posts.map((p) => p.slug)).toEqual(["a", "b", "c"]);
    expect(hub.curated.map((p) => p.slug)).toEqual(["c"]);
    expect(hubArchive(hub).map((p) => p.slug)).toEqual(["a", "b"]);
    expect(hubPageCount(hub, 1)).toBe(2);
    expect(result.formats.map((f) => [f.postType, f.posts.length])).toEqual([["guide", 3]]);
    expect(result.smallFormats.map((f) => [f.type, f.posts.length])).toEqual([["opinion", 1]]);
  });

  it("does not generate empty or thin hubs, and keeps sparse formats directly discoverable", () => {
    const post = makePost({ id: "a", slug: "a", type: "tutorial" });
    const result = resolveDiscoveryHubs([definition], [post], siteUrl);
    expect(result.themes).toEqual([]);
    expect(result.formats).toEqual([]);
    expect(result.smallFormats[0]?.posts).toEqual([post]);
  });

  it("rejects invalid group configuration and yields stable independent URLs", () => {
    expect(() => resolveDiscoveryHubs([definition, definition], [], siteUrl)).toThrow();
    expect(() => resolveDiscoveryHubs([{ ...definition, slug: "../bad" }], [], siteUrl)).toThrow();
    expect(routes.discoveryHub("tema", "front-web")).toBe("/explorar/tema/front-web/");
    expect(routes.discoveryHub("formato", "guias", 2)).toBe("/explorar/formato/guias/page/2/");
  });
});
