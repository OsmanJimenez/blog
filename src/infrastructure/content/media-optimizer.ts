import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import sharp from "sharp";
import { resolveSafePath } from "./path-security";

const ALLOWED_IMAGE_EXTENSIONS = new Set([".webp", ".png", ".jpg", ".jpeg", ".avif"]);

export interface OptimizedAsset {
  readonly publicUrl: string;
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

  // Reuse cached optimized asset if source has not changed
  if (existsSync(targetPath)) {
    const srcStat = statSync(safeSourcePath);
    const dstStat = statSync(targetPath);
    if (dstStat.mtimeMs >= srcStat.mtimeMs) {
      const meta = await sharp(targetPath).metadata();
      return {
        publicUrl,
        width: meta.width ?? 1200,
        height: meta.height ?? 630,
      };
    }
  }

  const pipeline = sharp(safeSourcePath).rotate().resize({
    width: 1600,
    withoutEnlargement: true,
  });

  const info = await pipeline.webp({ quality: 82 }).toFile(targetPath);

  return {
    publicUrl,
    width: info.width,
    height: info.height,
  };
}
