## Git como plataforma editorial verificable

Operar un portal editorial directamente sobre Git elimina la necesidad de mantener paneles administrativos, bases de datos y sistemas de autenticación. Cada publicación es un directorio autocontenido con `post.json` y `content.md`.

## Controles automáticos antes de producción

Un archivo `AGENTS.md` documenta las reglas para los agentes editoriales, pero la seguridad real recae en las validaciones ejecutadas en CI:

1. **Integridad estructural:** validación de esquemas Zod/JSON Schema y referencias existentes.
2. **Seguridad de contenido:** bloqueo de `<script>`, `<iframe>`, atributos `on*` y rutas fuera del directorio permitido.
3. **Estados editoriales:** exclusión determinista de borradores (`draft`) y artículos futuros (`scheduled`).

```bash title="Validación editorial local"
pnpm content:new --slug mi-nuevo-articulo
pnpm content:validate
pnpm content:audit
```

:::note
La publicación programada se resuelve mediante un workflow diario en GitHub Actions que compara el estado público actual con el último estado desplegado, evitando recompilaciones innecesarias cuando nada ha cambiado.
:::
