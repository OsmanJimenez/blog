import type { PostSummary, ReadingMetrics } from "./entities";

/**
 * Determines whether a post should be publicly visible at a given reference instant.
 * - draft / archived: never public.
 * - published: public if it has a valid publishedAt timestamp <= referenceDate.
 * - scheduled: public once publishedAt <= referenceDate.
 */
export function isPostPublic(
  post: Pick<PostSummary, "status" | "publishedAt">,
  referenceDate: Date = new Date()
): boolean {
  if (post.status === "draft" || post.status === "archived") {
    return false;
  }

  if (!post.publishedAt) {
    return false;
  }

  const publishedTime = Date.parse(post.publishedAt);
  if (Number.isNaN(publishedTime)) {
    return false;
  }

  return publishedTime <= referenceDate.getTime();
}

export function sortPostsByDateDesc<T extends Pick<PostSummary, "publishedAt" | "title">>(
  posts: readonly T[]
): T[] {
  return [...posts].sort((a, b) => {
    const timeA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const timeB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    if (timeB !== timeA) {
      return timeB - timeA;
    }
    return a.title.localeCompare(b.title, "es");
  });
}

export function calculateReadingMetrics(markdownOrText: string, wordsPerMinute = 220): ReadingMetrics {
  const cleaned = markdownOrText
    .replace(/```[\s\S]*?```/g, " codeblock ")
    .replace(/`[^`]*`/g, " code ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~|:-]+/g, " ")
    .trim();

  const wordCount = cleaned.length === 0 ? 0 : cleaned.split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(wordCount / wordsPerMinute));

  return { minutes, wordCount };
}

export function findRelatedPosts(
  target: PostSummary,
  candidates: readonly PostSummary[],
  limit: number,
  referenceDate: Date = new Date()
): PostSummary[] {
  if (limit <= 0) return [];

  const targetTagIds = new Set(target.tags.map((t) => t.id));

  const scored = candidates
    .filter((candidate) => candidate.id !== target.id && isPostPublic(candidate, referenceDate))
    .map((candidate) => {
      let score = 0;
      if (candidate.category.id === target.category.id) {
        score += 2;
      }
      for (const tag of candidate.tags) {
        if (targetTagIds.has(tag.id)) {
          score += 3;
        }
      }
      return { candidate, score };
    })
    .filter((entry) => entry.score > 0);

  scored.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    const timeA = a.candidate.publishedAt ? Date.parse(a.candidate.publishedAt) : 0;
    const timeB = b.candidate.publishedAt ? Date.parse(b.candidate.publishedAt) : 0;
    return timeB - timeA;
  });

  return scored.slice(0, limit).map((entry) => entry.candidate);
}

export function formatPostDate(isoDate: string, locale: string, timezone: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: timezone,
  }).format(date);
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: readonly T[], seedKey: string): T[] {
  const result = [...items];
  const rand = createMulberry32(hashSeed(seedKey));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * Selects deterministic daily-rotated groups of featured posts (lead + secondaries)
 * without duplicates. Prioritizes posts with cover art or `featured: true` while
 * rotating across the catalog so the Home hero stays fresh over time.
 */
export function selectFeaturedRotations<T extends Pick<PostSummary, "id" | "featured" | "cover">>(
  posts: readonly T[],
  referenceDate: Date = new Date(),
  options?: { slides?: number; perSlide?: number }
): T[][] {
  if (posts.length === 0) return [];

  const slides = Math.max(1, options?.slides ?? 5);
  const perSlide = Math.max(1, options?.perSlide ?? 3);
  const dayKey = referenceDate.toISOString().slice(0, 10);

  const withVisualOrFeatured = posts.filter((p) => p.featured || p.cover !== null);
  const pool = withVisualOrFeatured.length >= perSlide ? withVisualOrFeatured : posts;
  const shuffled = seededShuffle(pool, `featured-rotation:${dayKey}`);

  const groups: T[][] = [];
  for (let i = 0; i < shuffled.length && groups.length < slides; i += perSlide) {
    const slice = shuffled.slice(i, i + perSlide);
    if (slice.length > 0) {
      groups.push(slice);
    }
  }
  return groups;
}
