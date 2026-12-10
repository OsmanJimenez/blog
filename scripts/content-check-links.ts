import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const checkExternal = process.argv.includes("--external");

function collectMarkdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (entry.name.startsWith("__benchmark-")) continue;
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full);
    }
  };
  walk(dir);
  return files;
}

async function main() {
  const rootDir = process.cwd();
  const contentDir = resolve(rootDir, "content");
  const mdFiles = collectMarkdownFiles(contentDir);
  const externalUrls = new Map<string, string[]>();
  let warnings = 0;

  const linkRegex = /\[[^\]]+\]\(([^)\s]+)\)/g;
  for (const file of mdFiles) {
    const raw = readFileSync(file, "utf-8").replace(/```[\s\S]*?```/g, "");
    const rel = relative(rootDir, file).replace(/\\/g, "/");
    for (const match of raw.matchAll(linkRegex)) {
      const href = match[1];
      if (!href) continue;
      if (href.startsWith("http://") || href.startsWith("https://")) {
        const list = externalUrls.get(href) ?? [];
        list.push(rel);
        externalUrls.set(href, list);
      }
    }
  }

  console.log(`Analizados ${mdFiles.length} archivo(s) Markdown. Enlaces externos detectados: ${externalUrls.size}.`);

  if (!checkExternal) {
    console.log("Usa --external para verificar conectividad HTTP de enlaces externos (solo genera advertencias).");
    return;
  }

  for (const [url, sources] of externalUrls) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(url, { method: "HEAD", signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok && res.status !== 405) {
        warnings++;
        console.warn(`[WARN] ${url} respondió HTTP ${res.status} (en ${sources.join(", ")})`);
      }
    } catch {
      warnings++;
      console.warn(`[WARN] No se pudo verificar ${url} (en ${sources.join(", ")})`);
    }
  }

  console.log(`Comprobación de enlaces finalizada con ${warnings} advertencia(s).`);
}

void main();
