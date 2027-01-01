# Descubrimiento editorial

El explorador /explorar/ complementa, no reemplaza, las categorías, etiquetas, archivo de artículos y rutas de aprendizaje previas.

- **Área de interés:** une etiquetas que ya existen en el catálogo por su identificador estable (tagIds, no slug de URL). Una publicación puede participar en más de un área. No hay puntuación de popularidad, asignaciones por IA ni reclasificación automática de contenidos anteriores.
- **Selección para empezar:** los enlaces de `config/discovery-hubs.json` son slugs de publicaciones existentes cuya etiqueta coincide con el área. Se muestran solo si siguen siendo públicas e indexables. Las lecturas seleccionadas se excluyen del archivo de ese centro para que no se repitan.
- **Formato editorial:** se usa exclusivamente el campo `type` y las etiquetas de tipo del modelo de dominio. No se inventan tipos (p. ej. “referencia” si no existe el dato). Con menos de tres lecturas indexables por tipo, se enlazan directamente los artículos en el índice, sin generar una página de archivo vacía o delgada.
- **Rutas:** las rutas ordenadas de /rutas/ permanecen como objetivos de aprendizaje distintos del descubrimiento temático. Las áreas enlazan las rutas existentes y completas que les corresponden.
- **Archivo:** los artículos restantes se ordenan por la fecha declarada en la publicación, con paginación estática. No se muestran borradores, futuros, páginas noindex ni canonical externo. La navegación usa enlaces normales, por tanto funciona sin JavaScript.
- **SEO:** las páginas públicas se generan en la misma compilación estática, con canonical propio, H1 y CollectionPage/ItemList con enlaces visibles. Se incluyen en el sitemap automático y en llms.txt las entradas principales. Esto facilita descubrimiento y lectura; no garantiza indexación ni respuestas de asistentes.

Para crear una nueva área, revisa los datos reales disponibles, elige al menos dos etiquetas existentes, comprueba que tengan contenido suficiente, escribe una descripción y un objetivo específicos, y elige publicaciones existentes que coincidan. Las nuevas publicaciones llegan al área y al formato correspondiente sin cambios de código siempre que cumplan las reglas de publicación e indexación.
