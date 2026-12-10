## Por qué importa la separación de capas en un sitio estático

Cuando un portal editorial crece de diez a cientos o miles de publicaciones, el acoplamiento entre archivos Markdown, metadatos repetidos y componentes visuales suele convertirse en el principal cuello de botella de mantenimiento.

Separar el código en **Domain**, **Application**, **Infrastructure** y **Presentation** permite que las reglas editoriales —como la visibilidad de borradores, la publicación programada o el cálculo de artículos relacionados— permanezcan completamente independientes del framework web.

:::tip
Aplica arquitectura hexagonal de forma pragmática: introduce interfaces solo cuando exista una frontera real entre dominio e infraestructura, y evita crear capas vacías sin consumidores.
:::

## Contrato normalizado: JSON describe, Markdown comunica

En lugar de duplicar datos de autores, categorías y etiquetas dentro del Front Matter de cada artículo, cada entidad vive en un único archivo JSON validado con Zod.

```typescript title="src/domain/publication-rules.ts"
export function isPostPublic(
  post: { status: string; publishedAt: string | null },
  referenceDate: Date = new Date()
): boolean {
  if (post.status === "draft" || post.status === "archived") return false;
  if (!post.publishedAt) return false;
  return Date.parse(post.publishedAt) <= referenceDate.getTime();
}
```

### Comparativa frente al Front Matter tradicional

| Aspecto | Front Matter tradicional | JSON normalizado + Markdown |
|---|---|---|
| Fuente única de verdad | Propenso a duplicar autores y categorías | Entidades referenciadas por ruta relativa |
| Validación por agentes IA | Mezcla sintaxis YAML y texto editorial | Contratos estrictos con JSON Schema y Zod |
| Rendimiento en listados | Requiere parsear encabezados de cada `.md` | Índice en memoria construido una sola vez |

## Reglas de dependencias

1. **Domain** no importa nada de Astro, Node.js ni Tailwind CSS.
2. **Application** orquesta consultas, filtros, paginación y relaciones apoyándose en contratos.
3. **Infrastructure** lee archivos, valida esquemas, resuelve rutas de forma segura y procesa Markdown.
4. **Presentation** recibe modelos tipados listos para renderizar HTML estático.

:::note
Un cambio en el archivo JSON de un autor actualiza automáticamente todas sus publicaciones en el siguiente build, sin tocar un solo artículo.
:::

## Lista de verificación antes de publicar

- [x] Esquemas generados desde una única fuente Zod.
- [x] Resolución de rutas protegida contra *path traversal*.
- [x] Sanitización HTML antes del resaltado de sintaxis.
- [x] Pruebas unitarias sobre reglas de visibilidad y fechas.
