export interface PagefindSearchResultItem {
  readonly url: string;
  readonly title: string;
  readonly excerpt: string;
  readonly category?: string;
  readonly author?: string;
  readonly date?: string;
}

export interface PagefindSearchResponse {
  readonly total: number;
  readonly results: readonly PagefindSearchResultItem[];
  readonly unavailable?: boolean;
}

interface RawPagefindResult {
  data: () => Promise<{
    url: string;
    excerpt: string;
    meta?: Record<string, string>;
    filters?: Record<string, string[]>;
  }>;
}

interface PagefindModule {
  init?: () => Promise<void>;
  search: (
    query: string | null,
    options?: {
      filters?: Record<string, string | string[]>;
      sort?: Record<string, "asc" | "desc">;
    }
  ) => Promise<{ results: RawPagefindResult[] }>;
  filters?: () => Promise<Record<string, Record<string, number>>>;
}

let pagefindPromise: Promise<PagefindModule | null> | null = null;

export async function loadPagefind(): Promise<PagefindModule | null> {
  if (!pagefindPromise) {
    pagefindPromise = (async () => {
      try {
        const modulePath = "/pagefind/pagefind.js";
        const mod = (await import(/* @vite-ignore */ modulePath)) as PagefindModule;
        if (typeof mod.init === "function") {
          await mod.init();
        }
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return pagefindPromise;
}

export async function searchWithPagefind(
  query: string,
  options?: {
    category?: string;
    tag?: string;
    author?: string;
    sortByDate?: "desc" | "asc" | null;
    limit?: number;
  }
): Promise<PagefindSearchResponse> {
  const pagefind = await loadPagefind();
  if (!pagefind) {
    return { total: 0, results: [], unavailable: true };
  }

  const filters: Record<string, string> = {};
  if (options?.category) filters.category = options.category;
  if (options?.tag) filters.tag = options.tag;
  if (options?.author) filters.author = options.author;

  const trimmed = query.trim();
  const searchQuery = trimmed.length > 0 ? trimmed : null;
  const sort = options?.sortByDate ? { date: options.sortByDate } : undefined;

  const response = await pagefind.search(searchQuery, {
    filters: Object.keys(filters).length > 0 ? filters : undefined,
    sort,
  });

  const limit = options?.limit ?? 20;
  const sliced = response.results.slice(0, limit);
  const hydrated = await Promise.all(sliced.map((item) => item.data()));

  const results: PagefindSearchResultItem[] = hydrated.map((item) => ({
    url: item.url,
    title: item.meta?.title ?? item.url,
    excerpt: item.excerpt,
    category: item.filters?.category?.[0] ?? item.meta?.category,
    author: item.filters?.author?.[0] ?? item.meta?.author,
    date: item.meta?.date,
  }));

  return {
    total: response.results.length,
    results,
  };
}
