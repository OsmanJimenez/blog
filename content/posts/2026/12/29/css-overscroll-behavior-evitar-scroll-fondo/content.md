Una página de búsqueda contiene un panel lateral con resultados. El usuario llega al último elemento de la lista y continúa moviendo la rueda del ratón. Aunque el puntero sigue sobre los resultados, la página principal empieza a desplazarse. La posición del buscador cambia y, al cerrar el panel, ya no se ve el contenido que el usuario estaba consultando.

Ese comportamiento se conoce como encadenamiento del desplazamiento, o *scroll chaining*. No siempre es un defecto: en una lista incrustada dentro de un artículo puede ser útil continuar navegando la página cuando la lista llega a su extremo. Pero en una bandeja de mensajes, un panel de filtros o una vista previa independiente, la transferencia del gesto al contenedor padre puede resultar sorprendente.

CSS dispone de una propiedad para expresar la intención sin cancelar los eventos manualmente: `overscroll-behavior`. La clave es aplicarla sobre el elemento que realmente desplaza el contenido. También hay que distinguir esa propiedad de una segunda necesidad diferente: impedir que alguien pueda mover el fondo de un diálogo modal desde cualquier lugar.

Vamos a construir una página de pruebas con dos contenedores anidados. Podrás comparar los tres comportamientos, medir la posición del scroll y verificar que el foco del teclado y los gestos de la aplicación siguen teniendo sentido.

## Qué sucede exactamente en el borde de un scroll

Cada contenedor que admite desplazamiento ofrece un espacio visible y un área de contenido que puede ser más grande. Mientras quede recorrido en la dirección del gesto, el navegador puede desplazar el propio contenedor.

Al llegar al límite, por ejemplo al final de una lista vertical, el navegador puede entregar parte del gesto a otro contenedor de desplazamiento, como su ancestro. También puede mostrar una respuesta visual local, como un efecto de rebote, o ejecutar otra acción que corresponda al agente de usuario. No todos los sistemas de entrada ni plataformas presentan el mismo efecto.

