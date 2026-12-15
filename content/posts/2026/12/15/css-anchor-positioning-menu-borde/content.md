Un panel de acciones junto al botón «Más» debería abrir debajo cuando hay espacio y encima cuando la fila queda cerca del borde inferior. Si además queda a la derecha, cambiar solo de eje vertical puede no resolver el problema. CSS Anchor Positioning permite declarar una ubicación preferida y alternativas ordenadas con `position-try-fallbacks`, sin escribir la detección de colisiones para este caso.

La comprobación importante no es solo que el rectángulo siga dentro de la pantalla. En un laboratorio de Chromium 158.0.8127.0, un panel sin alternativas seguía completamente visible en la esquina inferior derecha, pero tapaba el botón. Con la lista de alternativas terminó arriba y alineado al otro extremo del botón. Se verificaron coordenadas de una página sintética; no se verificó compatibilidad de otros motores, comportamiento de teclado ni un componente de producción.

## Declara primero dónde quieres que aparezca

Usa `anchor-name` en el botón, `position-anchor` en el panel y una posición fuera del flujo en este último. El valor `block-end span-inline-end` coloca el panel después del botón en el eje de bloque y deja que se extienda hacia el final del eje en línea, partiendo del comienzo del ancla. En escritura horizontal de izquierda a derecha, eso se traduce en debajo y con el borde izquierdo en el comienzo del botón. Los ejes lógicos importan si la interfaz también se presenta de derecha a izquierda: no sustituyas por «derecha» una decisión de alineación que en realidad depende del sentido de escritura.

En el ejemplo, el panel es texto siempre visible. No es un menú navegable ni enseña a abrir o cerrar un popover. Sirve para aislar la geometría de la interacción:

```html
<button class="trigger">Más</button>
<div class="panel">Acciones de ejemplo</div>

<style>
.trigger { anchor-name: --acciones; }
.panel {
  box-sizing: border-box;
  inline-size: 150px;
  block-size: 90px;
}
@supports (anchor-name: --acciones) and
          (position-anchor: --acciones) and
          (position-area: block-end span-inline-end) and
          (position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline) {
  .panel {
    position: fixed;
    inset: auto;
    margin: 0;
    position-anchor: --acciones;
    position-area: block-end span-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}
</style>
```

Fuera del bloque de detección el panel permanece en el flujo normal. Eso es deliberado: si el navegador no entiende el conjunto, no se queda con un elemento fijo que ya no sabe a qué botón seguir. En una interfaz existente, «degradar al flujo» debe ser una decisión explícita del diseño y de la interacción; no basta con quitar una regla si la capa base aún tiene offsets, visibilidad o reglas absolutas que dejan el contenido fuera de alcance. `@supports` comprueba que el navegador acepte las declaraciones. No comprueba por sí solo que el árbol real produzca el resultado deseado.

No uses el mismo nombre global a ciegas en una tabla repetida. Si varias filas declaran `--acciones`, hay que diseñar la asociación en el árbol: asigna identificadores CSS distintos por instancia o comprueba el alcance de anclas que usarás y su soporte. En tu prueba incluye dos botones simultáneos. Una captura de un único botón no descubre que, al abrir el menú de la primera fila, se eligió el ancla de la última.

## La coma importa tanto como el orden

El navegador intenta la posición base y, si necesita alternativas, prueba las opciones de la lista. Aquí hay tres:

1. `flip-block`: prueba al otro lado en bloque. El caso común es pasar de debajo a encima.
2. `flip-inline`: invierte el lado en línea, sin invertir el de bloque en esa opción.
3. `flip-block flip-inline`: invierte los dos ejes dentro del mismo intento.

Las opciones separadas por comas no se acumulan. Si dejas solo `flip-block, flip-inline`, no has pedido la inversión simultánea. En la esquina suelen hacer falta las dos correcciones. Si lo que más importa es que el panel aparezca debajo, quizá tenga sentido preferir la alternativa en línea antes que la de bloque; prueba la zona central, el borde inferior y la intersección de ambos para evaluar el orden.

Estas tácticas invierten la ubicación relacionada con el ancla. No reordenan el contenido ni cambian automáticamente el texto que anuncia la interfaz. Si el aspecto visual incluye una flecha, una sombra direccional o un borde pensado para «debajo», no des por sentado que esas decisiones seguirán el cambio. Una decoración simétrica suele ser más fácil de mantener. Si la flecha de verdad comunica de qué control proviene el panel, verifica su posición con cada variante y evita una indicación que apunte al lado equivocado.

## Laboratorio: compara rectángulos, no capturas

Para reproducir la comprobación, usa el ejemplo anterior en un viewport de 360 × 640 píxeles CSS y agrega estas reglas al botón. Vuélvelo a colocar en cada posición de la tabla sin redimensionar el panel:

```css
.trigger {
  position: fixed;
  left: 36px;
  top: 32px;
  width: 48px;
  height: 32px;
}
```

El laboratorio fijó explícitamente el tamaño y la posición. Leyó el rectángulo renderizado después de aplicar cada combinación. Si lo haces desde la consola, esta función comprueba tanto los límites del viewport de prueba como una intersección de área positiva; compartir un borde no cuenta como tapar:

