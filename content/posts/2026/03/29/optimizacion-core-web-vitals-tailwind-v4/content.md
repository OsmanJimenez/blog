## Tokens semánticos en lugar de colores hardcodeados

Cuando los componentes referencian colores concretos como `#2563EB` directamente en su marcado, cambiar la identidad visual o soportar modo oscuro se vuelve frágil. Con Tailwind CSS 4 y la directiva `@theme`, mapeamos tokens semánticos hacia variables CSS generadas desde `config/theme.json`.

```css title="src/lib/ui/styles/global.css"
@import "tailwindcss";

@theme inline {
  --color-primary: var(--color-primary);
  --color-background: var(--color-background);
  --color-foreground: var(--color-foreground);
  --color-surface: var(--color-surface);
  --color-muted: var(--color-muted);
  --color-border: var(--color-border);
}
```

## Tipografías locales sin latencia de terceros

Servir fuentes variables WOFF2 mediante Fontsource elimina conexiones DNS adicionales a servidores externos, mejora la estabilidad del *Cumulative Layout Shift* (CLS) y garantiza disponibilidad offline en entornos de prueba.

:::tip
Limita la medida de lectura de los párrafos entre 65 y 75 caracteres por línea (`68ch`) y utiliza una altura de línea generosa (`1.72`) para reducir la fatiga visual en artículos largos.
:::
