# Arquitectura y Decisiones Técnicas

## 1. Reglas de dependencias

La arquitectura separa cuatro responsabilidades con dirección de dependencias estricta hacia el centro:

1. **Domain (`src/domain/`):** Cero dependencias externas. Define modelos (`Post`, `Author`, `Category`, `Tag`, `SiteConfig`, `ThemeConfig`), reglas de visibilidad (`isPostPublic`), ordenamiento, cálculo de tiempo de lectura, algoritmo determinista de relacionados (`findRelatedPosts`) y constructores de URLs (`routes`).
2. **Application (`src/application/`):** Depende únicamente de `domain`. Define puertos (`ContentRepository`, `ConfigRepository`) y el servicio cohesionado `EditorialService`.
3. **Infrastructure (`src/infrastructure/`):** Implementa los puertos sobre el sistema de archivos local. Incluye contratos Zod (fuente única para JSON Schema), resolución segura de rutas (`resolveSafePath` con protección contra *path traversal* y escape por symlinks), optimización selectiva de imágenes con Sharp (solo activos referenciados de artículos públicos) y pipeline Markdown unificado.
4. **Presentation (`src/presentation/`, `src/pages/`) y UI (`src/lib/ui/`):** Consumen `EditorialService` desde el *Composition Root* (`src/infrastructure/composition.ts`). `src/lib/ui/` no importa nada del dominio editorial.

---

## 2. Pipeline Markdown y orden de seguridad

El procesamiento Markdown (`src/infrastructure/markdown/processor.ts`) sigue este orden estricto:

1. `remark-parse` + `remark-gfm` + `remark-directive` + callouts controlados (`:::tip`, `:::note`, `:::info`, `:::warning`, `:::caution`).
2. `remark-rehype` con `allowDangerousHtml: false`.
3. `rehype-slug` + extracción de tabla de contenido (`h2`, `h3`) + `rehype-autolink-headings`.
4. Preservación temporal de `code.data.meta` -> **`rehype-sanitize`** (sin `clobberPrefix`, lista blanca estricta de etiquetas, atributos y protocolos `http`/`https`/`mailto`) -> restauración de `code.data.meta`.
5. Resolución de imágenes locales de artículos públicos y envoltorio responsive de tablas.
6. `rehype-expressive-code` (temas `github-light` y `github-dark-dimmed` sincronizados con `data-theme`, botón de copiado, títulos de archivo).
7. `rehype-stringify`.

Esto garantiza que contenido editorial no confiable nunca pueda inyectar `<script>`, `<iframe>`, manejadores de eventos ni protocolos peligrosos, preservando al mismo tiempo el HTML legítimo de Expressive Code.

---

## 3. Personalización centralizada

- **Identidad y comportamiento:** editar `config/site.json` actualiza nombre, dominio, canonicals, RSS, sitemap, navegación, analítica y publicidad sin tocar código.
- **Identidad visual:** editar `config/theme.json` actualiza colores claro/oscuro, tipografías, radios y anchos de lectura de toda la librería interna vía CSS Custom Properties validadas con Zod.
- **Redirecciones:** editar `config/redirects.json` (validado contra ciclos y duplicados).

---

## 4. Política de SEO, indexación y privacidad

- `/search/`, `/404.html` y etiquetas con menos de 2 artículos llevan `noindex` y se excluyen del sitemap.
- `/search/` **no** se bloquea en `robots.txt` para permitir que los rastreadores lean su directiva `noindex`.
- Borradores (`draft`), archivados (`archived`) y programados futuros (`scheduled`) no se compilan a HTML, no entran al sitemap, no entran al RSS y no se indexan en Pagefind.
- La publicidad (`AdSlot`) y analítica están deshabilitadas por defecto: cero scripts externos, cero solicitudes y cero reserva de espacio cuando están inactivas.

---

## 5. Limitaciones conocidas y evolución futura

- Los sitios con decenas de miles de artículos pueden alcanzar el límite de archivos de Cloudflare Pages (20.000 archivos por despliegue en el plan gratuito). El script `pnpm benchmark:scale` permite medir el crecimiento real antes de plantear cualquier particionamiento o optimización adicional.
- La generación dinámica de imágenes OG por artículo con Satori se excluyó deliberadamente en esta fase para mantener tiempos de compilación bajos y evitar proliferación de archivos estáticos; cada artículo usa su portada optimizada o la imagen social predeterminada de `config/site.json`.
