import type {
  Author,
  AuthorWithCount,
  Category,
  CategoryWithCount,
  Post,
  PostSummary,
  SiteConfig,
  StaticPage,
  Tag,
  TagWithCount,
  ThemeConfig,
} from "@domain/entities";
import { findRelatedPosts, isPostPublic, sortPostsByDateDesc } from "@domain/publication-rules";
import type { ConfigRepository, ContentRepository, PostRenderOptions } from "./ports";

export interface PaginatedResult<T> {
  readonly items: readonly T[];
  readonly currentPage: number;
  readonly totalPages: number;
  readonly totalItems: number;
  readonly pageSize: number;
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
}

export class EditorialService {
  private readonly referenceDate: Date;

  constructor(
    private readonly contentRepo: ContentRepository,
    private readonly configRepo: ConfigRepository,
    referenceDate?: Date
  ) {
    this.referenceDate = referenceDate ?? new Date();
  }

  getSiteConfig(): SiteConfig {
    return this.configRepo.getSiteConfig();
  }

  getThemeConfig(): ThemeConfig {
    return this.configRepo.getThemeConfig();
  }

  async getPublicPosts(): Promise<readonly PostSummary[]> {
    const all = await this.contentRepo.getAllPostSummaries();
    const visible = all.filter((post) => isPostPublic(post, this.referenceDate));
    return sortPostsByDateDesc(visible);
  }

  async getFeaturedPosts(): Promise<readonly PostSummary[]> {
    const publicPosts = await this.getPublicPosts();
    return publicPosts.filter((post) => post.featured);
  }

  async getRecentPosts(limit?: number, excludeIds?: ReadonlySet<string>): Promise<readonly PostSummary[]> {
    const siteConfig = this.configRepo.getSiteConfig();
    const effectiveLimit = limit ?? siteConfig.posts.homeRecentLimit;
    const publicPosts = await this.getPublicPosts();
    const filtered = excludeIds
      ? publicPosts.filter((post) => !excludeIds.has(post.id))
      : publicPosts;
    return filtered.slice(0, effectiveLimit);
  }

  async getPublicPostBySlug(slug: string, options?: PostRenderOptions): Promise<Post | null> {
    const post = await this.contentRepo.getPostBySlug(slug, options);
    if (!post || !isPostPublic(post, this.referenceDate)) {
      return null;
    }
    return post;
  }

  async getPostsByCategory(categorySlug: string): Promise<readonly PostSummary[]> {
    const publicPosts = await this.getPublicPosts();
    return publicPosts.filter((post) => post.category.slug === categorySlug);
  }

  async getPostsByTag(tagSlug: string): Promise<readonly PostSummary[]> {
    const publicPosts = await this.getPublicPosts();
    return publicPosts.filter((post) => post.tags.some((tag) => tag.slug === tagSlug));
  }

  async getPostsByAuthor(authorSlug: string): Promise<readonly PostSummary[]> {
    const publicPosts = await this.getPublicPosts();
    return publicPosts.filter((post) => post.author.slug === authorSlug);
  }

  async getRelatedPosts(post: PostSummary, limit?: number): Promise<readonly PostSummary[]> {
    const siteConfig = this.configRepo.getSiteConfig();
    const effectiveLimit = limit ?? siteConfig.posts.relatedLimit;
    const publicPosts = await this.getPublicPosts();
    return findRelatedPosts(post, publicPosts, effectiveLimit, this.referenceDate);
  }

  async getCategoriesWithCounts(includeEmpty = false): Promise<readonly CategoryWithCount[]> {
    const [categories, publicPosts] = await Promise.all([
      this.contentRepo.getAllCategories(),
      this.getPublicPosts(),
    ]);

    const counts = new Map<string, number>();
    for (const post of publicPosts) {
      counts.set(post.category.id, (counts.get(post.category.id) ?? 0) + 1);
    }

    return [...categories]
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "es"))
      .map((category) => ({
        category,
        postCount: counts.get(category.id) ?? 0,
      }))
      .filter((entry) => includeEmpty || entry.postCount > 0);
  }

  async getCategoryBySlug(slug: string): Promise<Category | null> {
    return this.contentRepo.getCategoryBySlug(slug);
  }

  async getTagsWithCounts(includeEmpty = false): Promise<readonly TagWithCount[]> {
    const [tags, publicPosts] = await Promise.all([
      this.contentRepo.getAllTags(),
      this.getPublicPosts(),
    ]);

    const counts = new Map<string, number>();
    for (const post of publicPosts) {
      for (const tag of post.tags) {
        counts.set(tag.id, (counts.get(tag.id) ?? 0) + 1);
      }
    }

    return [...tags]
      .map((tag) => ({
        tag,
        postCount: counts.get(tag.id) ?? 0,
      }))
      .filter((entry) => includeEmpty || entry.postCount > 0)
      .sort((a, b) => b.postCount - a.postCount || a.tag.name.localeCompare(b.tag.name, "es"));
  }

  async getTagBySlug(slug: string): Promise<Tag | null> {
    return this.contentRepo.getTagBySlug(slug);
  }

  async getAuthorsWithCounts(): Promise<readonly AuthorWithCount[]> {
    const [authors, publicPosts] = await Promise.all([
      this.contentRepo.getAllAuthors(),
      this.getPublicPosts(),
    ]);

    const counts = new Map<string, number>();
    for (const post of publicPosts) {
      counts.set(post.author.id, (counts.get(post.author.id) ?? 0) + 1);
    }

    return authors.map((author) => ({
      author,
      postCount: counts.get(author.id) ?? 0,
    }));
  }

  async getAuthorBySlug(slug: string): Promise<Author | null> {
    return this.contentRepo.getAuthorBySlug(slug);
  }

  async getStaticPage(slug: string): Promise<StaticPage | null> {
    return this.contentRepo.getStaticPage(slug);
  }

  paginate<T>(items: readonly T[], currentPage: number, pageSize?: number): PaginatedResult<T> {
    const effectivePageSize = Math.max(1, pageSize ?? this.configRepo.getSiteConfig().posts.pageSize);
    const totalItems = items.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));
    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const start = (safePage - 1) * effectivePageSize;
    const end = start + effectivePageSize;

    return {
      items: items.slice(start, end),
      currentPage: safePage,
      totalPages,
      totalItems,
      pageSize: effectivePageSize,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    };
  }
}
