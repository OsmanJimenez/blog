## El SEO técnico como propiedad de la arquitectura

En un portal editorial bien diseñado, el redactor o agente de contenido no debería preocuparse por construir etiquetas Open Graph, enlaces canónicos ni bloques JSON-LD a mano. Todo debe derivarse automáticamente desde la configuración central y los metadatos validados del artículo.

## Coherencia entre canonical, noindex, robots.txt y sitemap

Uno de los errores más frecuentes en sitios web consiste en bloquear mediante `robots.txt` una URL que tiene `noindex`: si el rastreador no puede descargar la página, tampoco puede leer la directiva `noindex`.

| Tipo de ruta | En sitemap | Robots meta | Bloqueada en robots.txt |
|---|---|---|---|
| Artículo publicado | Sí | `index, follow` | No |
| Categoría con contenido | Sí | `index, follow` | No |
| Página de búsqueda (`/search/`) | No | `noindex, follow` | No |
| Página 404 | No | `noindex, nofollow` | No |

## Datos estructurados fieles al contenido visible

Los bloques JSON-LD deben reflejar exclusivamente información presente en la página:

- `WebSite` en el home editorial.
- `BlogPosting` con autor (`Person`), fechas reales y categoría en cada publicación.
- `BreadcrumbList` sincronizado con la navegación visible.

:::warning
Evita generar fechas de modificación artificiales o valoraciones inexistentes en JSON-LD; los buscadores penalizan la discrepancia entre datos estructurados y contenido visible.
:::
