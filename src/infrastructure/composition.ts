import { EditorialService } from "@application/editorial-service";
import { FileConfigRepository } from "@infrastructure/configuration/file-config-repository";
import { FileContentRepository } from "@infrastructure/content/file-content-repository";

/**
 * Explicit Composition Root.
 * Uses a consistent build timestamp across the entire static build so scheduled
 * posts evaluate deterministically in pages, RSS, and sitemap.
 */
const BUILD_REFERENCE_DATE = process.env.BUILD_REFERENCE_DATE
  ? new Date(process.env.BUILD_REFERENCE_DATE)
  : new Date();

export function createEditorialService(
  rootDir: string = process.cwd(),
  referenceDate: Date = BUILD_REFERENCE_DATE
): EditorialService {
  const configRepo = new FileConfigRepository(rootDir);
  const contentRepo = new FileContentRepository(rootDir, { referenceDate });
  return new EditorialService(contentRepo, configRepo, referenceDate);
}

// Build-scoped shared instance for Astro pages during a single static build
export const editorialService = createEditorialService();
export const configRepository = new FileConfigRepository();
