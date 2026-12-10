import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { ZodError } from "zod";
import {
  authorSchema,
  categorySchema,
  postJsonSchema,
  redirectsConfigSchema,
  siteConfigSchema,
  tagSchema,
  themeConfigSchema,
} from "../src/infrastructure/schemas/contracts";
import { PathSecurityError, resolveSafePath } from "../src/infrastructure/content/path-security";

export interface ValidationIssue {
  readonly severity: "error" | "warning";
  readonly file: string;
  readonly entity: string;
  readonly property: string;
  readonly reason: string;
  readonly action?: string;
}

const DANGEROUS_MARKDOWN_PATTERNS: Array<{ pattern: RegExp; reason: string; action: string }> = [
  {
    pattern: /<script\b[^>]*>/i,
    reason: "Se detectó una etiqueta <script> no autorizada en el Markdown.",
    action: "Elimina cualquier script embebido del contenido editorial.",
  },
  {
    pattern: /<iframe\b[^>]*>/i,
    reason: "Se detectó una etiqueta <iframe> no autorizada en el Markdown.",
    action: "Reemplaza el iframe por un enlace estándar o captura optimizada.",
  },
  {
    pattern: /\bon[a-z]+\s*=/i,
    reason: "Se detectó un atributo de evento HTML ejecutable (ej. onclick, onerror).",
    action: "Elimina atributos de eventos HTML del contenido Markdown.",
  },
  {
    pattern: /\]\(\s*(?:javascript|vbscript|data):/i,
    reason: "Se detectó un enlace con protocolo inseguro (javascript:, vbscript: o data:).",
    action: "Usa únicamente URLs https://, http://, mailto: o rutas relativas válidas.",
  },
];

function formatZodIssues(file: string, entity: string, error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    severity: "error",
    file,
    entity,
    property: issue.path.length > 0 ? issue.path.join(".") : "(root)",
    reason: issue.message,
    action: "Corrige el valor según el contrato del esquema en schemas/.",
  }));
}

function collectJsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".json"))
    .map((e) => join(dir, e.name));
}

function collectPostFiles(postsDir: string): string[] {
  if (!existsSync(postsDir)) return [];
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith("__benchmark-")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name === "post.json") results.push(full);
    }
  };
  walk(postsDir);
  return results;
}

