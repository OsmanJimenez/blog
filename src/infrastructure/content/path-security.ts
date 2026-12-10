import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, normalize, relative, resolve, sep } from "node:path";

export class PathSecurityError extends Error {
  constructor(
    message: string,
    public readonly inputPath: string,
    public readonly baseDir: string
  ) {
    super(message);
    this.name = "PathSecurityError";
  }
}

/**
 * Resolves a relative path safely within an authorized base directory.
 * Prevents path traversal, absolute paths, null bytes, and symlink escapes across Windows & Linux.
 */
export function resolveSafePath(baseDir: string, relativeRef: string): string {
  if (!relativeRef || relativeRef.includes("\0")) {
    throw new PathSecurityError("La ruta contiene caracteres nulos o está vacía.", relativeRef, baseDir);
  }

  const posixNormalized = relativeRef.replace(/\\/g, "/");
  if (isAbsolute(posixNormalized) || /^[a-zA-Z]:/.test(posixNormalized)) {
    throw new PathSecurityError(
      "No se permiten rutas absolutas ni unidades del sistema operativo.",
      relativeRef,
      baseDir
    );
  }

  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(resolvedBase, normalize(posixNormalized));

  const rel = relative(resolvedBase, resolvedTarget);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new PathSecurityError(
      "La ruta intenta escapar del directorio autorizado (path traversal).",
      relativeRef,
      baseDir
    );
  }

  if (!existsSync(resolvedTarget)) {
    throw new PathSecurityError(
      `El recurso referenciado no existe: ${relativeRef}`,
      relativeRef,
      baseDir
    );
  }

  // Verify realpath to prevent symlink escapes outside baseDir
  const realBase = realpathSync(resolvedBase);
  const realTarget = realpathSync(resolvedTarget);
  const realRel = relative(realBase, realTarget);

  if (realRel.startsWith("..") || isAbsolute(realRel) || (realBase !== realTarget && !realTarget.startsWith(`${realBase}${sep}`))) {
    throw new PathSecurityError(
      "El enlace simbólico apunta fuera del directorio autorizado.",
      relativeRef,
      baseDir
    );
  }

  return realTarget;
}

export function isSafeHref(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}
