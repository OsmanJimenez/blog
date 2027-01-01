import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { ContentRepository, PostRenderOptions } from "@application/ports";
import type { Author, Category, Post, PostCover, PostSummary, StaticPage, Tag } from "@domain/entities";
import { calculateReadingMetrics, isPostPublic } from "@domain/publication-rules";
import {
  authorSchema,
  categorySchema,
  postJsonSchema,
  tagSchema,
} from "@infrastructure/schemas/contracts";
import { processMarkdown } from "@infrastructure/markdown/processor";
import { optimizePostImage } from "./media-optimizer";
import { resolveSafePath } from "./path-security";

interface IndexedPostEntry {
  readonly summary: PostSummary;
  readonly postDir: string;
  readonly markdownPath: string;
  readonly rawMarkdown: string;
}

interface ContentIndex {
  readonly authorsByRef: Map<string, Author>;
  readonly authorsBySlug: Map<string, Author>;
  readonly categoriesByRef: Map<string, Category>;
  readonly categoriesBySlug: Map<string, Category>;
  readonly tagsByRef: Map<string, Tag>;
  readonly tagsBySlug: Map<string, Tag>;
  readonly postsBySlug: Map<string, IndexedPostEntry>;
  readonly postSummaries: readonly PostSummary[];
}

function collectJsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => join(dir, entry.name));
}

function collectPostJsonFiles(postsDir: string): string[] {
  if (!existsSync(postsDir)) return [];
  const results: string[] = [];

  const walk = (currentDir: string) => {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith("__benchmark-")) continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name === "post.json") {
        results.push(fullPath);
      }
    }
  };

  walk(postsDir);
  return results;
}

export class FileContentRepository implements ContentRepository {
  private readonly contentDir: string;
  private readonly publicDir: string;
  private readonly referenceDate: Date;
  private readonly useCache: boolean;
  private indexPromise: Promise<ContentIndex> | null = null;
  private readonly renderedPostCache = new Map<string, Post>();
  private readonly renderedPageCache = new Map<string, StaticPage>();

  constructor(
    rootDir: string = process.cwd(),
    options?: { referenceDate?: Date; contentDir?: string; publicDir?: string; useCache?: boolean }
  ) {
    this.contentDir = options?.contentDir ?? resolve(rootDir, "content");
    this.publicDir = options?.publicDir ?? resolve(rootDir, "public");
    this.referenceDate = options?.referenceDate ?? new Date();
    const isDevServer = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
    this.useCache = options?.useCache ?? !isDevServer;
  }

  private async ensureIndex(): Promise<ContentIndex> {
    if (!this.useCache) {
      return this.buildIndex();
    }
    if (!this.indexPromise) {
      this.indexPromise = this.buildIndex();
    }
    return this.indexPromise;
  }

  private async buildIndex(): Promise<ContentIndex> {
    const authorsByRef = new Map<string, Author>();
    const authorsBySlug = new Map<string, Author>();
    for (const filePath of collectJsonFiles(resolve(this.contentDir, "authors"))) {
      const raw = JSON.parse(readFileSync(filePath, "utf-8"));
      const author = authorSchema.parse(raw);
      const ref = relative(this.contentDir, filePath).replace(/\\/g, "/");
      authorsByRef.set(ref, author);
      authorsBySlug.set(author.slug, author);
    }

    const categoriesByRef = new Map<string, Category>();
    const categoriesBySlug = new Map<string, Category>();
    for (const filePath of collectJsonFiles(resolve(this.contentDir, "categories"))) {
      const raw = JSON.parse(readFileSync(filePath, "utf-8"));
      const category = categorySchema.parse(raw);
      const ref = relative(this.contentDir, filePath).replace(/\\/g, "/");
      categoriesByRef.set(ref, category);
      categoriesBySlug.set(category.slug, category);
    }

    const tagsByRef = new Map<string, Tag>();
    const tagsBySlug = new Map<string, Tag>();
    for (const filePath of collectJsonFiles(resolve(this.contentDir, "tags"))) {
      const raw = JSON.parse(readFileSync(filePath, "utf-8"));
      const tag = tagSchema.parse(raw);
      const ref = relative(this.contentDir, filePath).replace(/\\/g, "/");
      tagsByRef.set(ref, tag);
      tagsBySlug.set(tag.slug, tag);
    }

    const postsBySlug = new Map<string, IndexedPostEntry>();
    const postSummaries: PostSummary[] = [];

    for (const postJsonPath of collectPostJsonFiles(resolve(this.contentDir, "posts"))) {
      const raw = JSON.parse(readFileSync(postJsonPath, "utf-8"));
      const parsed = postJsonSchema.parse(raw);
      const postDir = dirname(postJsonPath);

      // Verify entity references safely
      resolveSafePath(this.contentDir, parsed.author);
      const author = authorsByRef.get(parsed.author);
      if (!author) {
        throw new Error(`Autor no encontrado (${parsed.author}) referenciado en ${postJsonPath}`);
      }

      resolveSafePath(this.contentDir, parsed.category);
      const category = categoriesByRef.get(parsed.category);
      if (!category) {
        throw new Error(`Categoría no encontrada (${parsed.category}) referenciada en ${postJsonPath}`);
      }

      const tags: Tag[] = [];
      for (const tagRef of parsed.tags) {
        resolveSafePath(this.contentDir, tagRef);
        const tag = tagsByRef.get(tagRef);
        if (!tag) {
          throw new Error(`Etiqueta no encontrada (${tagRef}) referenciada en ${postJsonPath}`);
        }
        tags.push(tag);
      }

      const markdownPath = resolveSafePath(postDir, parsed.content);
      const rawMarkdown = readFileSync(markdownPath, "utf-8");
      const readingMetrics = calculateReadingMetrics(rawMarkdown);

      const postIsPublic = isPostPublic(
        { status: parsed.status, publishedAt: parsed.publishedAt },
        this.referenceDate
      );

      let cover: PostCover | null = null;
      if (parsed.cover) {
        if (parsed.cover.src.startsWith("http://") || parsed.cover.src.startsWith("https://") || parsed.cover.src.startsWith("/")) {
          cover = parsed.cover;
        } else if (postIsPublic) {
          const optimized = await optimizePostImage(
            postDir,
            parsed.slug,
            parsed.cover.src,
            this.publicDir
          );
          cover = {
            ...parsed.cover,
            src: optimized.publicUrl,
            cardSrc: optimized.cardUrl,
            width: optimized.width,
            height: optimized.height,
          };
        } else {
          // Validate existence for drafts without emitting public assets
          resolveSafePath(postDir, parsed.cover.src);
          cover = parsed.cover;
        }
      }

      const summary: PostSummary = {
        id: parsed.id,
        slug: parsed.slug,
        title: parsed.title,
        description: parsed.description,
        author,
        category,
        tags,
        cover,
        type: parsed.type,
        status: parsed.status,
        featured: parsed.featured,
        publishedAt: parsed.publishedAt,
        updatedAt: parsed.updatedAt,
        sources: parsed.sources,
        seo: parsed.seo,
        readingMetrics,
      };

      postsBySlug.set(summary.slug, {
        summary,
        postDir,
        markdownPath,
        rawMarkdown,
      });
      postSummaries.push(summary);
    }

    return {
      authorsByRef,
      authorsBySlug,
      categoriesByRef,
      categoriesBySlug,
      tagsByRef,
      tagsBySlug,
      postsBySlug,
      postSummaries,
    };
  }

