# blog.osmanjimenez.dev

Portal editorial técnico moderno, estático, accesible y reutilizable construido con **Astro**, **TypeScript estricto**, **Tailwind CSS 4**, **Expressive Code** y **Pagefind**.

**Principios rectores:**
> Un repositorio. Una aplicación. Una librería visual interna. Una única fuente de verdad para cada dato. Cero backend propio. Cero bases de datos.
> **JSON describe. Markdown comunica. Astro representa.**

---

## Stack tecnológico

| Responsabilidad | Tecnología |
|---|---|
| Framework SSG | Astro 7 |
| Lenguaje | TypeScript estricto |
| Estilos y tokens | Tailwind CSS 4 + CSS Custom Properties (`config/theme.json`) |
| Tipografías locales | Fontsource Variable (`Newsreader`, `Inter`, `JetBrains Mono`) |
| Iconografía | `@lucide/astro` |
| Contratos y validación | Zod 4 + JSON Schema autogenerado (`pnpm schemas:generate`) |
| Pipeline Markdown | Unified + Remark (GFM, directivas/callouts) + Rehype (Slug, Autolink, Sanitize, Expressive Code) |
| Búsqueda estática | Pagefind (carga diferida, filtros por categoría/etiqueta/autor y orden por fecha) |
| SEO | Sitemap oficial, RSS oficial, `robots.txt`, canonicals y JSON-LD |
| Pruebas | Vitest (unitarias) + Playwright & `@axe-core/playwright` (E2E y WCAG 2.2 AA) |
| CI/CD y Hosting | GitHub Actions + GitHub Pages (`blog.osmanjimenez.dev`) |

---

## Arquitectura

```text
config/              # Fuente única de verdad de sitio, tema y redirecciones
content/             # Entidades normalizadas (authors, categories, tags, posts, pages)
schemas/             # JSON Schemas generados automáticamente desde Zod
src/
├── domain/          # Entidades, reglas editoriales y constructores de URLs (puro TS)
├── application/     # EditorialService y puertos (ContentRepository, ConfigRepository)
├── infrastructure/  # Adaptadores de archivos, seguridad de rutas, Zod, Sharp y Markdown
├── lib/ui/          # Librería visual interna independiente del dominio
├── presentation/    # Layouts, SEO JSON-LD y features editoriales
└── pages/           # Rutas estáticas Astro (incluye /playground/ solo en dev)
```

Consulta [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) para reglas de dependencias, personalización y decisiones técnicas.

---

## Instalación y desarrollo local

Requiere **Node.js >= 22** (fijado en `.nvmrc`: `24.22.1`) y **pnpm 12**.

```bash
pnpm install
pnpm dev
```

Durante `pnpm dev` está disponible el **Component Playground** en `http://localhost:4321/playground/` (excluido automáticamente de `dist/` en compilación de producción).

---

## Scripts principales

```bash
pnpm run content:new --slug mi-post --title "Mi Post"  # Crea borrador válido
pnpm run content:validate   # Valida esquemas, referencias, seguridad y redirecciones
pnpm run content:audit      # Auditoría editorial del contenido
pnpm run content:check-links # Comprueba enlaces (usa --external para HTTP)
pnpm run schemas:generate   # Regenera schemas/*.schema.json desde Zod
pnpm run check              # astro check + tsc --noEmit
pnpm run lint               # ESLint
pnpm run test               # Pruebas unitarias (Vitest)
pnpm run build              # Valida + compila Astro + genera índice Pagefind
pnpm run test:e2e           # Pruebas E2E + accesibilidad WCAG 2.2 AA (Playwright + axe)
pnpm run benchmark:scale    # Benchmark sintético con 100, 1.000 y 5.000 artículos
```

---

## Despliegue en GitHub Pages (`blog.osmanjimenez.dev`)

El workflow [.github/workflows/deploy.yml](.github/workflows/deploy.yml) compila el sitio estático en GitHub Actions y lo despliega automáticamente en **GitHub Pages** usando `public/CNAME` (`blog.osmanjimenez.dev`) y `public/.nojekyll`. Incluye ejecución diaria a las 06:00 `America/Bogota` para publicar artículos `scheduled` y omisión inteligente si el estado público no cambió.

### Configuración única requerida

1. En **GitHub → Settings → Pages → Build and deployment**, selecciona **Source: GitHub Actions**.
2. En tu proveedor DNS para `osmanjimenez.dev`, crea un registro **`CNAME`**:
   - **Host / Name:** `blog`
   - **Target / Value:** `osmanjimenez.github.io`
3. En **GitHub → Settings → Pages**, confirma el dominio personalizado `blog.osmanjimenez.dev` y activa **Enforce HTTPS**.
4. *(Opcional)* Para notificar cambios a IndexNow (Bing), configura el secreto `INDEXNOW_KEY` en **GitHub → Settings → Secrets and variables → Actions** y la misma clave en `config/site.json` (`integrations.crawlers.indexNowKey`).