El borrador de [CSS Overscroll Behavior Level 1](https://www.w3.org/TR/css-overscroll-1/) define cómo controlar las acciones que se producen en esos límites. Conviene separar dos clases:

- **Locales:** una indicación visual de que el contenedor no tiene más recorrido.
- **No locales:** continuar desplazando un ancestro u otra acción de navegación o actualización asociada al borde.

La propiedad no aumenta el área desplazable ni cambia por sí sola el tamaño de una lista. Tampoco elimina automáticamente la barra de desplazamiento, ni hace que un elemento se convierta en contenedor. Describe qué se permite cuando se alcanza la frontera de un contenedor que ya existe.

Esta tabla resume las opciones:

| Valor | Cadena a otro contenedor | Respuesta visual local de borde |
| --- | --- | --- |
| `auto` | Se permite | Sigue el comportamiento del navegador |
| `contain` | Se evita en el eje indicado | Puede conservarse |
| `none` | Se evita en el eje indicado | También se suprime |

Para una lista de resultados independiente, comenzar con `overscroll-behavior-y: contain` suele ser una elección proporcionada. Se limita la transferencia vertical sin pedir que desaparezcan todas las señales locales ni afectar de manera innecesaria al eje horizontal. Si la interfaz necesita un comportamiento completamente controlado en el borde, estudia `none` y observa sus consecuencias en los dispositivos objetivo.

No conviene establecer `overscroll-behavior: none` en todos los elementos de una página. Algunas acciones predeterminadas del navegador son útiles y no deben bloquearse sin una necesidad de producto concreta.

## Un laboratorio con dos contenedores de scroll

Crea un documento HTML básico con este contenido:

```html title="panel.html"
<main class="outer" aria-label="Página de consulta">
  <h1>Publicaciones recientes</h1>

  <section
    class="inner"
    tabindex="0"
    aria-label="Resultados encontrados"
  >
    <div class="long-list">
      <p>Resultados de ejemplo</p>
      <p>Registro 1</p>
      <p>Registro 2</p>
      <p>Registro 3</p>
      <p>Final de la lista</p>
    </div>
  </section>

  <div class="rest">
    <p>Contenido de la página principal</p>
  </div>
</main>
```

En una hoja CSS asociada, define tamaños deliberadamente limitados y contenido más largo. Las alturas de esta demostración no son recomendaciones de diseño para una pantalla real; queremos que ambos contenedores tengan un recorrido identificable.

```css title="panel.css"
.outer {
  height: 300px;
  width: min(100%, 480px);
  overflow-y: auto;
  padding: 12px;
  border: 2px solid #3f5d75;
}

.inner {
  height: 150px;
  overflow-y: auto;
  overscroll-behavior-y: auto;
  padding: 8px;
  border: 2px solid #b35b31;
}

.long-list {
  min-height: 600px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.rest {
  min-height: 700px;
}

.inner:focus-visible {
  outline: 3px solid #15559b;
  outline-offset: 2px;
}
```

Desplázate dentro de la lista hasta llegar al final. Mantén el puntero sobre ella y vuelve a utilizar la rueda en la misma dirección. Con el comportamiento predeterminado es posible que el contenedor exterior continúe desplazándose.

Cambia únicamente una declaración:

```css
.inner {
  overscroll-behavior-y: contain;
}
```

Repite desde el principio. Cuando el gesto nace en la lista y llega al límite, el contenedor exterior debería conservar su posición. Si después colocas el puntero directamente sobre la parte exterior y desplazas allí, todavía puedes mover ese contenido. Esa distinción es precisamente la ventaja de la solución: evita encadenar un gesto en un lugar determinado, sin convertir toda la página en una superficie inmóvil.

Un tercer ensayo sustituye `contain` por `none`. En un navegador de escritorio que no dibuja un rebote fácilmente reconocible, puede que las dos variantes se vean igual. En un teléfono con distintos efectos de borde pueden resultar perceptiblemente diferentes. No declares equivalencia completa basándote en un único entorno sin esa respuesta visual.

## Encontrar el elemento que realmente tiene scroll

Un panel suele tener varias capas: su contenedor exterior, un encabezado fijo, una zona flexible y una lista interna. Si se aplica la propiedad al contenedor equivocado, el gesto puede continuar propagándose a pesar de que la declaración aparezca correctamente en el inspector CSS.

En la consola del navegador puedes inspeccionar las dimensiones del elemento seleccionado:

```javascript
const panel = document.querySelector('.inner');

console.table({
  overflowY: getComputedStyle(panel).overflowY,
  clientHeight: panel.clientHeight,
  scrollHeight: panel.scrollHeight,
  scrollTop: panel.scrollTop,
  overscrollY: getComputedStyle(panel).overscrollBehaviorY,
});
```

Un contenedor de 150 píxeles con contenido de 600 píxeles tiene recorrido vertical; el valor de `scrollTop` cambia conforme se navega. Si el elemento creció para alojar todo el contenido, la barra y el gesto podrían pertenecer a otro ancestro. En diseños con Flexbox o Grid, puede ser necesario limitar el tamaño disponible y permitir que el elemento flexible se contraiga mediante una regla como `min-height: 0` o su equivalente lógico.

La diferencia entre `overflow: hidden` y `overflow: clip` también importa. Según el [modelo CSS Overflow](https://www.w3.org/TR/css-overflow-3/), un elemento con overflow recortado mediante `hidden` admite determinados desplazamientos programáticos aunque no ofrezca la interacción habitual de barras. `clip` no crea un contenedor desplazable de la misma manera. Por ello no conviene intercambiar los dos valores sin revisar qué superficie se quiere controlar.

Una lista sin desbordamiento puede estar ya en su frontera, incluso desde el primer gesto. En una UI que cambia de longitud, prueba tanto una lista con cien registros como una con cero o un registro. Si se decide contener los gestos incluso cuando no existe recorrido, puede ser correcto en un panel independiente; si el usuario espera seguir desplazándose por la página, podría convertirse en una zona donde el gesto parece no funcionar.

La propiedad controla el comportamiento de un contenedor; no consiste en cancelar la propagación de los eventos DOM. Esta distinción evita interpretar un evento `wheel` que llega al ancestro como evidencia de que necesariamente se movió el contenido exterior.

## El eje correcto y los componentes horizontales

El shorthand `overscroll-behavior` admite dos valores correspondientes a los ejes horizontal y vertical. Por ejemplo:

```css
.panel-vertical {
  overscroll-behavior: auto contain;
}

.carrusel-horizontal {
  overscroll-behavior-x: contain;
  overscroll-behavior-y: auto;
}
```

En el segundo ejemplo, un carrusel horizontal no debería impedir automáticamente que el usuario siga leyendo verticalmente la página. Es una decisión especialmente importante para gestos diagonales de trackpad o pantalla táctil.

En interfaces con diferentes direcciones de escritura, existen también propiedades lógicas relacionadas con los ejes de bloque y línea. Su compatibilidad puede diferir de la de `overscroll-behavior-x` e `overscroll-behavior-y`; consulta el soporte efectivo en los motores de destino. No todos los componentes que muestran un eje lógico necesitan cambiar el ámbito de los gestos.

El viewport principal merece un tratamiento separado. Determinadas acciones del agente de usuario, como actualizar arrastrando desde el borde superior o navegar horizontalmente mediante gestos, pueden verse afectadas por las políticas de overscroll en el elemento raíz. La aplicación concreta depende del navegador y la plataforma. No deshabilites esas acciones globalmente porque un solo componente necesitaba aislamiento.

Los iframes constituyen otra frontera: un elemento iframe no es por sí mismo el contenedor que desplaza el contenido de su documento. Para configurar el comportamiento interno, debes aplicar CSS al documento que contiene el scroll, siempre que puedas controlarlo legítimamente. Si es un documento externo cuyo código no controlas, tu hoja de estilo no configura libremente sus elementos internos.

## Contención frente a bloqueo de fondo en un diálogo

Los componentes modales requieren resolver más de una pregunta. ¿Puede continuar el gesto de scroll desde el interior? ¿El contenido que queda detrás puede recibir interacción o foco? ¿Qué sucede si se intenta mover directamente el fondo? `overscroll-behavior` no responde a todas.

Una ruta razonable utiliza el elemento nativo `dialog` y abre el diálogo mediante `showModal()`. El estándar HTML define el modo modal y el estado inerte de las partes de documento que quedan fuera del diálogo. Esto aporta una base para gestionar interacción y foco, pero no elimina la necesidad de comprobar el desplazamiento del viewport en cada entorno.

La zona de contenido puede declarar:

```css
dialog {
  max-block-size: min(85dvh, 42rem);
}

.dialog-content {
  max-block-size: 60dvh;
  overflow: auto;
  overscroll-behavior-y: contain;
}
```

Si el producto exige además que el viewport principal conserve su posición mientras cualquier diálogo esté abierto, hay que coordinar una política de bloqueo al abrir y restauración al cerrar. Suele incluir una restricción del overflow sobre el contenedor que desplaza la página. Un bloqueo improvisado sobre el body puede no afectar al verdadero scroll raíz o producir un salto cuando cambia la barra vertical. Guarda el estado previo, considera diálogos anidados y restaura la posición aun si la vista se desmonta por navegación.

La [guía de scrollbar-gutter](/posts/css-scrollbar-gutter-estabilizar-ancho/) explica cómo estabilizar la reserva de ancho de una barra de desplazamiento convencional. Es un problema relacionado, no una solución al encadenamiento del gesto. Nuestra [comparación de popover y dialog](/posts/html-popover-vs-dialog/) también ayuda a decidir si el componente necesita semántica modal.

## Una prueba con una rueda que realmente desplaza

Una prueba que asigna `scrollTop` directamente no verifica la acción de borde. Puede preparar el escenario colocando la lista al final, pero todavía debe provocar el gesto que el navegador interpreta. Playwright dispone de una API para introducir eventos de rueda en las coordenadas correspondientes.

El siguiente test utiliza un documento local sintético. Ejecútalo con Playwright y sus navegadores disponibles. Comprueba que el documento presenta un contenedor desplazable antes de empezar. Las tres variantes crean una página nueva, para evitar que el estado o la secuencia de gestos de la primera afecten a la segunda.

```javascript title="overscroll.mjs"
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch();

try {
  for (const value of ['auto', 'contain', 'none']) {
    const page = await browser.newPage({ viewport: {
      width: 800, height: 600,
    }});
    await page.setContent(`
      <style>
        #outer { width: 400px; height: 300px; overflow-y: auto; }
        #inner { width: 320px; height: 150px; overflow-y: auto;
                 overscroll-behavior-y: ${value}; }
        .long { height: 600px; }
        .rest { height: 700px; }
      </style>
      <main id="outer">
        <section id="inner"><div class="long"></div></section>
        <div class="rest"></div>
      </main>
    `);

    const panel = page.locator('#inner');
    await panel.evaluate(el => {
      if (el.scrollHeight <= el.clientHeight) {
        throw new Error('No hay recorrido interno');
      }
      el.scrollTop = el.scrollHeight - el.clientHeight;
    });

    const box = await panel.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 30, box.y + 50);
    await page.mouse.wheel(0, 200);

    // La entrega del evento no implica scroll completado.
    if (value === 'auto') {
      await page.waitForFunction(() =>
        document.querySelector('#outer').scrollTop > 0
      );
    } else {
      await page.waitForTimeout(400);
    }

    const moved = await page.locator('#outer')
      .evaluate(el => el.scrollTop > 0);
    assert.equal(moved, value === 'auto');
    console.log(value, moved);
    await page.close();
  }
} finally {
  await browser.close();
}
```

**Resultado comprobado:** el 29 de diciembre de 2026 ejecutamos este documento sintético (sin navegación externa) con Node.js 24.24.0, Playwright 1.66.0 y Chromium headless 158.0.8127.0, usando el binario distribuido por `@sparticuz/chromium@158.0.1`. Los tres casos superaron sus aserciones: `auto true`, `contain false` y `none false`. El script original usa la distribución estándar de Playwright; en el laboratorio solo sustituimos la ruta del ejecutable de Chromium. Los 400 milisegundos constituyen una ventana práctica de observación para un test sintético, no una prueba matemática de que nunca se moverá el ancestro. Deben ajustarse si la plataforma introduce desplazamiento animado. No se está validando la animación de borde, el comportamiento físico de un gesto táctil, ni todos los motores web.

Complementa esta prueba con navegación real de teclado, gestos en pantalla táctil, zoom, listas cortas, paneles anidados y mecanismos de cierre de diálogos. La propiedad `tabindex="0"` del ejemplo permite enfocar una zona con contenido desplazable; en un componente real debe revisarse la experiencia de teclado y el orden de foco con tecnologías de asistencia.

La mejor solución no consiste en interceptar todos los desplazamientos de la página. Declara el contenedor que debe actuar como frontera, limita solo el eje que corresponde y verifica el cambio sobre la posición real del scroll. Si un diálogo requiere bloquear el fondo, trata esa decisión como otro requisito de la interfaz. Así se conserva la navegación normal fuera del componente y se evita que el usuario pierda su posición al llegar al extremo de una lista.

