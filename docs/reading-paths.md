# Rutas de aprendizaje

Una ruta es una secuencia editorial de artículos originales que desarrolla un objetivo concreto. No sustituye las categorías, etiquetas, formatos ni el archivo cronológico. Tampoco es una clasificación por popularidad: el sitio no dispone de métricas públicas de lectura.

- Fuente única: `config/reading-paths.json`. Cada etapa referencia el slug existente del artículo; títulos, descripciones, formatos y minutos de lectura se leen del servicio editorial.
- El orden de las etapas responde a una progresión de conceptos a aplicación, no a la fecha de publicación. Los temas de las rutas describen el recorrido: no son nuevas etiquetas ni categorías.
- Añade una ruta solo cuando exista un objetivo y al menos tres artículos públicos, indexables y con URL canónica propia. Verifica cada etapa y evita reiterar una publicación dentro de la misma ruta.
- Si una referencia deja de ser pública o indexable, el recorrido completo se retira hasta que se corrija la selección. No se crean enlaces a borradores o artículos futuros.
- El índice y los detalles estáticos usan `CollectionPage` y `ItemList`, con rutas, canonical y sitemap normales de Astro; el artículo mantiene su URL y metadatos originales.
- `llms.txt` enlaza el índice y las rutas resueltas. Pagefind sigue indexando los cuerpos originales de los artículos; no se duplican.
- Las pruebas verifican el orden, suma de tiempos, disponibilidad de referencias y navegación entre lecturas. La nueva ruta debe pasar los mismos controles y CI antes de publicar.
