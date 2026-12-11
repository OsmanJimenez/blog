Muchos equipos comienzan una librería de componentes con la intención de acelerar el desarrollo y unificar la interfaz, pero al cabo de un año descubren el efecto contrario: cada pantalla nueva requiere *hacks* con `!important`, las actualizaciones rompen vistas en producción y el componente `Modal` acumula treinta propiedades booleanas que nadie se atreve a eliminar.

El problema rara vez es la tecnología elegida. Casi siempre surge de **diseñar componentes alrededor de casos particulares en lugar de primitivas componibles**, y de tratar una librería visual como un paquete congelado en vez de un producto con contratos explícitos.

## Librería de componentes, Design System y framework visual

Clarificar la frontera entre estos tres conceptos evita sobredimensionar el alcance desde el primer día:

- **Framework visual / CSS** (como Tailwind CSS o Bootstrap): provee utilidades o estilos base genéricos, sin conocimiento de tu marca ni de tus reglas de producto.
- **Librería de componentes:** implementación en código de piezas reutilizables (`Button`, `Dialog`, `Input`, `Badge`, `Tabs`) con API pública, estados y accesibilidad verificada.
- **Design System:** engloba la librería de componentes más los principios de diseño, tokens visuales, pautas de accesibilidad, tono editorial, documentación de uso y gobierno entre diseño e ingeniería.

No necesitas construir un Design System corporativo completo para aprovechar una librería interna bien estructurada. Puedes empezar con un conjunto pequeño de tokens y ocho primitivas reales que ya tengan consumidores.

## Design tokens: dos niveles son suficientes al inicio

Un error frecuente consiste en hardcodear valores hexadecimales o crear trescientas variables crípticas desde el día uno. Una arquitectura limpia separa **tokens primitivos** (o de paleta) de **tokens semánticos** (qué papel cumple cada valor en la interfaz):

```css title="src/lib/ui/tokens/theme.css"
:root {
  /* Tokens semánticos (modo claro) */
  --color-background: #f5f6fa;
  --color-surface: #ffffff;
  --color-foreground: #151922;
  --color-muted: #555e73;
  --color-border: #e3e7f2;
  --color-primary: #2f50e5;
  --color-primary-foreground: #ffffff;
  --radius-base: 0.75rem;
}

html.dark {
  --color-background: #101217;
  --color-surface: #191d26;
  --color-foreground: #f4f6fa;
  --color-muted: #9ca6bd;
  --color-border: #262d3d;
  --color-primary: #8296ff;
  --color-primary-foreground: #101217;
}
```

Cuando todos los componentes consumen exclusivamente tokens semánticos (`var(--color-surface)`, `var(--color-primary)`), cambiar el tema claro/oscuro o ajustar la identidad visual del producto no obliga a editar ningún componente.

## Primitivas frente a componentes compuestos

Mantén separadas dos categorías de piezas:

1. **Primitivas (librería interna genérica):** `Button`, `Card`, `Dialog`, `Input`, `Select`, `Badge`, `Breadcrumbs`, `Pagination`. **No deben conocer el dominio del negocio** (ni usuarios, ni facturas, ni artículos).
2. **Componentes de dominio (*feature components*):** `PostCard`, `CheckoutSummary`, `AuthorProfile`. Componen primitivas y reciben datos tipados del negocio.

En cuanto una primitiva empieza a importar modelos de negocio (`Post`, `Invoice`), deja de ser reutilizable y acopla el sistema visual al ciclo de cambios del dominio.

## Composición antes que explosión de props

El camino más rápido hacia un componente inmanejable es añadir una propiedad por cada variación visual solicitada:

```tsx title="Antipatrón: API rígida y monolítica"
<Card
  title="Resumen"
  subtitle="Últimos 7 días"
  showBadge={true}
  badgeText="Nuevo"
  hasFooterDivider={true}
  primaryActionLabel="Guardar"
  onPrimaryAction={handleSave}
/>
```

En cambio, la **composición mediante slots o subcomponentes** mantiene una API mínima, predecible y extensible sin romper compatibilidad:

```html title="Patrón recomendado: composición explícita"
<Card>
  <CardHeader>
    <h2>Resumen</h2>
    <Badge variant="primary">Nuevo</Badge>
  </CardHeader>
  <CardBody>
    <p>Contenido principal del bloque.</p>
  </CardBody>
  <CardFooter>
    <Button variant="primary">Guardar</Button>
  </CardFooter>
</Card>
```

## Variantes, estados y accesibilidad como contrato

Todo componente interactivo debe diseñarse pensando en su ciclo completo de estados:

- `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading` y `error` (cuando aplique).
- **Accesibilidad desde la base, no como parche final:** sigue los patrones del *W3C WAI-ARIA Authoring Practices Guide (APG)*. Un diálogo debe gestionar foco, cerrar con `Escape` y restaurar el foco al disparador; un menú desplegable debe exponer `aria-expanded`, `aria-haspopup` y navegación por teclado; el contraste de colores debe cumplir al menos WCAG 2.2 AA (`4.5:1` en texto normal, `3:1` en texto grande y controles).

:::tip
Prioriza los elementos nativos de HTML (`<button>`, `<a href>`, `<dialog>`, `<details>`) antes de reimplementar desde cero comportamiento de teclado y lectores de pantalla sobre `<div>` genéricos.
:::

## Estructura de proyecto mantenible

```text
src/lib/ui/
├── tokens/          # Definición y validación de tokens CSS
├── styles/          # Estilos globales base y utilidades de superficie
├── utilities/       # Helpers pequeños (ej. fusión de clases cn)
└── components/      # Primitivas autocontenidas sin lógica de dominio
    ├── Button.astro
    ├── Badge.astro
    ├── Card.astro
    ├── Dialog.astro
    └── ThemeToggle.astro
```

## Dependencias externas, documentación y versionado

- **Evalúa bien las dependencias headless:** construir desde cero un *date picker*, un *combobox* virtualizado o un *tooltip* con posicionamiento dinámico es propenso a errores sutiles de accesibilidad. Apoyarse en primitivas *headless* mantenidas (o código copiado y propio estilo Starwind UI / Radix) suele ser más sensato que reinventar interacciones complejas, siempre encapsulando su uso detrás de tu API interna.
- **Documentación viva cerca del código:** antes de mantener una infraestructura pesada de Storybook cuando el equipo es pequeño, un *playground* interno de desarrollo (excluido de producción) permite validar variantes, estados y contraste real en segundos.
- **Versionado semántico real:** si distribuyes la librería entre múltiples repositorios, respeta SemVer (`MAJOR.MINOR.PATCH`). Eliminar una variante o cambiar el comportamiento de una prop es un cambio *breaking* y exige guía de migración.
- **Adopción incremental:** no congeles el producto tres meses para migrar todas las pantallas a la librería nueva. Introduce primero los tokens globales, luego las primitivas de mayor uso (`Button`, `Input`, `Dialog`) y reemplaza pantallas progresivamente al tocarlas por trabajo real de negocio.

Una librería de componentes saludable se nota por lo que **no** necesitas hacer: puedes construir una interfaz nueva combinando pocas primitivas claras, cambiar el tema global desde un solo archivo y actualizar una mejora de accesibilidad una única vez para beneficiar a todo el producto.