  async getAllPostSummaries(): Promise<readonly PostSummary[]> {
    const index = await this.ensureIndex();
    return index.postSummaries;
  }

  async getPostBySlug(slug: string, options?: PostRenderOptions): Promise<Post | null> {
    const cacheKey = options?.feedBaseUrl ? JSON.stringify([slug, options.feedBaseUrl]) : slug;
    if (this.useCache) {
      const cached = this.renderedPostCache.get(cacheKey);
      if (cached) return cached;
    }

    const index = await this.ensureIndex();
    const entry = index.postsBySlug.get(slug);
    if (!entry) return null;

    const postIsPublic = isPostPublic(entry.summary, this.referenceDate);

    const processed = await processMarkdown(entry.rawMarkdown, {
      feedBaseUrl: options?.feedBaseUrl,
      resolveImage: postIsPublic
        ? (relativeSrc) => optimizePostImage(entry.postDir, entry.summary.slug, relativeSrc, this.publicDir)
        : undefined,
    });

    const post: Post = {
      ...entry.summary,
      html: processed.html,
      headings: processed.headings,
    };

    if (this.useCache) {
      this.renderedPostCache.set(cacheKey, post);
    }
    return post;
  }

  async getAllAuthors(): Promise<readonly Author[]> {
    const index = await this.ensureIndex();
    return Array.from(index.authorsBySlug.values());
  }

  async getAuthorBySlug(slug: string): Promise<Author | null> {
    const index = await this.ensureIndex();
    return index.authorsBySlug.get(slug) ?? null;
  }

  async getAllCategories(): Promise<readonly Category[]> {
    const index = await this.ensureIndex();
    return Array.from(index.categoriesBySlug.values());
  }

  async getCategoryBySlug(slug: string): Promise<Category | null> {
    const index = await this.ensureIndex();
    return index.categoriesBySlug.get(slug) ?? null;
  }

  async getAllTags(): Promise<readonly Tag[]> {
    const index = await this.ensureIndex();
    return Array.from(index.tagsBySlug.values());
  }

  async getTagBySlug(slug: string): Promise<Tag | null> {
    const index = await this.ensureIndex();
    return index.tagsBySlug.get(slug) ?? null;
  }

  async getStaticPage(slug: string): Promise<StaticPage | null> {
    if (this.useCache) {
      const cached = this.renderedPageCache.get(slug);
      if (cached) return cached;
    }

    const pagesDir = resolve(this.contentDir, "pages");
    let jsonPath: string;
    try {
      jsonPath = resolveSafePath(pagesDir, `${slug}.json`);
    } catch {
      return null;
    }

    const meta = JSON.parse(readFileSync(jsonPath, "utf-8")) as {
      title: string;
      description: string;
      content: string;
      updatedAt?: string | null;
    };

    const mdPath = resolveSafePath(pagesDir, meta.content);
    const rawMd = readFileSync(mdPath, "utf-8");
    const processed = await processMarkdown(rawMd);

    const page: StaticPage = {
      slug,
      title: meta.title,
      description: meta.description,
      updatedAt: meta.updatedAt ?? null,
      html: processed.html,
      headings: processed.headings,
    };

    if (this.useCache) {
      this.renderedPageCache.set(slug, page);
    }
    return page;
  }
}