export function validateRepositoryContent(rootDir: string = process.cwd()): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const configDir = resolve(rootDir, "config");
  const contentDir = resolve(rootDir, "content");

  const relPath = (abs: string) => relative(rootDir, abs).replace(/\\/g, "/");

  // 1. Validate config files
  const configChecks = [
    { file: resolve(configDir, "site.json"), entity: "site-config", schema: siteConfigSchema },
    { file: resolve(configDir, "theme.json"), entity: "theme-config", schema: themeConfigSchema },
    { file: resolve(configDir, "redirects.json"), entity: "redirects-config", schema: redirectsConfigSchema },
  ] as const;

  let redirectsList: Array<{ from: string; to: string }> = [];

  for (const check of configChecks) {
    if (!existsSync(check.file)) {
      issues.push({
        severity: "error",
        file: relPath(check.file),
        entity: check.entity,
        property: "(file)",
        reason: "Archivo de configuración obligatorio no encontrado.",
        action: `Crea ${relPath(check.file)} siguiendo su esquema correspondiente.`,
      });
      continue;
    }
    try {
      const raw = JSON.parse(readFileSync(check.file, "utf-8"));
      const parsed = check.schema.parse(raw);
      if (check.entity === "redirects-config") {
        redirectsList = (parsed as { redirects: Array<{ from: string; to: string }> }).redirects;
      }
    } catch (err) {
      if (err instanceof ZodError) {
        issues.push(...formatZodIssues(relPath(check.file), check.entity, err));
      } else {
        issues.push({
          severity: "error",
          file: relPath(check.file),
          entity: check.entity,
          property: "(json)",
          reason: err instanceof Error ? err.message : "JSON malformado.",
          action: "Verifica la sintaxis JSON del archivo.",
        });
      }
    }
  }

  // Check circular redirects
  const redirectMap = new Map<string, string>();
  for (const r of redirectsList) {
    if (r.from === r.to) {
      issues.push({
        severity: "error",
        file: "config/redirects.json",
        entity: "redirect",
        property: r.from,
        reason: `Redirección directa hacia sí misma (${r.from} -> ${r.to}).`,
        action: "Elimina la redirección o corrige el destino.",
      });
    }
    if (redirectMap.has(r.from)) {
      issues.push({
        severity: "error",
        file: "config/redirects.json",
        entity: "redirect",
        property: r.from,
        reason: `Ruta origen duplicada en redirecciones: ${r.from}.`,
        action: "Conserva una única regla por cada ruta origen.",
      });
    }
    redirectMap.set(r.from, r.to);
  }
  for (const [from] of redirectMap) {
    const visited = new Set<string>([from]);
    let current = redirectMap.get(from);
    while (current && redirectMap.has(current)) {
      if (visited.has(current)) {
        issues.push({
          severity: "error",
          file: "config/redirects.json",
          entity: "redirect",
          property: from,
          reason: `Se detectó un ciclo de redirecciones que incluye '${current}'.`,
          action: "Rompe el ciclo en config/redirects.json.",
        });
        break;
      }
      visited.add(current);
      current = redirectMap.get(current);
    }
  }

  // 2. Validate shared entities (authors, categories, tags)
  const validAuthorRefs = new Set<string>();
  const validCategoryRefs = new Set<string>();
  const validTagRefs = new Set<string>();
  const seenAuthorIds = new Set<string>();
  const seenAuthorSlugs = new Set<string>();
  const seenCategoryIds = new Set<string>();
  const seenCategorySlugs = new Set<string>();
  const seenTagIds = new Set<string>();
  const seenTagSlugs = new Set<string>();
  const seenTagNamesNormalized = new Map<string, string>();

  for (const file of collectJsonFiles(resolve(contentDir, "authors"))) {
    try {
      const parsed = authorSchema.parse(JSON.parse(readFileSync(file, "utf-8")));
      if (seenAuthorIds.has(parsed.id)) {
        issues.push({ severity: "error", file: relPath(file), entity: "author", property: "id", reason: `ID de autor duplicado: '${parsed.id}'.` });
      }
      if (seenAuthorSlugs.has(parsed.slug)) {
        issues.push({ severity: "error", file: relPath(file), entity: "author", property: "slug", reason: `Slug de autor duplicado: '${parsed.slug}'.` });
      }
      seenAuthorIds.add(parsed.id);
      seenAuthorSlugs.add(parsed.slug);
      validAuthorRefs.add(relative(contentDir, file).replace(/\\/g, "/"));
    } catch (err) {
      if (err instanceof ZodError) issues.push(...formatZodIssues(relPath(file), "author", err));
      else issues.push({ severity: "error", file: relPath(file), entity: "author", property: "(json)", reason: String(err) });
    }
  }

  for (const file of collectJsonFiles(resolve(contentDir, "categories"))) {
    try {
      const parsed = categorySchema.parse(JSON.parse(readFileSync(file, "utf-8")));
      if (seenCategoryIds.has(parsed.id)) {
        issues.push({ severity: "error", file: relPath(file), entity: "category", property: "id", reason: `ID de categoría duplicado: '${parsed.id}'.` });
      }
      if (seenCategorySlugs.has(parsed.slug)) {
        issues.push({ severity: "error", file: relPath(file), entity: "category", property: "slug", reason: `Slug de categoría duplicado: '${parsed.slug}'.` });
      }
      seenCategoryIds.add(parsed.id);
      seenCategorySlugs.add(parsed.slug);
      validCategoryRefs.add(relative(contentDir, file).replace(/\\/g, "/"));
    } catch (err) {
      if (err instanceof ZodError) issues.push(...formatZodIssues(relPath(file), "category", err));
      else issues.push({ severity: "error", file: relPath(file), entity: "category", property: "(json)", reason: String(err) });
    }
  }

  for (const file of collectJsonFiles(resolve(contentDir, "tags"))) {
    try {
      const parsed = tagSchema.parse(JSON.parse(readFileSync(file, "utf-8")));
      if (seenTagIds.has(parsed.id)) {
        issues.push({ severity: "error", file: relPath(file), entity: "tag", property: "id", reason: `ID de etiqueta duplicado: '${parsed.id}'.` });
      }
      if (seenTagSlugs.has(parsed.slug)) {
        issues.push({ severity: "error", file: relPath(file), entity: "tag", property: "slug", reason: `Slug de etiqueta duplicado: '${parsed.slug}'.` });
      }
      const normName = parsed.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (seenTagNamesNormalized.has(normName)) {
        issues.push({
          severity: "warning",
          file: relPath(file),
          entity: "tag",
          property: "name",
          reason: `Posible duplicado semántico con '${seenTagNamesNormalized.get(normName)}'.`,
          action: "Consolida etiquetas equivalentes en una sola entidad.",
        });
      } else {
        seenTagNamesNormalized.set(normName, parsed.name);
      }
      seenTagIds.add(parsed.id);
      seenTagSlugs.add(parsed.slug);
      validTagRefs.add(relative(contentDir, file).replace(/\\/g, "/"));
    } catch (err) {
      if (err instanceof ZodError) issues.push(...formatZodIssues(relPath(file), "tag", err));
      else issues.push({ severity: "error", file: relPath(file), entity: "tag", property: "(json)", reason: String(err) });
    }
  }

  // 3. Validate posts
  const seenPostIds = new Set<string>();
  const seenPostSlugs = new Set<string>();

  for (const postFile of collectPostFiles(resolve(contentDir, "posts"))) {
    const fileLabel = relPath(postFile);
    const postDir = dirname(postFile);

    let parsed;
    try {
      parsed = postJsonSchema.parse(JSON.parse(readFileSync(postFile, "utf-8")));
    } catch (err) {
      if (err instanceof ZodError) issues.push(...formatZodIssues(fileLabel, "post", err));
      else issues.push({ severity: "error", file: fileLabel, entity: "post", property: "(json)", reason: String(err) });
      continue;
    }

    if (seenPostIds.has(parsed.id)) {
      issues.push({ severity: "error", file: fileLabel, entity: "post", property: "id", reason: `ID de publicación duplicado: '${parsed.id}'.` });
    }
    if (seenPostSlugs.has(parsed.slug)) {
      issues.push({ severity: "error", file: fileLabel, entity: "post", property: "slug", reason: `Slug de publicación duplicado (colisión de URL /posts/${parsed.slug}/).` });
    }
    seenPostIds.add(parsed.id);
    seenPostSlugs.add(parsed.slug);

    if (!validAuthorRefs.has(parsed.author)) {
      issues.push({
        severity: "error",
        file: fileLabel,
        entity: "post",
        property: "author",
        reason: `Referencia de autor inexistente: '${parsed.author}'.`,
        action: "Usa un archivo existente en content/authors/.",
      });
    }

    if (!validCategoryRefs.has(parsed.category)) {
      issues.push({
        severity: "error",
        file: fileLabel,
        entity: "post",
        property: "category",
        reason: `Referencia de categoría inexistente: '${parsed.category}'.`,
        action: "Usa un archivo existente en content/categories/.",
      });
    }

    for (const tagRef of parsed.tags) {
      if (!validTagRefs.has(tagRef)) {
        issues.push({
          severity: "error",
          file: fileLabel,
          entity: "post",
          property: "tags",
          reason: `Referencia de etiqueta inexistente: '${tagRef}'.`,
          action: "Usa un archivo existente en content/tags/ o crea uno normalizado.",
        });
      }
    }

    // Validate cover path if local
    if (parsed.cover && !parsed.cover.src.startsWith("http://") && !parsed.cover.src.startsWith("https://") && !parsed.cover.src.startsWith("/")) {
      try {
        resolveSafePath(postDir, parsed.cover.src);
      } catch (err) {
        issues.push({
          severity: "error",
          file: fileLabel,
          entity: "post",
          property: "cover.src",
          reason: err instanceof PathSecurityError ? err.message : String(err),
          action: "Verifica que la portada exista dentro del directorio de la publicación.",
        });
      }
    }

    // Validate Markdown file
    try {
      const mdPath = resolveSafePath(postDir, parsed.content);
      const mdRaw = readFileSync(mdPath, "utf-8");
      const trimmed = mdRaw.trim();

      if (trimmed.length < 40) {
        issues.push({
          severity: "error",
          file: relPath(mdPath),
          entity: "post-content",
          property: "content",
          reason: "El contenido Markdown está vacío o es demasiado corto (< 40 caracteres).",
          action: "Redacta el cuerpo editorial del artículo en content.md.",
        });
      }

      if (/^#\s+/m.test(mdRaw)) {
        issues.push({
          severity: "warning",
          file: relPath(mdPath),
          entity: "post-content",
          property: "headings",
          reason: "Se detectó un encabezado H1 (#) dentro del Markdown; el layout ya renderiza el H1 desde post.json.",
          action: "Usa encabezados a partir de H2 (##) en content.md.",
        });
      }

      if (mdRaw.startsWith("---\n") || mdRaw.startsWith("---\r\n")) {
        issues.push({
          severity: "error",
          file: relPath(mdPath),
          entity: "post-content",
          property: "frontmatter",
          reason: "No se permite Front Matter en content.md; los metadatos pertenecen exclusivamente a post.json.",
          action: "Mueve los metadatos a post.json y elimina el bloque '---'.",
        });
      }

      // Check dangerous HTML/protocols outside fenced code blocks and inline code spans
      const withoutCodeFences = mdRaw.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
      for (const check of DANGEROUS_MARKDOWN_PATTERNS) {
        if (check.pattern.test(withoutCodeFences)) {
          issues.push({
            severity: "error",
            file: relPath(mdPath),
            entity: "post-content",
            property: "security",
            reason: check.reason,
            action: check.action,
          });
        }
      }

      // Verify local markdown image references exist safely
      const imgRegex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
      for (const match of withoutCodeFences.matchAll(imgRegex)) {
        const imgSrc = match[1];
        if (!imgSrc) continue;
        if (!imgSrc.startsWith("http://") && !imgSrc.startsWith("https://") && !imgSrc.startsWith("/")) {
          try {
            resolveSafePath(postDir, imgSrc);
          } catch (err) {
            issues.push({
              severity: "error",
              file: relPath(mdPath),
              entity: "post-content",
              property: "images",
              reason: err instanceof PathSecurityError ? err.message : String(err),
              action: "Asegúrate de que la imagen exista dentro del directorio de la publicación.",
            });
          }
        }
      }
    } catch (err) {
      issues.push({
        severity: "error",
        file: fileLabel,
        entity: "post",
        property: "content",
        reason: err instanceof PathSecurityError ? err.message : String(err),
        action: "Asegúrate de que el archivo referenciado en 'content' exista y esté dentro de la carpeta del post.",
      });
    }
  }

  return issues;
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, "$1"));

if (isDirectExecution) {
  const issues = validateRepositoryContent(process.cwd());
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  for (const w of warnings) {
    console.warn(`[WARN] ${w.file} (${w.entity}.${w.property}): ${w.reason}${w.action ? ` -> ${w.action}` : ""}`);
  }
  for (const e of errors) {
    console.error(`[ERROR] ${e.file} (${e.entity}.${e.property}): ${e.reason}${e.action ? ` -> ${e.action}` : ""}`);
  }

  if (errors.length > 0) {
    console.error(`\nValidación fallida: ${errors.length} error(es), ${warnings.length} advertencia(s).`);
    process.exit(1);
  }

  console.log(`Validación editorial exitosa (${warnings.length} advertencia(s)).`);
}
