## El problema de buscar en sitios estáticos

Las soluciones basadas en enviar un archivo JSON con todos los artículos al navegador degradan rápidamente el rendimiento cuando el portal supera unas pocas decenas de publicaciones. Por otro lado, mantener un motor de búsqueda externo añade costos fijos y complejidad operativa.

**Pagefind** resuelve este dilema dividiendo el índice estático en fragmentos binarios pequeños que el navegador descarga bajo demanda únicamente cuando el lector abre el buscador.

## Etiquetado semántico del HTML generado

Pagefind inspecciona el HTML final producido en `dist/`. Mediante atributos `data-pagefind-*` controlamos con precisión qué contenido se indexa y qué elementos de interfaz deben ignorarse:

```html title="ArticlePage.astro"
<article data-pagefind-body>
  <span data-pagefind-filter="category">Infraestructura</span>
  <span data-pagefind-filter="author">Equipo Editorial</span>
  <time data-pagefind-sort="date:2026-04-06T11:30:00-05:00">6 de abril de 2026</time>
  <h1 data-pagefind-meta="title">Búsqueda estática con Pagefind</h1>
</article>
```

:::info
Configurar `data-pagefind-ignore` en headers, footers, tablas de contenido y páginas legales evita ruido en los resultados y reduce el tamaño del índice.
:::

## Separación entre SEO externo e índice interno

Es importante no mezclar `noindex` (destinado a buscadores como Google) con la indexación interna de Pagefind:

- Una página de búsqueda (`/search/`) debe llevar `<meta name="robots" content="noindex, follow">` y no tener `data-pagefind-body`.
- Los borradores y publicaciones futuras directamente no se generan en `dist/`, garantizando su ausencia tanto en el sitemap como en Pagefind.

## Carga diferida y rendimiento

El módulo `/pagefind/pagefind.js` solo se importa cuando el usuario interactúa con el diálogo rápido (`Ctrl/Cmd + K`) o visita la página `/search/`. Así, la lectura normal de cualquier artículo no descarga ni un solo kilobyte del buscador.
