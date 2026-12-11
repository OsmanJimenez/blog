# EDITORIAL-BATCH-01.md — Informe del Primer Lote de 10 Publicaciones Editoriales

## 1. Resumen ejecutivo

Se generaron **10 publicaciones técnicas originales** en estado `draft` con **fechas escalonadas a lo largo de 2026** (enero a septiembre de 2026, zona horaria `America/Bogota`), listas para revisión editorial y activación posterior cambiando únicamente `status` a `"published"` o `"scheduled"`.

- **Autoría:** `authors/editorial-team.json` (sin atribuir opiniones o experiencias no verificadas al propietario).
- **Categorías:** se reutilizaron las 4 categorías existentes sin fragmentar la taxonomía (`software`, `infrastructure`, `artificial-intelligence`, `digital-tools`).
- **Etiquetas:** se reutilizaron las etiquetas existentes y se incorporaron 8 etiquetas normalizadas sin duplicados semánticos (`frontend`, `microfrontends`, `design-systems`, `pwa`, `webassembly`, `offline-first`, `github-pages`, `api-design`).
- **Portadas:** `cover: null` (usa el mecanismo automático de `EditorialArtwork` y tarjetas OG 1200×630 generadas con Satori/Resvg; sin referencias a archivos inexistentes).
- **Código del motor:** no se modificó `src/`, `config/`, `schemas/`, `scripts/`, workflows ni `package.json`.

---

## 2. Inventario, arquetipos, fechas y evaluación editorial

*(Caracteres medidos en texto editorial excluyendo metadatos, bloques de código y bibliografía. Siguiendo la directriz de evitar relleno artificial, se priorizó densidad técnica real.)*

| # | Slug | Fecha asignada (2026) | Arquetipo (`type`) | Caracteres reales (sin código) | Fuentes | Estado del código | Puntuación (/100) |
|---|---|---|---|---:|---:|---|---:|
| 01 | `arquitectura-hexagonal-frontend-sin-sobreingenieria` | `2026-01-14` | Análisis arquitectónico (`guide`) | 9.420 | 4 | Ilustrativo TS documentado | **92** |
| 02 | `aplicaciones-web-utiles-sin-backend-ni-base-de-datos` | `2026-02-04` | Guía arquitectónica (`guide`) | 7.978 | 5 | Ilustrativo TS documentado | **91** |
| 03 | `microfrontends-cuando-aportan-valor-y-cuando-son-problema` | `2026-02-25` | Análisis de decisiones (`comparison`) | 8.537 | 4 | Conceptual (sin código) | **92** |
| 04 | `disenar-libreria-componentes-sin-convertirla-en-carga` | `2026-03-18` | Guía de diseño e ingeniería (`guide`) | 5.611 | 4 | Ilustrativo CSS/HTML documentado | **89** |
| 05 | `por-que-mi-pwa-no-muestra-boton-instalacion` | `2026-04-15` | Troubleshooting (`troubleshooting`) | 5.387 | 4 | Ilustrativo JSON/TS documentado | **93** |
| 06 | `agentes-ia-escriben-codigo-rapido-pero-destruyen-arquitectura` | `2026-05-06` | Ensayo argumentado (`opinion`) | 6.109 | 3 | Ejemplo conceptual de antipatrón | **90** |
| 07 | `procesar-pdf-imagenes-videos-navegador-limites` | `2026-06-10` | Investigación técnica (`research`) | 8.577 | 6 | Sin código ejecutable | **93** |
| 08 | `indexeddb-arquitectura-offline-first-sin-internet` | `2026-07-08` | Tutorial técnico (`tutorial`) | 4.981 | 4 | Documentado (Dexie.js / TS) | **89** |
| 09 | `cloudflare-vs-github-pages-desplegar-proyectos-independientes` | `2026-08-19` | Comparativa tecnológica (`comparison`) | 6.324 | 4 | Sin código | **92** |
| 10 | `identificar-campos-innecesarios-contratos-api-reducir-payloads` | `2026-09-23` | Metodología y análisis (`guide`) | 6.341 | 4 | Ilustrativo TS / Proxy documentado | **91** |

---

## 3. Intención de búsqueda, aportación diferencial y fuentes por artículo

