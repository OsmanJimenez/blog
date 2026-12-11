import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import sharp from "sharp";
import { resolveSafePath } from "./path-security";

const ALLOWED_IMAGE_EXTENSIONS = new Set([".webp", ".png", ".jpg", ".jpeg", ".avif"]);

export interface OptimizedAsset {
  readonly publicUrl: string;
  readonly cardUrl: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Optimizes a single referenced local image from a post directory into `public/media/posts/<slug>/`.
 * Only called for public posts, preventing draft assets or unreferenced files from ever leaking.
 */
export async function optimizePostImage(
  postDir: string,
  postSlug: string,
  relativeSrc: string,
  publicRootDir: string = resolve(process.cwd(), "public")
): Promise<OptimizedAsset> {
  const safeSourcePath = resolveSafePath(postDir, relativeSrc);
  const ext = extname(safeSourcePath).toLowerCase();

  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    throw new Error(
      `Formato de imagen no permitido (${ext}) en '${relativeSrc}'. Usa WebP, PNG, JPG o AVIF.`
    );
  }

  const baseName = basename(safeSourcePath, ext).replace(/[^a-zA-Z0-9_-]/g, "-");
  const targetDir = resolve(publicRootDir, "media", "posts", postSlug);
  mkdirSync(targetDir, { recursive: true });

  const targetFileName = `${baseName}.webp`;
  const targetPath = resolve(targetDir, targetFileName);
  const publicUrl = `/media/posts/${encodeURIComponent(postSlug)}/${encodeURIComponent(targetFileName)}`;

  const cardFileName = `${baseName}-card.webp`;
  const cardPath = resolve(targetDir, cardFileName);
  const cardUrl = `/media/posts/${encodeURIComponent(postSlug)}/${encodeURIComponent(cardFileName)}`;

  const srcStat = statSync(safeSourcePath);

  // Reuse cached optimized assets if source has not changed
  if (existsSync(targetPath) && existsSync(cardPath)) {
    const dstStat = statSync(targetPath);
    const cardStat = statSync(cardPath);
    if (dstStat.mtimeMs >= srcStat.mtimeMs && cardStat.mtimeMs >= srcStat.mtimeMs) {
      const meta = await sharp(targetPath).metadata();
      return {
        publicUrl,
        cardUrl,
        width: meta.width ?? 1200,
        height: meta.height ?? 630,
      };
    }
  }

  const [info] = await Promise.all([
    sharp(safeSourcePath)
      .rotate()
      .resize({
        width: 1600,
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toFile(targetPath),
    sharp(safeSourcePath)
      .rotate()
      .resize({
        width: 640,
        withoutEnlargement: true,
      })
      .webp({ quality: 74 })
      .toFile(cardPath),
  ]);

  return {
    publicUrl,
    cardUrl,
    width: info.width,
    height: info.height,
  };
}
