Un índice lateral tiene `position: sticky` y `top: 8px`, pero se mueve junto con la página. El estilo calculado confirma que ambas reglas se aplican. ¿Por qué no se mantiene visible?

Antes de subir su `z-index`, hay que resolver tres preguntas: ¿qué contenedor proporciona la referencia del desplazamiento?, ¿qué borde limita el recorrido del elemento?, y ¿cuánto espacio deja el diseño para que ese elemento pueda moverse? Los problemas de sticky suelen aparecer cuando las respuestas a esas preguntas dejan de ser las esperadas tras introducir un contenedor de scroll o cambiar un layout a Flexbox o Grid.

Esta guía presenta once pruebas geométricas con Chromium 158.0.8127.0. Se reprodujeron versiones que funcionan, otras que no se fijan respecto al panel visible y una que deja de hacerlo al alcanzar el final de su sección. Las explicaciones sobre accesibilidad y adaptación a otros tamaños incluyen propuestas de prueba adicionales; no se verificaron físicamente en móviles ni en otros motores.

## Las dos referencias que debes localizar

El posicionamiento sticky conserva la participación de la caja en el flujo normal del documento. Cuando el desplazamiento empuja un borde fuera del área de referencia modificada por el inset, el algoritmo puede desplazar visualmente la caja, siempre que siga dentro de su bloque contenedor.

Eso introduce dos referencias diferentes:

- El **scrollport** es la región visible de un contenedor que administra desplazamiento. El inset, como `top: 8px`, se interpreta respecto del scrollport del ancestro correspondiente.
- El **bloque contenedor** limita la posición de la caja sticky. Así, el encabezado de una sección puede permanecer visible mientras lees esa sección, pero no necesariamente cuando pasas a la siguiente.

En un documento sencillo las dos referencias pueden parecer equivalentes porque el bloque contenedor ocupa gran parte de la página y el desplazamiento corresponde al documento. Basta con introducir un panel intermedio para que diverjan.

Considera el siguiente componente:

```css
.sidebar {
  position: sticky;
  inset-block-start: 8px;
}
```

En escritura horizontal, el inset lógico `inset-block-start` equivale a un desplazamiento desde la parte superior. Se ha elegido esa variante para expresar cuál es el borde de inicio del eje de bloque, incluso si el componente cambia su modo de escritura. No necesitas declarar ambos lados de ese eje. Si los dos insets relevantes son `auto`, no has proporcionado un umbral para el comportamiento sticky en esa dirección.

El elemento tampoco se vuelve automáticamente fijo al entrar en pantalla: si su posición normal todavía está a 60 píxeles de la parte superior y el inset vale 8, sigue a 60. Al desplazarte 52 píxeles llega al umbral. A partir de ahí puede permanecer a 8 hasta que una restricción de su bloque contenedor impida mantener esa posición.

## El overflow oculto del ancestro

Imagina que una aplicación tiene dos paneles: uno exterior con barra de desplazamiento vertical y otro interior que contiene el índice junto al contenido. Para eliminar un desbordamiento horizontal accidental se añade:

```css
.section {
  overflow-x: hidden;
}
```

El índice empieza a salir de la zona visible aunque el panel exterior siga siendo el único que el usuario desplaza. Esta regla cambia algo más que el recorte horizontal. Cuando un eje usa un valor de overflow que no es `visible` ni `clip`, el valor `visible` del otro eje puede calcularse como `auto`. En este caso, el par calculado pasa a ser `hidden / auto`.

Por tanto, el contenedor intermedio puede convertirse en la referencia de sticky aunque no tenga un recorrido vertical útil. El panel exterior se mueve y arrastra la caja interior completa; el índice sigue la referencia interna y no el borde del panel exterior que observabas. Incluso `overflow: hidden` puede crear un contenedor de scroll, porque no impide todos los desplazamientos mediante código, aunque no ofrezca una barra de desplazamiento al usuario.

En el laboratorio vimos que la caja con inset de 8 quedó a −82 píxeles del borde exterior al desplazar ese panel 150 píxeles. El contenedor intermedio todavía tenía `scrollTop: 0`: el índice estaba a 8 píxeles de una referencia cuya posición se había desplazado a −90. No se había perdido el inset; se estaba aplicando en otro sistema de coordenadas.