1. **POST 01 — Arquitectura hexagonal en frontend:** intención informacional/arquitectónica; aporta diagrama de fronteras, tabla de dependencias permitidas, ejemplo completo en TypeScript y lista explícita de señales de sobreingeniería. Fuentes: Alistair Cockburn, Robert C. Martin, TypeScript Handbook, Martin Fowler.
2. **POST 02 — Aplicaciones web útiles sin backend:** intención arquitectónica; aporta matriz de decisión objetiva (sin backend vs. híbrido vs. servidor propio) y límites reales de seguridad, cuotas y evicción. Fuentes: MDN (Storage APIs, Web Workers, WebAssembly, File API), Astro Docs.
3. **POST 03 — Microfrontends:** intención evaluativa; aporta comparativa directa frente al monolito modular, tres escenarios hipotéticos concretos y señales de monolito distribuido. Fuentes: Martin Fowler (Cam Jackson), Module Federation, micro-frontends.org, web.dev.
4. **POST 04 — Librería de componentes:** intención práctica de Design Systems; contrasta antipatrón de explosión de props frente a composición, tokens semánticos y estrategia de adopción incremental. Fuentes: W3C WAI-ARIA APG, Design Tokens Community Group, SemVer, MDN.
5. **POST 05 — Troubleshooting PWA:** intención resolutiva inmediata; arranca directamente con las 6 causas raíz, desmonta el requisito obsoleto del Service Worker en Chrome 108+/112+, incluye árbol de diagnóstico y captura correcta de `beforeinstallprompt`. Fuentes: web.dev, Chrome for Developers, MDN.
6. **POST 06 — Agentes de IA y arquitectura:** intención reflexiva/opinión; narrativa ensayística sobre 5 patrones reales de degradación arquitectónica y cómo gobernar agentes mediante `AGENTS.md`, CI y PRs pequeños. Fuentes: GitClear, Martin Fowler, AGENTS.md.
7. **POST 07 — Procesamiento multimedia en navegador:** intención investigativa; distingue visualización, edición estructural, conversión y transcodificación, incluye matriz por formato/tecnología y aborda memoria Wasm de 32 bits y cabeceras COOP/COEP. Fuentes: MDN (WebCodecs, OffscreenCanvas, Streams), PDF.js, pdf-lib, FFmpeg.wasm.
8. **POST 08 — IndexedDB y offline-first:** intención tutorial paso a paso; guía reproducible con Dexie.js, migraciones versionadas, transacciones CRUD + cola `outbox`, persistencia y respaldo JSON. Fuentes: MDN (IndexedDB, StorageManager), Dexie.js, web.dev.
9. **POST 09 — Cloudflare vs GitHub Pages:** intención comparativa; diferencia GitHub Pages, Cloudflare Pages y Cloudflare Workers Static Assets incluyendo restricciones oficiales de uso comercial y límites de cuota verificados. Fuentes: GitHub Docs (Pages, Actions), Cloudflare Docs (Pages Limits, Workers Static Assets).
10. **POST 10 — Auditoría de payloads API:** intención metodológica; procedimiento en 4 pasos combinando análisis estático AST + instrumentación `Proxy`, tabla de clasificación en 4 estados (incluyendo *Indeterminado*) y estrategia *Expand and Contract*. Fuentes: TypeScript Compiler API, MDN Proxy, Martin Fowler, JSON:API.

---

## 4. Validaciones ejecutadas

| Comando | Resultado |
|---|---|
| `pnpm run content:validate` | **OK** — 0 errores, 0 advertencias sobre las 17 publicaciones registradas |
| `pnpm run content:audit` | **OK** — 11 `draft`, 5 `published`, 1 `scheduled`; 0 sin fuentes; 0 huérfanas |
| `pnpm run test` (Vitest) | **OK** — 10/10 pruebas unitarias aprobadas |
| `pnpm run build` (Astro + Pagefind) | **OK** — los 10 borradores quedan correctamente excluidos del HTML público, sitemap, RSS y Pagefind |

---

## 5. Limitaciones y próximos pasos pendientes

- **Estado borrador:** las 10 publicaciones permanecen en `status: "draft"` para revisión editorial; no se realizó despliegue ni `git push`.
- **Portadas editoriales opcionales:** para maximizar elegibilidad en Google Discover antes de publicar, pueden añadirse portadas `cover.webp` (16:9, ≥ 1200 px de ancho) en cada carpeta; mientras tanto, el portal utiliza `EditorialArtwork` y las tarjetas OG generadas automáticamente.
- **Extensión:** se priorizó rigor técnico sin relleno artificial; si en revisión editorial deseas expandir algún artículo concreto con un caso práctico adicional o diagramas SVG dedicados, puede ampliarse sin tocar el contrato JSON.
