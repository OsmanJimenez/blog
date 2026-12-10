import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { EditorialService } from "../src/application/editorial-service";
import { FileConfigRepository } from "../src/infrastructure/configuration/file-config-repository";
import { FileContentRepository } from "../src/infrastructure/content/file-content-repository";

async function benchmarkCount(count: number) {
  const rootDir = process.cwd();
  const tmpDir = resolve(rootDir, ".benchmark-tmp", `scale-${count}`);
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(resolve(tmpDir, "posts"), { recursive: true });

  // Copy shared normalized entities
  cpSync(resolve(rootDir, "content/authors"), resolve(tmpDir, "authors"), { recursive: true });
  cpSync(resolve(rootDir, "content/categories"), resolve(tmpDir, "categories"), { recursive: true });
  cpSync(resolve(rootDir, "content/tags"), resolve(tmpDir, "tags"), { recursive: true });

  const categories = [
    "categories/software.json",
    "categories/artificial-intelligence.json",
    "categories/infrastructure.json",
    "categories/digital-tools.json",
  ];
  const tagPool = [
    "tags/astro.json",
    "tags/typescript.json",
    "tags/architecture.json",
    "tags/cloudflare.json",
    "tags/seo.json",
    "tags/web-performance.json",
    "tags/ai-workflows.json",
    "tags/tailwind-css.json",
  ];

  const genStart = performance.now();
  for (let i = 1; i <= count; i++) {
    const slug = `benchmark-post-${i}`;
    const postDir = resolve(tmpDir, "posts", slug);
    mkdirSync(postDir, { recursive: true });
    const postJson = {
      id: slug,
      slug,
      title: `Artículo sintético de referencia número ${i}`,
      description: `Descripción sintética generada para medir el rendimiento del motor con ${count} publicaciones.`,
      author: "authors/editorial-team.json",
      category: categories[i % categories.length],
      tags: [tagPool[i % tagPool.length], tagPool[(i + 3) % tagPool.length]],
      content: "./content.md",
      cover: null,
      type: "article",
      status: "published",
      featured: i <= 3,
      publishedAt: new Date(Date.UTC(2026, 0, 1, 12, 0, 0) - i * 3600_000).toISOString(),
      updatedAt: null,
      sources: [],
    };
    writeFileSync(resolve(postDir, "post.json"), JSON.stringify(postJson), "utf-8");
    writeFileSync(
      resolve(postDir, "content.md"),
      `## Sección de prueba ${i}\n\nContenido sintético para medición de indexación, tiempo de lectura y relaciones editoriales.\n`,
      "utf-8"
    );
  }
  const genMs = performance.now() - genStart;

  const start = performance.now();
  const contentRepo = new FileContentRepository(rootDir, { contentDir: tmpDir });
  const configRepo = new FileConfigRepository(rootDir);
  const service = new EditorialService(contentRepo, configRepo, new Date("2026-12-31T00:00:00Z"));

  const publicPosts = await service.getPublicPosts();
  const indexMs = performance.now() - start;

  const relStart = performance.now();
  const samplePost = publicPosts[0];
  const related = samplePost ? await service.getRelatedPosts(samplePost, 4) : [];
  const relatedMs = performance.now() - relStart;

  const memMb = Math.round((process.memoryUsage().heapUsed / 1024 / 1024) * 10) / 10;

  rmSync(tmpDir, { recursive: true, force: true });

  return {
    count,
    fixtureGenMs: Math.round(genMs),
    indexAndValidateMs: Math.round(indexMs),
    relatedLookupMs: Math.round(relatedMs * 100) / 100,
    publicPostsLoaded: publicPosts.length,
    relatedFound: related.length,
    heapUsedMb: memMb,
  };
}

async function main() {
  const results = [];
  for (const size of [100, 1000, 5000]) {
    results.push(await benchmarkCount(size));
  }
  rmSync(resolve(process.cwd(), ".benchmark-tmp"), { recursive: true, force: true });
  console.table(results);
}

void main();