Si solamente necesitas recortar un exceso horizontal, podrías preferir:

```css
.section {
  overflow-x: clip;
  overflow-y: visible;
}
```

Aquí no se crea un nuevo contenedor de desplazamiento por ese recorte, y en la prueba sticky volvió a tomar como referencia el panel exterior. Pero `clip` no es un reemplazo universal de `hidden`: impide también desplazar el contenido recortado mediante código y, por sí mismo, no establece un nuevo contexto de formato. Si dependías de esa última característica, evalúa una regla adicional como `display: flow-root` en un diseño de bloques. Si dependías de recuperar el contenido mediante scroll, conserva un contenedor desplazable y reestructura la ubicación del sticky.

Comprueba ambos ejes de overflow, no solamente la declaración que crees que afecta a la vertical. Un valor `clip` combinado con otro eje que establece scroll también puede computarse de forma distinta. La corrección depende del conjunto de reglas.

## El padre puede impedir el recorrido aunque no tenga overflow

Otra situación habitual es una barra lateral envuelta en un componente cuya altura solamente coincide con la barra. El documento tiene suficiente contenido para desplazarse, pero todo ese contenido se encuentra fuera del bloque contenedor inmediato del elemento que se desea mantener visible.

En ese caso, quitar `overflow` no basta. Supón que el índice tiene 40 píxeles de alto, y su contenedor también 40. No hay recorrido interno para que el primero pueda desplazarse sin salir del segundo. En nuestra prueba, cuando el panel exterior avanzó 150 píxeles, la caja se quedó a −90, no en el inset de 8, aunque los dos ejes de overflow del contenedor inmediato tenían valor `visible`.

Una solución consiste en seleccionar un bloque contenedor que abarque el contenido asociado al índice: por ejemplo, una región que contenga tanto la tabla de contenidos como el artículo. Si esa región es deliberadamente corta, quizás el comportamiento que observas sea correcto. Una cabecera de grupo de una lista no debería mantenerse visible al entrar en otro grupo que tiene su propio encabezado.

También hay que distinguir el tamaño de la caja sticky del alto del scrollport. Una caja más alta que la región visible plantea una dificultad de uso, pero la especificación no establece que sticky se desactive simplemente al superarla. El algoritmo ajusta el inset efectivo del borde final para acomodar dimensiones mayores al rectángulo sticky. El resultado depende asimismo de los límites del bloque contenedor. En la interfaz, un índice muy largo puede requerir una altura máxima, desplazamiento interno o un diseño distinto para que todas sus opciones sigan siendo accesibles.

## Flexbox y Grid: por qué align-self cambia el resultado

En una distribución horizontal con Flexbox, una barra lateral puede tener altura automática y participar en la alineación del eje transversal. Cuando termina estirada a la altura de la fila, ocupa tanto espacio que deja de disponer de recorrido vertical efectivo dentro del contenedor. En una cuadrícula, un elemento de bloque normal también puede rellenar su área de grid de manera predeterminada.

El HTML conceptual apenas cambia: un índice a la izquierda y una superficie de contenido a la derecha. La corrección puede estar en la alineación individual del índice, no en toda la distribución:

```css
.article-layout {
  display: grid;
  grid-template-columns: 12rem minmax(0, 1fr);
  gap: 1rem;
}

.article-index {
  position: sticky;
  top: 8px;
  align-self: start;
}
```

La regla `align-self: start` permite que una barra lateral de altura automática deje de estirarse en el eje de bloque. En este ejemplo conserva su altura según su contenido, y la región mayor queda disponible para el desplazamiento sticky. No hace falta cambiar la altura del artículo ni quitar la cuadrícula.

Con Flexbox horizontal ocurre algo análogo. Si se trata de Flexbox vertical, el eje transversal puede ser horizontal y esa misma regla no resolver la altura. En ese caso revisa las reglas que actúan sobre el eje principal, como tamaños explícitos o factores de crecimiento. La elección de `align-self` depende de qué eje estaba generando el estiramiento.