```js
function revisar() {
  const a = document.querySelector('.trigger').getBoundingClientRect();
  const p = document.querySelector('.panel').getBoundingClientRect();
  const dentro = p.left >= 0 && p.top >= 0 &&
    p.right <= innerWidth && p.bottom <= innerHeight;
  const tapa = p.left < a.right && p.right > a.left &&
    p.top < a.bottom && p.bottom > a.top;
  return { x: p.x, y: p.y, dentro, tapa };
}
```

| Botón: izquierda, arriba | Alternativas | Panel: x, y | Lectura |
| --- | --- | --- | --- |
| 36, 32 | Lista completa | 36, 64 | Base: debajo del botón. |
| 36, 590 | Lista completa | 36, 500 | Inversión de bloque: encima. |
| 295, 590 | Lista completa | 193, 500 | Inversión de ambos ejes: encima, con alineación al final. |
| 295, 590 | `none` | 210, 550 | Está dentro del viewport, pero tapa el botón. |

En la tercera fila, el borde derecho del panel es `193 + 150 = 343`, justo el borde final del botón, y su parte inferior queda en `500 + 90 = 590`, pegada a la parte superior del botón. En el control sin alternativas, el panel ocupa y=550–640 mientras el botón ocupa y=590–622; también se superponen en x. Es un contraejemplo concreto a «si no se recorta, todo está bien». Esas coordenadas describen Chromium con estas reglas y tamaños, no una regla universal para todos los controles.

En una prueba con Playwright puedes comparar la relación geométrica en lugar de clavar cada píxel: el caso central empieza al final del ancla; el inferior termina antes de que empiece el ancla; el de la esquina se mantiene visible y no se cruza. Si agregas un margen o cambia la tipografía, las coordenadas absolutas pueden cambiar legítimamente. La relación entre ambos bordes y el hecho de poder seguir usando el botón deberían mantenerse. Si la escena real usa fuentes web o contenido que llega tarde, comprueba después de que terminen de cargar, no solo en el primer fotograma.

## Cuándo cambiar de lado no basta

Un panel de 90 píxeles es fácil de colocar; una lista con 20 resultados puede ser más alta que el espacio que tiene por cualquiera de los lados. Ninguna cantidad de inversiones arregla un panel que no puede caber. Define un límite de tamaño y un comportamiento de desbordamiento, o cambia a un patrón de pantalla completa si de otro modo el usuario quedaría obligado a operar en un rectángulo minúsculo. Si se opta por scroll interno, comprueba que el foco pueda llegar a la última acción y que el desplazamiento no dependa solo del ratón.

También cambia el diagnóstico cuando el elemento está dentro de una zona de scroll o de un ancestro que establece un bloque contenedor. La caja contra la que se evalúa el espacio no tiene por qué coincidir con la ventana del laboratorio. Dibuja temporalmente los contornos del panel, del ancla y del contenedor para entender dónde ocurre el ajuste. Verifica el desplazamiento de la página y el desplazamiento de un panel interno por separado. En móvil, añade una prueba con teclado en pantalla y un caso donde la etiqueta o la lista crezca al ampliar el texto. El laboratorio no midió esos escenarios.

Una alternativa explícita con `@position-try` vale la pena cuando no quieres invertir una posición tal cual. Por ejemplo, tu diseño quizá acepte arriba con una alineación distinta o un tamaño diferente, pero no a la izquierda de toda la fila. Usa una regla nombrada para expresar lo que realmente quieres que cambie, según las propiedades permitidas por la especificación. Si cada etapa necesita un conjunto grande de excepciones, o el producto exige una política uniforme en navegadores incompatibles, un motor de posicionamiento mantenido puede ser más fácil de probar que acoplar offsets manuales a eventos de scroll y resize. El costo es sumar código y responsabilidades. En cambio, un panel de dos líneas que puede quedarse junto al botón en el flujo no necesita ni biblioteca ni giro automático.

## Geometría y apertura son decisiones distintas

Una relación de anclaje no decide cómo se abre el panel, qué pasa al pulsar Escape ni qué elemento recupera el foco. Tampoco garantiza que el panel se muestre por encima de cualquier otra capa o escape de un recorte. Decide el mecanismo de apertura y su semántica aparte: puedes posicionar la superficie de un popover con una regla de anclaje, pero el motivo para elegir popover o dialog sigue siendo el comportamiento de la interacción. La [comparación de popover y dialog](/posts/html-popover-vs-dialog/) desarrolla esa otra decisión.

Antes de reemplazar la implementación, toma una fila de tu interfaz, no diez. Comprueba el caso normal, el borde inferior, la esquina, un texto largo y dos instancias a la vez. Inspecciona qué se desplaza cuando el usuario rueda o toca la pantalla y revisa qué ocurre con el teclado si el panel es interactivo. Prueba además la ruta sin CSS de anclaje: si el operador no puede llegar al contenido ni volver al botón, que la variante avanzada se vea bien no compensa el fallo. La meta es que el panel conserve una relación visual con el control y permanezca utilizable, no solo que su rectángulo figure dentro del viewport.

La [especificación de CSS Anchor Positioning](https://drafts.csswg.org/css-anchor-position-1/) define los ejes y las tácticas. La [guía de Chrome para desarrolladores](https://developer.chrome.com/docs/css-ui/anchor-positioning-api?hl=es-419) muestra la relación entre geometría y alternativas. Para publicar un componente no sustituyas los criterios de compatibilidad de tu aplicación por la versión usada en este laboratorio.
