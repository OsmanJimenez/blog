import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createEditorialService } from "../src/infrastructure/composition";

/**
 * Computes a deterministic fingerprint of the public site state at the current instant.
 * Used by GitHub Actions scheduled workflows to skip unnecessary builds/deployments
 * when neither code/config nor the set of publicly visible posts has changed.
 */
async function main() {
  const rootDir = process.cwd();
  const service = createEditorialService(rootDir, new Date());
  const publicPosts = await service.getPublicPosts();

  const hash = createHash("sha256");
  hash.update(readFileSync(resolve(rootDir, "config/site.json"), "utf-8"));
  hash.update(readFileSync(resolve(rootDir, "config/theme.json"), "utf-8"));
  hash.update(readFileSync(resolve(rootDir, "config/redirects.json"), "utf-8"));

  for (const post of publicPosts) {
    hash.update(
      JSON.stringify({
        id: post.id,
        slug: post.slug,
        title: post.title,
        description: post.description,
        publishedAt: post.publishedAt,
        updatedAt: post.updatedAt,
        featured: post.featured,
        authorId: post.author.id,
        authorName: post.author.name,
        categoryId: post.category.id,
        tags: post.tags.map((t) => t.id),
        wordCount: post.readingMetrics.wordCount,
      })
    );
  }

  console.log(hash.digest("hex"));
}

void main();