Este problema tampoco es idéntico al [mínimo automático que puede impedir que un elemento Flexbox se encoja horizontalmente](/posts/css-flex-min-width-cero-texto-desborda/). Una caja puede tener un ancho perfecto y aun así no disponer de recorrido vertical para sticky. Conviene medir los dos ejes sin aplicar indiscriminadamente reglas de tamaños mínimos a todo el layout.

## Laboratorio: once diferencias medibles

Crea un documento HTML vacío con una declaración de tipo de documento estándar y coloca este fragmento. El panel exterior mide 320 × 200 píxeles, con un separador de 60 píxeles antes del área que contiene el índice y 300 después. El bloque intermedio tiene una altura inicial de 500 píxeles.

```html
<style>
  * { box-sizing: border-box; }
  body { margin: 0; }
  #outer {
    width: 320px;
    height: 200px;
    overflow: auto;
    background: #eee;
  }
  .before { height: 60px; }
  .after { height: 300px; }
  #wrap { height: 500px; }
  #sticky {
    position: sticky;
    top: 8px;
    line-height: 40px;
    background: orange;
  }
  #content { background: #abc; }
</style>

<div id="outer">
  <div class="before"></div>
  <section id="wrap">
    <aside id="sticky">Índice</aside>
    <div id="content"></div>
  </section>
  <div class="after"></div>
</div>
```

El siguiente procedimiento mide la geometría respecto al panel exterior. Utilizamos las dimensiones exteriores de las cajas; en este ejemplo no hay bordes ni padding en el panel, por lo que coinciden con el borde del scrollport. En un componente real con bordes, hay que compensarlos si la comparación busca el inset exacto.

```js
const outer = document.querySelector("#outer");
const wrap = document.querySelector("#wrap");
const sticky = document.querySelector("#sticky");

function measure(scroll) {
  outer.scrollTop = scroll;
  const panel = outer.getBoundingClientRect();
  const rect = sticky.getBoundingClientRect();
  const bounds = wrap.getBoundingClientRect();
  const style = getComputedStyle(wrap);

  return {
    scrollTop: outer.scrollTop,
    top: rect.top - panel.top,
    height: rect.height,
    innerScroll: wrap.scrollTop,
    overflowX: style.overflowX,
    overflowY: style.overflowY,
    wrapBottom: bounds.bottom - panel.top
  };
}
console.table([measure(150)]);
```

Añade una de las siguientes variantes CSS cada vez y repite la medición. No acumules las modificaciones al cambiar de caso, porque entonces varias reglas actuarían simultáneamente.

| Variante | Cambio sobre el ejemplo | Arriba | Alto |
| --- | --- | ---: | ---: |
| Base | ninguno | 8 | 40 |
| Sin inset | sticky: `top: auto` | -90 | 40 |
| Overflow oculto | wrap: `overflow: hidden` | -82 | 40 |
| Solo eje horizontal | wrap: `overflow-x: hidden` | -82 | 40 |
| Recorte horizontal | wrap: `overflow-x: clip` | 8 | 40 |
| Padre corto | wrap: `height: auto` | -90 | 40 |
| Flex estirado | wrap flex, contenido 500 px de alto y 180 de ancho | -90 | 500 |
| Flex al inicio | anterior con sticky `align-self: start` | 8 | 40 |
| Grid estirado | wrap grid, columnas 100 px y 1fr, contenido de 500 px de alto | -90 | 500 |
| Grid al inicio | anterior con sticky `align-self: start` | 8 | 40 |

Todos los resultados de la tabla proceden del laboratorio automatizado con Playwright en Chromium 158.0.8127.0, usando una ventana de 600 × 400. Cada caso se inició con el documento base y aplicó únicamente la variante correspondiente. Se comprobaron el desplazamiento de 150, la altura y posición de la caja, el desplazamiento interno (siempre cero en estos casos) y los dos valores de overflow calculado. La comprobación adicional del eje horizontal confirmó que `overflow-x: hidden` produjo `overflow-y: auto`, mientras que el recorte mantuvo el valor `visible`.

