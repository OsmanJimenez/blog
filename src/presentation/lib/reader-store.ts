export interface SavedArticle {
  readonly slug: string;
  readonly title: string;
  readonly category: string;
  readonly readingMinutes: number;
  readonly savedAt: number;
}

export interface ReadingProgressItem {
  readonly slug: string;
  readonly title: string;
  readonly category: string;
  readonly progress: number;
  readonly scrollY: number;
  readonly updatedAt: number;
}

const BOOKMARKS_KEY = "blog:bookmarks:v1";
const PROGRESS_KEY = "blog:reading-progress:v1";

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export function getSavedArticles(): SavedArticle[] {
  const list = safeReadJson<SavedArticle[]>(BOOKMARKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function isArticleSaved(slug: string): boolean {
  return getSavedArticles().some((item) => item.slug === slug);
}

export function toggleSavedArticle(article: Omit<SavedArticle, "savedAt">): boolean {
  const current = getSavedArticles();
  const exists = current.some((item) => item.slug === article.slug);
  const next = exists
    ? current.filter((item) => item.slug !== article.slug)
    : [{ ...article, savedAt: Date.now() }, ...current].slice(0, 50);

  safeWriteJson(BOOKMARKS_KEY, next);
  window.dispatchEvent(new CustomEvent("blog:bookmarks-changed", { detail: { items: next } }));
  return !exists;
}

export function removeSavedArticle(slug: string): void {
  const next = getSavedArticles().filter((item) => item.slug !== slug);
  safeWriteJson(BOOKMARKS_KEY, next);
  window.dispatchEvent(new CustomEvent("blog:bookmarks-changed", { detail: { items: next } }));
}

export function getReadingProgressList(): ReadingProgressItem[] {
  const map = safeReadJson<Record<string, ReadingProgressItem>>(PROGRESS_KEY, {});
  return Object.values(map)
    .filter((item) => item && typeof item.progress === "number" && item.progress >= 5 && item.progress < 95)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 5);
}

export function getArticleProgress(slug: string): ReadingProgressItem | null {
  const map = safeReadJson<Record<string, ReadingProgressItem>>(PROGRESS_KEY, {});
  return map[slug] ?? null;
}

export function saveReadingProgress(item: Omit<ReadingProgressItem, "updatedAt">): void {
  const map = safeReadJson<Record<string, ReadingProgressItem>>(PROGRESS_KEY, {});
  if (item.progress >= 95) {
    delete map[item.slug];
  } else if (item.progress >= 5) {
    map[item.slug] = { ...item, updatedAt: Date.now() };
  }
  safeWriteJson(PROGRESS_KEY, map);
  window.dispatchEvent(new CustomEvent("blog:progress-changed"));
}

export function dismissReadingProgress(slug: string): void {
  const map = safeReadJson<Record<string, ReadingProgressItem>>(PROGRESS_KEY, {});
  delete map[slug];
  safeWriteJson(PROGRESS_KEY, map);
  window.dispatchEvent(new CustomEvent("blog:progress-changed"));
}
