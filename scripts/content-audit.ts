import { createEditorialService } from "../src/infrastructure/composition";
import { FileContentRepository } from "../src/infrastructure/content/file-content-repository";

async function main() {
  const rootDir = process.cwd();
  const repo = new FileContentRepository(rootDir);
  const service = createEditorialService(rootDir);

  const [allPosts, publicPosts, categories, tags, authors] = await Promise.all([
    repo.getAllPostSummaries(),
    service.getPublicPosts(),
    service.getCategoriesWithCounts(true),
    service.getTagsWithCounts(true),
    service.getAuthorsWithCounts(),
  ]);

  const byStatus = new Map<string, number>();
  let totalWords = 0;
  let withoutSources = 0;

  for (const post of allPosts) {
    byStatus.set(post.status, (byStatus.get(post.status) ?? 0) + 1);
    totalWords += post.readingMetrics.wordCount;
    if (post.sources.length === 0 && post.status === "published") {
      withoutSources++;
    }
  }

  const orphans: string[] = [];
  for (const post of publicPosts) {
    const related = await service.getRelatedPosts(post, 1);
    if (related.length === 0) {
      orphans.push(post.slug);
    }
  }

  console.log("=== Auditoría Editorial ===");
  console.log(`Total publicaciones registradas: ${allPosts.length}`);
  console.log(`Publicaciones públicas actuales: ${publicPosts.length}`);
  for (const [status, count] of byStatus) {
    console.log(`  - ${status}: ${count}`);
  }
  console.log(`Promedio de palabras por artículo: ${allPosts.length ? Math.round(totalWords / allPosts.length) : 0}`);
  console.log(`Artículos publicados sin fuentes: ${withoutSources}`);
  console.log(`Publicaciones huérfanas (sin relacionados): ${orphans.length}${orphans.length ? ` (${orphans.join(", ")})` : ""}`);
  console.log(`Autores: ${authors.length} | Categorías: ${categories.length} | Etiquetas: ${tags.length}`);
}

void main();
