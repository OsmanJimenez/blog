import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import definitions from "@config/discovery-hubs.json";
import paths from "@config/reading-paths.json";
import { type PostSummary } from "@domain/entities";

describe("Discovery configuration references real metadata", () => {
  it("uses stable existing tag IDs (not localized slugs) and curated posts with matching tags", () => {
    const tags = new Map(globSync("content/tags/*.json").map((file) => {
      const tag = JSON.parse(readFileSync(file, "utf8")) as { id: string; slug: string };
      return [tag.id, tag];
    }));
    const posts = new Map(globSync("content/posts/*/*/*/*/post.json").map((file) => {
      const post = JSON.parse(readFileSync(file, "utf8")) as Pick<PostSummary, "slug" | "status"> & { tags: string[] };
      return [post.slug, post];
    }));
    const routeSlugs = new Set(paths.map((path) => path.slug));
    for (const definition of definitions) {
      expect(definition.tagIds.length).toBeGreaterThanOrEqual(2);
      for (const id of definition.tagIds) expect(tags.has(id), id).toBe(true);
      for (const slug of definition.curatedPostSlugs) {
        const post = posts.get(slug);
        expect(post, slug).toBeDefined();
        expect(post?.tags.some((reference) => definition.tagIds.includes(reference.replace(/^tags\//, "").replace(/\.json$/, ""))), slug).toBe(true);
      }
      for (const slug of definition.readingPathSlugs) expect(routeSlugs.has(slug), slug).toBe(true);
    }
  });
});
