import type {
  Author,
  Category,
  Post,
  PostSummary,
  RedirectEntry,
  SiteConfig,
  StaticPage,
  Tag,
  ThemeConfig,
} from "@domain/entities";

export interface ContentRepository {
  getAllPostSummaries(): Promise<readonly PostSummary[]>;
  getPostBySlug(slug: string): Promise<Post | null>;
  getAllAuthors(): Promise<readonly Author[]>;
  getAuthorBySlug(slug: string): Promise<Author | null>;
  getAllCategories(): Promise<readonly Category[]>;
  getCategoryBySlug(slug: string): Promise<Category | null>;
  getAllTags(): Promise<readonly Tag[]>;
  getTagBySlug(slug: string): Promise<Tag | null>;
  getStaticPage(slug: string): Promise<StaticPage | null>;
}

export interface ConfigRepository {
  getSiteConfig(): SiteConfig;
  getThemeConfig(): ThemeConfig;
  getRedirects(): readonly RedirectEntry[];
}