Para el undécimo caso, restaura el CSS original y llama a `measure(540)`. El límite inferior de la sección queda a 20 píxeles respecto de la parte superior del panel y la caja sticky tiene 40 de alto. Se midió una posición de −20: mantener la de 8 implicaría que el índice sobrepasara el final de la sección, así que se desplaza hasta respetar ese borde.

Las once comparaciones programáticas coincidieron exactamente con los valores finales comprobados. El laboratorio examina desplazamientos impuestos mediante JavaScript, no gestos táctiles ni comportamiento de zoom. Es una manera controlada de comprobar el mecanismo geométrico antes de integrar una corrección en el componente completo.

## Cómo localizar el ancestro real en una aplicación

Los componentes de una aplicación raramente tienen tan pocos niveles. Para investigar un índice integrado en un shell, un modal o una rejilla, inspecciona la cadena de ancestros. No te limites al primero cuyo nombre sugiere que tiene scroll.

```js
let node = document.querySelector(".article-index");
const ancestors = [];

while (node) {
  const style = getComputedStyle(node);
  ancestors.push({
    element: node.tagName,
    className: node.getAttribute("class"),
    overflowX: style.overflowX,
    overflowY: style.overflowY,
    clientHeight: node.clientHeight,
    scrollHeight: node.scrollHeight,
    scrollTop: node.scrollTop
  });
  node = node.parentElement;
}
console.table(ancestors);
```

Una diferencia entre `scrollHeight` y `clientHeight` indica que existe contenido de mayor altura que la zona visible, pero no identifica por sí sola el scrollport de sticky. Un ancestro con overflow oculto y sin recorrido útil puede seguir siendo la referencia. La tabla sirve para buscar candidatos; verifica cada uno desactivando temporalmente el overflow en DevTools y volviendo a medir.

En el caso del documento raíz, existen reglas especiales sobre la propagación de overflow de `html` y `body` al viewport. Comprueba también `document.scrollingElement` cuando la página completa parece ser quien se desplaza. Para una WebView o un shell que contiene varias áreas independientes, identifica cuál de esas áreas realmente cambia su `scrollTop` antes de decidir dónde debe estar el índice.

Si la aplicación necesita que una barra permanezca visible respecto de la ventana sin importar en qué sección se encuentra, `position: fixed` puede ser una alternativa válida. Su coste consiste en sacarla del flujo y gestionar explícitamente el espacio que podría ocupar sobre otras regiones. Tampoco se trata de una manera de corregir automáticamente los ancestros de scroll. Elige fixed cuando ese sea el contrato funcional, y sticky cuando la posición debe respetar el recorrido del contenido asociado.

## Evita arreglar problemas diferentes con una misma regla

El índice que mantiene las opciones visibles mientras el usuario lee no resuelve necesariamente los enlaces a encabezados. Una navegación interna puede dejar el destino bajo la barra incluso si sticky funciona perfectamente. Para eso existen [scroll-margin y scroll-padding en enlaces con cabecera fija](/posts/css-scroll-margin-padding-anclas-cabecera-fija/), que ajustan la posición de llegada del desplazamiento. No cambian el ancestro de referencia de sticky.

De igual manera, la [propiedad overscroll-behavior](/posts/css-overscroll-behavior-evitar-scroll-fondo/) regula qué ocurre cuando un gesto de scroll alcanza un límite y se propaga a otro contenedor. No reubica tu índice ni incrementa el espacio disponible en su bloque contenedor. En una aplicación con paneles anidados pueden coexistir ambas decisiones, pero deben comprobarse por separado.

Después de corregir sticky, incluye contenido largo y revisa el tamaño de ventana mínimo admitido por el producto. Asegúrate de que el índice no oculte controles y de que sea posible acceder a sus enlaces con teclado, incluso si necesita un desplazamiento propio. Prueba además llegar al final de la sección: mantener la posición cuando no corresponde sería otra regresión.

La comprobación final no debería ser únicamente que el índice se vea fijo en una captura. Verifica que primero acompañe al flujo, que respete el inset durante el intervalo previsto y que suelte la posición al alcanzar el límite de la región. Esa secuencia permite distinguir una implementación sticky correcta de una barra fijada por accidente.
