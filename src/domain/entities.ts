export const PUBLICATION_STATUSES = ["draft", "scheduled", "published", "archived"] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const POST_TYPES = [
  "article",
  "tutorial",
  "guide",
  "troubleshooting",
  "comparison",
  "research",
  "news",
  "opinion",
  "review",
  "case-study",
] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_TYPE_LABELS: Record<PostType, string> = {
  article: "Artículo",
  tutorial: "Tutorial",
  guide: "Guía",
  troubleshooting: "Solución técnica",
  comparison: "Comparativa",
  research: "Investigación",
  news: "Noticia",
  opinion: "Opinión",
  review: "Reseña",
  "case-study": "Caso de estudio",
};

export interface AuthorSocial {
  github?: string;
  x?: string;
  linkedin?: string;
  mastodon?: string;
}

export interface Author {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly role: string;
  readonly bio: string;
  readonly avatar: string | null;
  readonly website: string | null;
  readonly social: AuthorSocial;
}

export interface Category {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly color: string;
  readonly order: number;
}

export interface Tag {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
}

export interface PostSource {
  readonly title: string;
  readonly url: string;
}

export interface PostCover {
  readonly src: string;
  readonly cardSrc?: string;
  readonly alt: string;
  readonly caption?: string;
  readonly credit?: string;
  readonly width?: number;
  readonly height?: number;
}

export interface PostSeoOverride {
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string;
  readonly noindex?: boolean;
}

export interface TocHeading {
  readonly depth: number;
  readonly slug: string;
  readonly text: string;
}

export interface ReadingMetrics {
  readonly minutes: number;
  readonly wordCount: number;
}

export interface PostSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly author: Author;
  readonly category: Category;
  readonly tags: readonly Tag[];
  readonly cover: PostCover | null;
  readonly type: PostType;
  readonly status: PublicationStatus;
  readonly featured: boolean;
  readonly publishedAt: string | null;
  readonly updatedAt: string | null;
  readonly sources: readonly PostSource[];
  readonly seo?: PostSeoOverride;
  readonly readingMetrics: ReadingMetrics;
}

export interface Post extends PostSummary {
  readonly html: string;
  readonly headings: readonly TocHeading[];
}

export interface StaticPage {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly updatedAt: string | null;
  readonly html: string;
  readonly headings: readonly TocHeading[];
}

export interface NavItem {
  readonly label: string;
  readonly href: string;
}

export interface AdSlotConfig {
  readonly enabled: boolean;
  readonly slotId: string | null;
}

export interface SiteConfig {
  readonly name: string;
  readonly shortName: string;
  readonly tagline: string;
  readonly description: string;
  readonly url: string;
  readonly language: string;
  readonly locale: string;
  readonly timezone: string;
  readonly identity: {
    readonly logo: string;
    readonly favicon: string;
    readonly socialImage: string;
  };
  readonly navigation: readonly NavItem[];
  readonly footer: {
    readonly secondaryLinks: readonly NavItem[];
    readonly externalLinks: readonly NavItem[];
  };
  readonly posts: {
    readonly pageSize: number;
    readonly homeRecentLimit: number;
    readonly relatedLimit: number;
  };
  readonly features: {
    readonly search: boolean;
    readonly darkMode: boolean;
    readonly readingTime: boolean;
    readonly tableOfContents: boolean;
    readonly relatedPosts: boolean;
    readonly rss: boolean;
  };
  readonly integrations: {
    readonly analytics: {
      readonly enabled: boolean;
      readonly cloudflareWebAnalyticsToken: string | null;
      readonly googleSearchConsoleVerification: string | null;
      readonly bingWebmasterVerification: string | null;
    };
    readonly crawlers: {
      readonly allowAiTraining: boolean;
      readonly indexNowKey: string | null;
    };
    readonly advertising: {
      readonly enabled: boolean;
      readonly provider: string;
      readonly clientId: string | null;
      readonly adsTxt: string | null;
      readonly slots: {
        readonly inFeed: AdSlotConfig;
        readonly articleInline: AdSlotConfig;
        readonly articleEnd: AdSlotConfig;
        readonly sidebar: AdSlotConfig;
      };
    };
  };
}

export interface ThemePalette {
  readonly primary: string;
  readonly primaryForeground: string;
  readonly accent: string;
  readonly background: string;
  readonly foreground: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly muted: string;
  readonly border: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
}

export interface ThemeConfig {
  readonly defaultMode: "light" | "dark" | "system";
  readonly typography: {
    readonly heading: string;
    readonly body: string;
    readonly article: string;
    readonly code: string;
  };
  readonly radius: string;
  readonly density: "compact" | "comfortable" | "spacious";
  readonly layout: {
    readonly maxWidth: string;
    readonly articleWidth: string;
  };
  readonly light: ThemePalette;
  readonly dark: ThemePalette;
}

export interface RedirectEntry {
  readonly from: string;
  readonly to: string;
  readonly status: 301 | 302 | 307 | 308;
}

export interface CategoryWithCount {
  readonly category: Category;
  readonly postCount: number;
}

export interface TagWithCount {
  readonly tag: Tag;
  readonly postCount: number;
}

export interface AuthorWithCount {
  readonly author: Author;
  readonly postCount: number;
}
