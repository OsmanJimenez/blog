# SEO-DISTRIBUTION-REPORT.md — Informe de SEO, Posicionamiento y Distribución Editorial

## 1. Funcionalidades implementadas

### 1.1. Metadatos centralizados y clasificación semántica (`schema-dts`)
- **Componente centralizado [SeoHead.astro](src/presentation/seo/SeoHead.astro):** genera en HTML estático `<title>`, `<meta name="description">`, `<link rel="canonical">`, directivas `<meta name="robots">` con `max-image-preview:large, max-snippet:-1, max-video-preview:-1` en rutas indexables, Open Graph completo (`og:title`, `og:description`, `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`, `og:url`, `og:type`, `og:site_name`, `og:locale`, `article:published_time`, `article:modified_time`, `article:author`, `article:section`, `article:tag`), Twitter/X `summary_large_image`, descubrimientos RSS y verificaciones de webmasters (Google Search Console y Bing Webmaster Tools).
- **Clasificación editorial automática ([entities.ts](src/domain/entities.ts), [json-ld.ts](src/presentation/seo/json-ld.ts)):** soporte para los 10 tipos editoriales (`article`, `tutorial`, `guide`, `troubleshooting`, `comparison`, `research`, `news`, `opinion`, `review`, `case-study`) mapeados automáticamente mediante `schema-dts`:
  - `news` → `NewsArticle`
  - `research`, `case-study` → `Article`
  - `article`, `tutorial`, `guide`, `troubleshooting`, `comparison`, `opinion`, `review` → `BlogPosting`
- **Entidades JSON-LD emitidas:** `BlogPosting` / `Article` / `NewsArticle` (con `ImageObject`, `Person`, `Organization`, `mainEntityOfPage`, `articleSection`, `wordCount`, `datePublished` y `dateModified` real), `BreadcrumbList`, `WebSite` y `ProfilePage` + `Person` en páginas de autores.

### 1.2. Google Discover, Google News y Google Images
- **Google Discover:** directiva `max-image-preview:large` en todas las páginas indexables, portadas optimizadas vía Sharp con prioridad `fetchpriority="high"` cuando son LCP y fallback OG de 1200×630 píxeles (`image/png`).
- **Google News ([news-sitemap.xml.ts](src/pages/news-sitemap.xml.ts)):** sitemap de noticias estático (`/news-sitemap.xml`) siguiendo el esquema `sitemap-news/0.9`, incluyendo exclusivamente publicaciones con `type: "news"` publicadas en las últimas 48 horas.
- **Google Images y visualización técnica:** atributos `width`, `height`, `alt`, `loading="lazy"` / `eager` según prioridad, optimización WebP con Sharp solo para publicaciones públicas, y ampliación interactiva mediante **PhotoSwipe** cargada de forma diferida (`import("photoswipe")`) únicamente en artículos que contienen imágenes en el cuerpo Markdown.

### 1.3. Distribución RSS, Sitemap, `robots.txt` e IndexNow
- **RSS global y por categoría:**
  - `/rss.xml` ([rss.xml.ts](src/pages/rss.xml.ts)) con URLs canónicas absolutas, `<guid isPermaLink="true">`, `<atom:link rel="self">`, categorías y `<media:content>` para imágenes.
  - `/categories/[slug]/rss.xml` ([categories/[slug]/rss.xml.ts](src/pages/categories/[slug]/rss.xml.ts)) generado automáticamente para cada categoría con contenido, con `<link rel="alternate">` en `<head>` y botón visible de suscripción en cada página de categoría.
- **Sitemap general (`@astrojs/sitemap`):** excluye `/search/`, `/playground/`, `/og/`, `/404.html`, `/news-sitemap.xml`, borradores y publicaciones futuras.
- **Preparación para búsqueda tradicional e IA ([robots.txt.ts](src/pages/robots.txt.ts)):** permite explícitamente rastreadores de descubrimiento (`Googlebot`, `Bingbot`, `OAI-SearchBot`, `PerplexityBot`) y controla de forma independiente el entrenamiento de modelos (`GPTBot`, `Google-Extended`) mediante `config/site.json` (`integrations.crawlers.allowAiTraining`, por defecto `false`).
- **IndexNow ([notify-indexnow.ts](scripts/notify-indexnow.ts), [[indexnowKey].txt.ts](src/pages/[indexnowKey].txt.ts), [deploy.yml](.github/workflows/deploy.yml)):** genera `/<key>.txt` cuando se configura la clave y notifica a `https://api.indexnow.org/indexnow` únicamente las URLs modificadas/creadas/eliminadas detectadas por `git diff` tras un despliegue exitoso en producción.

