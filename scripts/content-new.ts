import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

function parseArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1]!;
  }
  return fallback;
}

const rawSlug = parseArg("--slug", "nuevo-articulo-borrador");
const slug = rawSlug
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9-]+/g, "-")
  .replace(/^-+|-+$/g, "");

const title = parseArg("--title", "Título provisional del artículo");
const category = parseArg("--category", "software");
const author = parseArg("--author", "editorial-team");
const type = parseArg("--type", "article");

const postDir = resolve(process.cwd(), "content", "posts", slug);
if (existsSync(postDir)) {
  console.error(`Error: Ya existe una publicación en ${postDir}`);
  process.exit(1);
}

mkdirSync(postDir, { recursive: true });

const postJson = {
  $schema: "../../../schemas/post.schema.json",
  id: slug,
  slug,
  title,
  description: "Resumen claro del artículo entre 20 y 280 caracteres.",
  author: `authors/${author}.json`,
  category: `categories/${category}.json`,
  tags: ["tags/astro.json"],
  content: "./content.md",
  cover: null,
  type,
  status: "draft",
  featured: false,
  publishedAt: null,
  updatedAt: null,
  sources: [],
};

const contentMd = `## Introducción

Redacta aquí el contenido técnico del artículo en Markdown estándar.

:::note
Recuerda ejecutar \`pnpm content:validate\` antes de cambiar el estado a \`published\` o \`scheduled\`.
:::
`;

writeFileSync(resolve(postDir, "post.json"), `${JSON.stringify(postJson, null, 2)}\n`, "utf-8");
writeFileSync(resolve(postDir, "content.md"), contentMd, "utf-8");

console.log(`Borrador creado en content/posts/${slug}/`);
console.log("Siguientes pasos:");
console.log(`  1. Edita content/posts/${slug}/post.json y content/posts/${slug}/content.md`);
console.log("  2. Ejecuta: pnpm content:validate");
