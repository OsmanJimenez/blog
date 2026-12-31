import type { PostSummary } from "./entities";

export interface ReadingPathDefinition {
  readonly slug: string;
  readonly topic: string;
  readonly title: string;
  readonly description: string;
  readonly goal: string;
  readonly steps: readonly { label: string; postSlug: string }[];
}

export interface ReadingPath extends Omit<ReadingPathDefinition, "steps"> {
  readonly steps: readonly { label: string; post: PostSummary }[];
  readonly readingMinutes: number;
}

/**
 * Each path is an ordered editorial selection, not a second article catalog.
 * Only complete paths whose entries remain publicly readable can be exposed.
 */
export function resolveReadingPaths(
  definitions: readonly ReadingPathDefinition[],
  publicPosts: readonly PostSummary[]
): ReadingPath[] {
  const bySlug = new Map(
    publicPosts.filter((post) => !post.seo?.noindex).map((post) => [post.slug, post])
  );
  const seen = new Set<string>();

  return definitions.flatMap((definition) => {
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(definition.slug) ||
      seen.has(definition.slug) ||
      definition.steps.length < 3 ||
      new Set(definition.steps.map((step) => step.postSlug)).size !== definition.steps.length
    ) {
      throw new Error(`Ruta editorial inválida: ${definition.slug}`);
    }
    seen.add(definition.slug);

    const steps = definition.steps.flatMap((step) => {
      const post = bySlug.get(step.postSlug);
      return post ? [{ label: step.label, post }] : [];
    });
    if (steps.length !== definition.steps.length) return [];

    return [{
      ...definition,
      steps,
      readingMinutes: steps.reduce((minutes, step) => minutes + step.post.readingMetrics.minutes, 0),
    }];
  });
}

export function findReadingPathMemberships(paths: readonly ReadingPath[], postSlug: string) {
  return paths.flatMap((path) => {
    const stepIndex = path.steps.findIndex((step) => step.post.slug === postSlug);
    return stepIndex === -1 ? [] : [{ path, stepIndex, next: path.steps[stepIndex + 1] }];
  });
}