### 1.4. Compartición social, tarjetas OG y búsqueda interna
- **Tarjetas sociales Satori + Resvg ([og/[slug].png.ts](src/pages/og/[slug].png.ts)):** genera en compilación imágenes PNG de 1200×630 px con fuentes locales (`@fontsource/manrope`) como fallback social cuando una publicación no tiene portada editorial propia.
- **Compartición nativa y multiplataforma ([ShareActions.astro](src/presentation/features/posts/ShareActions.astro)):** usa Web Share API (`navigator.share()`) cuando está disponible y ofrece un menú accesible sin SDKs externos para WhatsApp, Telegram, LinkedIn, X, Facebook, Correo electrónico y Copiar enlace (Clipboard API). Además, hacer clic en el ancla `#` de cualquier encabezado copia directamente la URL de la sección.
- **Pagefind:** indexación refinada con 4 filtros (`category`, `author`, `tag`, `type`) y 1 ordenamiento (`date`), excluyendo header, footer, búsqueda y páginas no editoriales.
- **Auditoría de huérfanos ([content-audit.ts](scripts/content-audit.ts)):** detecta automáticamente artículos publicados sin enlaces contextuales/relacionados.

---

## 2. Dependencias incorporadas y reutilizadas

| Dependencia | Estado | Rol |
|---|---|---|
| `@astrojs/sitemap`, `@astrojs/rss`, `pagefind`, `sharp`, `rehype-expressive-code`, `zod` | Reutilizadas | Sitemap, RSS, búsqueda interna, imágenes, código técnico y contratos |
| `schema-dts` (`2.1.0`) | Incorporada (dev) | Tipado estricto de datos estructurados JSON-LD |
| `satori` (`0.64.3`) + `@resvg/resvg-js` (`2.6.2`) + `@fontsource/manrope` (`5.3.2`) | Incorporadas | Generación estática en build de tarjetas sociales PNG 1200×630 |
| `photoswipe` (`5.4.4`) | Incorporada | Ampliación *lazy-loaded* de imágenes y diagramas técnicos |

*(Se reutilizó el componente interno `SeoHead.astro` en lugar de instalar `astro-seo`, evitando duplicación de generación de metadatos.)*

---

## 3. Resultados de validación real sobre `dist/`

| Comprobación | Resultado |
|---|---|
| `pnpm run check` (`astro check && tsc --noEmit`) | **OK** — 88 archivos, 0 errores, 0 advertencias, 0 hints |
| `pnpm run lint` (ESLint) | **OK** — 0 errores, 0 advertencias |
| `pnpm run test` (Vitest) | **OK** — 10/10 pruebas unitarias aprobadas |
| `pnpm run build` (Astro 7 + Satori/Resvg + Pagefind) | **OK** — 27 páginas estáticas + 5 tarjetas PNG `/og/*.png` + 4 feeds RSS por categoría + `/news-sitemap.xml` + Pagefind (4 filtros, 1 ordenamiento, 0.262s) |
| `pnpm run content:audit` | **OK** — 5 publicaciones públicas, 0 sin fuentes, 0 publicaciones huérfanas |
| `pnpm run test:e2e` (Playwright + `@axe-core/playwright`) | **OK** — 8/8 pruebas aprobadas: metadatos sin duplicados, `max-image-preview:large`, `og:image` PNG HTTP 200, JSON-LD `BlogPosting` + `BreadcrumbList`, RSS global y por categoría, `news-sitemap.xml`, `robots.txt` con separación AI Search/Training y 0 violaciones WCAG 2.2 AA en claro y oscuro |

---

## 4. Configuraciones manuales pendientes

1. **Google Search Console:** agregar el código de verificación en `config/site.json` (`integrations.analytics.googleSearchConsoleVerification`) y registrar manualmente `https://blog.osmanjimenez.dev/sitemap-index.xml` (y `/news-sitemap.xml` cuando se publiquen noticias).
2. **Bing Webmaster Tools:** agregar `integrations.analytics.bingWebmasterVerification` en `config/site.json` y registrar el sitemap.
3. **IndexNow:** generar una clave hexadecimal de 32 caracteres, configurarla en `config/site.json` (`integrations.crawlers.indexNowKey`) y agregarla como secreto `INDEXNOW_KEY` en GitHub Actions.
4. **GitHub Pages y DNS (`blog.osmanjimenez.dev`):** en **GitHub → Settings → Pages** seleccionar **Source: GitHub Actions**, crear el registro DNS `CNAME` (`blog` → `osmanjimenez.github.io`) y activar **Enforce HTTPS**. Si el DNS se gestiona con proxy de Cloudflare, verificar que Bot Fight Mode / WAF no bloquee `Googlebot`, `Bingbot`, `OAI-SearchBot` ni `PerplexityBot`.
5. **Validación externa post-despliegue:** una vez publicado en el dominio real, ejecutar Google Rich Results Test, Schema Markup Validator, W3C Feed Validator y PageSpeed Insights sobre las URLs públicas.

---

## 5. Limitaciones verificadas

- Actualmente las 5 publicaciones iniciales son guías/tutoriales/artículos/investigación sin portada editorial fotográfica propia; utilizan tarjetas sociales generadas con Satori + Resvg (`1200×630` PNG) como fallback. Para maximizar elegibilidad en Google Discover en futuros artículos editoriales, se recomienda incorporar portadas editoriales reales `16:9` de al menos `1200px` de ancho en `content/posts/<slug>/cover.webp`.
- `/news-sitemap.xml` se genera vacío (válido según XML Schema) mientras no existan publicaciones con `type: "news"` dentro de la ventana oficial de 48 horas.
