# AGENTS.md — Instrucciones Permanentes de Ingeniería y Operación Editorial

Este documento define las reglas permanentes para agentes de desarrollo y agentes editoriales que operan sobre **blog.osmanjimenez.dev**.

> **Nota de seguridad:** Este archivo es una guía operativa, no una barrera de seguridad. Las reglas críticas se validan automáticamente mediante `pnpm content:validate`, pruebas unitarias, E2E y GitHub Actions.

---

## 1. Principios Arquitectónicos

- **Un repositorio, una aplicación Astro estática, cero backend propio, cero base de datos.**
- **JSON describe. Markdown comunica. Astro representa.**
- **Fuente única de verdad (SSOT):** nunca dupliques datos de autores, categorías, etiquetas, URLs base ni tokens visuales.
- **Separación de capas:**
  - `src/domain/`: modelos y reglas puras de dominio (sin importar Astro, Node.js, Tailwind ni UI).
  - `src/application/`: casos de uso y puertos (`EditorialService`).
  - `src/infrastructure/`: carga de archivos JSON, esquemas Zod, seguridad de rutas, optimización de imágenes y pipeline Markdown.
  - `src/lib/ui/`: librería visual interna reutilizable (sin dependencias del dominio editorial).
  - `src/presentation/`: layouts, páginas y componentes editoriales que consumen exclusivamente datos tipados.

---

## 2. Reglas para Agentes Editoriales

### Archivos permitidos para tareas de redacción

Un agente editorial solo debe crear o modificar archivos dentro de:

- `content/posts/<YYYY>/<MM>/<DD>/<slug>/post.json`
- `content/posts/<YYYY>/<MM>/<DD>/<slug>/content.md`
- `content/posts/<YYYY>/<MM>/<DD>/<slug>/cover.webp` (opcional)
- `content/posts/<YYYY>/<MM>/<DD>/<slug>/assets/*` (opcional, solo `.webp`, `.png`, `.jpg`, `.jpeg`, `.avif`)
- `content/tags/<slug>.json` (solo si no existe ya una etiqueta equivalente)

### Operaciones fuera de alcance de agentes editoriales

Durante tareas de redacción, un agente editorial **NO debe modificar**:

- `src/**`
- `config/**`
- `schemas/**`
- `scripts/**`
- `.github/workflows/**`
- `package.json` ni `pnpm-lock.yaml`

### Cómo crear una publicación

1. Genera el borrador inicial (opcionalmente pasa `--date YYYY-MM-DD`; por defecto usa la fecha actual):
   ```bash
   pnpm content:new --slug mi-articulo --title "Título del artículo" --category software --author editorial-team --date 2026-04-15
   ```
2. Edita `content/posts/<YYYY>/<MM>/<DD>/<slug>/post.json` referenciando únicamente entidades existentes:
   - `author`: `"authors/<id>.json"`
   - `category`: `"categories/<id>.json"`
   - `tags`: `["tags/<id>.json", ...]` (1 a 8 etiquetas normalizadas, sin duplicados semánticos)
   - `status`: `"draft"` | `"scheduled"` | `"published"` | `"archived"`
   - `publishedAt`: obligatorio en formato ISO 8601 cuando `status` es `"published"` o `"scheduled"` (ej. `"2026-04-10T09:00:00-05:00"`).
3. Redacta `content/posts/<YYYY>/<MM>/<DD>/<slug>/content.md`:
   - **NO uses Front Matter (`---`).**
   - **NO agregues un encabezado H1 (`#`)** — el layout lo renderiza desde `post.json`. Usa `##`, `###`, `####`.
   - Markdown permitido: estándar, GFM (tablas, listas, checklists, notas al pie), bloques de código con Expressive Code (` ```ts title="archivo.ts" `), y callouts (`:::tip`, `:::note`, `:::info`, `:::warning`, `:::caution`).
   - **Prohibido:** `<script>`, `<iframe>`, atributos `on*`, enlaces `javascript:`/`data:`, SVGs no confiables o rutas fuera del directorio de la publicación.
4. Valida antes de integrar:
   ```bash
   pnpm content:validate
   pnpm content:audit
   ```

### Integridad factual y atribución

- **No inventes** autores, credenciales, biografías, fuentes, métricas ni benchmarks.
- **No atribuyas** a Osman Jimenez experiencias, investigaciones o declaraciones que no haya realizado. Usa `authors/editorial-team.json` para guías redactadas por el equipo editorial.
- Todo dato derivado (tiempo de lectura, tabla de contenido, relacionados, canonical, JSON-LD, RSS, sitemap, Pagefind) es calculado automáticamente por el software.

---

## 3. Comandos de Verificación

```bash
pnpm run content:validate   # Valida contratos JSON, referencias, seguridad y Markdown
pnpm run content:audit      # Genera resumen editorial
pnpm run content:check-links --external  # Verifica enlaces externos (solo advertencias)
pnpm run schemas:generate   # Regenera schemas/*.schema.json desde Zod
pnpm run check              # astro check + tsc --noEmit
pnpm run lint               # ESLint
pnpm run test               # Vitest (pruebas unitarias)
pnpm run build              # content:validate + astro build + Pagefind
pnpm run test:e2e           # Playwright E2E + axe-core WCAG 2.2 AA
```
