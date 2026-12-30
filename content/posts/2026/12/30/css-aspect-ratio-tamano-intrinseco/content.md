Una tarjeta tiene un ancho de 320 píxeles y declara `aspect-ratio: 16 / 9`. Esperas una altura de 180 píxeles, pero DevTools indica 240. El valor de la propiedad sigue siendo correcto en los estilos calculados. ¿Qué ha fallado?

Probablemente nada en el navegador: la proporción es una preferencia del algoritmo de dimensionamiento, no una restricción geométrica absoluta. Una altura explícita, un mínimo impuesto por el contenido o la proporción natural de un recurso reemplazado pueden conducir a otro tamaño. La solución depende de si necesitas conservar la relación de aspecto de la **caja**, preservar el contenido o reservar espacio antes de cargar una imagen.

Esta guía contrasta nueve casos concretos medidos en Chromium 158.0.8127.0 con datos sintéticos. Se verificaron las dimensiones exteriores de las cajas al terminar de cargar el documento. No son mediciones de rendimiento ni pruebas sobre dispositivos físicos; los casos de vídeo, red lenta y otros motores que se explican después son propuestas para ampliar la verificación.

## Primero identifica qué dimensión controla la geometría

En escritura horizontal, una caja con ancho de 320 píxeles, altura automática y relación de aspecto de 16 a 9 produce una altura preferida de 320 × 9 ÷ 16 = 180 píxeles, antes de considerar restricciones adicionales.

```css
.preview {
  width: 320px;
  height: auto;
  aspect-ratio: 16 / 9;
}
```

Es importante identificar la dimensión de partida. Si el ancho también fuese automático, podrían intervenir el ancho disponible en el contenedor, el tamaño intrínseco del contenido o las reglas del contexto de layout. No existe una medida universal derivada únicamente de la proporción: un rectángulo de 16 × 9 y otro de 1920 × 1080 satisfacen la misma relación.

En cambio, si proporcionas ambas medidas efectivas:

```css
.preview {
  width: 320px;
  height: 100px;
  aspect-ratio: 16 / 9;
}
```

No queda una altura automática que resolver a partir del ancho. El navegador no está obligado a modificar el valor concreto de 100 píxeles para satisfacer `aspect-ratio`. El estilo calculado puede mostrar las tres declaraciones y la caja seguirá midiendo 320 × 100.

Este patrón aparece en componentes migrados desde un diseño antiguo: la nueva proporción se añade a la clase de miniatura, pero una variante compacta sigue configurando `height` o su equivalente lógico. El remedio no es añadir `!important` a la proporción. Conviene revisar qué regla establece la dimensión y definir cuál de los dos contratos debe ganar en esa variante.

Hay consecuencias para la interfaz. Una miniatura que ocupa exactamente la parte superior de una tarjeta tiene un contrato diferente al de una tarjeta completa que incluye títulos, botones y descripciones traducibles. Si ambos se representan mediante una sola caja, la tensión entre proporción y espacio para contenido termina resolviéndose de forma implícita, difícil de revisar.

## Qué ocurre cuando hay un límite mínimo

La primera situación que conviene aislar es un mínimo explícito:

```css
.preview {
  width: 320px;
  aspect-ratio: 16 / 9;
  min-height: 220px;
}
```

La altura de 180 píxeles que sugiere la proporción no cumple el límite inferior de 220. En esta caja de bloque con ancho independiente, el resultado medido es 320 × 220. Si también cambias cómo se determina el ancho, el límite de un eje puede influir en la resolución del otro: las reglas de transferencia de tamaños del módulo CSS Sizing consideran las restricciones entre dimensiones. No conviene convertir esta observación local en una fórmula para todos los casos de grid, flex o tamaños intrínsecos.

Imagina que el mínimo se añadió para que una vista previa nunca sea demasiado pequeña. La regla puede ser legítima. A un ancho de 320, el mínimo de 220 sacrifica el 16:9 para conseguir ese espacio. A un ancho de 480, la altura proporcional sube a 270 y el mínimo deja de interferir. El punto donde cambia el comportamiento puede calcularse: 220 × 16 ÷ 9 ≈ 391,11 píxeles de ancho.

El error sería tratar ambas condiciones como requisitos simultáneamente inviolables cuando no caben. Hay tres alternativas según las prioridades:

- Si la miniatura debe permanecer panorámica en todo ancho, quita ese mínimo del área visual y trasládalo, si hace falta, a un contenedor exterior.
- Si hay un área interactiva que necesita más espacio, permite que la caja crezca y decide cómo encuadrar la imagen en ese espacio.
- Si la proporción es obligatoria pero quieres que no baje de cierto alto, también necesitas garantizar el ancho correspondiente. En pantallas más estrechas debes definir otro comportamiento para no provocar desplazamiento horizontal.

La segunda situación es menos evidente: puede no existir ninguna declaración de `min-height` personalizada y producirse igualmente un crecimiento. Para cajas no reemplazadas con una proporción preferida, el estándar contempla un mínimo automático dependiente del contenido en el eje que deriva de la proporción, bajo las condiciones que describe CSS Sizing 4. Así se reduce el riesgo de que el texto o sus descendientes queden fuera del elemento.

En el laboratorio, un hijo de altura fija de 240 píxeles hizo crecer la caja a 240. Cambiar el mínimo de su padre a cero produjo una altura de 180, pero el hijo no se encogió: continuó midiendo 240.

Esto es útil como diagnóstico, no como recomendación universal. Si impones una altura y ocultas lo que no cabe, puedes dejar fuera una acción, una frase necesaria o una indicación de foco. Si usas desplazamiento interno, debes hacer que ese desplazamiento sea descubrible y utilizable. Si permites desbordamiento visible, la interacción con las cajas siguientes también merece una prueba.

## La proporción depende de qué caja mides

Una caja de contenido de 320 × 180 con padding de 10 píxeles y borde de 2 píxeles por cada lado tendrá un rectángulo exterior de 344 × 204. Su relación exterior es aproximadamente 1,69, no 1,78. Sin embargo, la proporción del área de contenido sí es 16:9.

Con un valor numérico de `aspect-ratio`, el comportamiento de `box-sizing` determina el área utilizada para esa relación. Si eliges `border-box`, las medidas que fija la regla incluyen el relleno y el borde:

```css
.tile {
  box-sizing: border-box;
  width: 320px;
  aspect-ratio: 16 / 9;
  padding: 10px;
  border: 2px solid;
}
```

En el experimento, el rectángulo exterior pasó a 320 × 180, pero su interior quedó en 296 × 156. La relación ya no necesariamente se conserva en la superficie interior. La diferencia importa si la dimensión que quieres mantener es la de una imagen que debe ajustar exactamente a esa superficie.

No basta con dividir `getBoundingClientRect().width` por `getBoundingClientRect().height` sin verificar el modelo de caja. Este método geométrico incluye los bordes y el relleno, y las transformaciones pueden afectar el rectángulo observado. Para comparar con el contrato de diseño necesitas distinguir entre el área de contenido, el borde y sus respectivas medidas, sin transformaciones durante la prueba básica.

En un sistema de diseño, suele ser más claro decidir si el borde decorativo pertenece al marco proporcional o al contenedor exterior. Separarlos permite cambiar los tokens de espaciado o el grosor del borde sin alterar de forma accidental el espacio reservado para los medios.

## El caso de las imágenes: proporción provisional y natural

Una imagen de 400 × 200 píxeles que se muestra con un ancho CSS de 320 píxeles tiene una proporción natural de 2:1. Con altura automática y `aspect-ratio: auto 1 / 1`, la relación cuadrada sirve como alternativa mientras todavía no se conoce la proporción intrínseca. Cuando el navegador dispone de la información del recurso, la relación natural tiene prioridad y la imagen del laboratorio pasa a resolverse en 320 × 160.

Si declaras en cambio solo el valor numérico `aspect-ratio: 1`, la relación cuadrada es la preferida incluso después de conocer la relación natural. En nuestro caso el tamaño de caja medido fue 320 × 320.

El matiz es que la geometría de la caja no decide por sí sola si la imagen visible acaba deformada o recortada. Las propiedades de ajuste de objetos controlan la colocación y escala del contenido reemplazado dentro de su área asignada. La decisión de recortar o preservar cada píxel debe ser explícita, especialmente si se trata de una gráfica con información relevante en sus bordes.

Para una imagen que debe conservar su forma natural, una técnica más apropiada consiste en proporcionar atributos HTML de dimensiones correctos:

```html
<img src="muestra.png" width="400" height="200"
  alt="Muestra de color azul">
```

```css
img {
  display: block;
  max-width: 100%;
  height: auto;
}
```

Los atributos permiten al navegador inferir la relación inicial antes de disponer del recurso, y las medidas CSS permiten adaptar el tamaño visible al contenedor. Esto aborda una de las causas habituales de desplazamiento acumulado del diseño (CLS). No es suficiente para garantizar un CLS de cero: el documento puede cambiar por tipografías, elementos insertados, banners u otras condiciones. Si las dimensiones declaradas no representan el recurso servido, la reserva inicial tampoco es necesariamente la definitiva.

Para recursos responsivos que conservan el encuadre, todas las alternativas pueden compartir la misma proporción. Si usas `picture` para enviar un recorte panorámico a unas pantallas y uno vertical a otras, proporciona datos de dimensiones coherentes con la dirección artística de cada variante, también en los elementos `source` cuando proceda.

## Reproduce las nueve mediciones

Guarda este fragmento como un documento HTML con declaración `<!doctype html>`. Para las dos imágenes utiliza un PNG sintético de 400 × 200 píxeles llamado `muestra.png`, situado al lado del documento. No hace falta utilizar imágenes externas, frameworks ni una conexión a Internet para abrirlo.

```html
<style>
  .box {
    display: block;
    width: 320px;
    aspect-ratio: 16/9;
    height: auto;
    box-sizing: content-box;
  }

  #fixed { height: 100px; }
  #minimum { min-height: 220px; }
  #content > div, #zero > div { height: 240px; }
  #zero { min-height: 0; }

  #pad { padding: 10px; border: 2px solid; }
  #border {
    box-sizing: border-box;
    padding: 10px;
    border: 2px solid;
  }

  img { display: block; width: 320px; height: auto; }
  #imageAuto { aspect-ratio: auto 1/1; }
  #imageFixed { aspect-ratio: 1; }
</style>

<div id="normal" class="box"></div>
<div id="fixed" class="box"></div>
<div id="minimum" class="box"></div>
<div id="content" class="box"><div></div></div>
<div id="zero" class="box"><div></div></div>
<div id="pad" class="box"></div>
<div id="border" class="box"></div>
<img id="imageAuto" src="muestra.png" alt="">
<img id="imageFixed" src="muestra.png" alt="">
```

Una vez cargadas las imágenes, abre la consola de DevTools y ejecuta:

```js
const ids = [
  "normal", "fixed", "minimum", "content", "zero",
  "pad", "border", "imageAuto", "imageFixed"
];

console.table(ids.map(id => {
  const el = document.getElementById(id);
  const { width, height } = el.getBoundingClientRect();
  const css = getComputedStyle(el);
  return {
    id,
    width,
    height,
    ratio: width / height,
    declaredRatio: css.aspectRatio,
    minHeight: css.minHeight,
    boxSizing: css.boxSizing,
    scrollHeight: el.scrollHeight
  };
}));
```

Estos fueron los resultados observados con Chromium 158.0.8127.0 en una ventana de 800 × 1000 píxeles CSS. El ensayo automatizado con Playwright comparó el ancho y el alto exteriores contra los nueve pares previstos; las nueve comparaciones fueron exactas.

| Caso | Ancho × alto |
| --- | --- |
| Proporción normal | 320 × 180 |
| Altura explícita | 320 × 100 |
| Mínimo explícito | 320 × 220 |
| Hijo de 240 px | 320 × 240 |
| Mínimo cero, hijo idéntico | 320 × 180 |
| Padding y borde, content-box | 344 × 204 |
| Padding y borde, border-box | 320 × 180 |
| Imagen, auto 1/1 | 320 × 160 |
| Imagen, 1 sin auto | 320 × 320 |

El documento de prueba usaba la misma geometría y una imagen PNG generada en memoria de 400 × 200 píxeles. No simuló tiempo de descarga, de modo que solo se observó la proporción final de las imágenes, no la transición desde la reserva provisional. Para investigar ese cambio temporal, una prueba independiente debería retrasar la respuesta de la imagen, medir la caja antes y después de cargarla y registrar los desplazamientos de diseño.

## Diseña una galería sin convertir toda la tarjeta en una miniatura

Supón que estás construyendo un catálogo de vídeos compuesto por una vista previa, un título, la duración y una acción. Algunas fichas tienen títulos de dos líneas; otras necesitan cuatro. Al imponer una proporción a la tarjeta completa, la geometría queda atada al contenido más largo.

Extrae la proporción al elemento visual y deja al texto participar naturalmente en el flujo:

```html
<article class="card">
  <div class="thumb">
    <img src="preview.jpg" width="640" height="360" alt="">
  </div>
  <div class="summary">
    <h2>Título descriptivo del vídeo</h2>
    <p>Descripción y duración</p>
  </div>
</article>
```

```css
.thumb {
  aspect-ratio: 16 / 9;
  box-sizing: border-box;
  position: relative;
  background: #18242d;
}

.thumb > img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.summary {
  padding: 12px;
}
```

El hijo posicionado no participa en el tamaño de flujo normal del marco. La vista previa puede calcular su altura desde el ancho de la tarjeta, mientras la descripción crece por separado. El recorte es razonable para una miniatura decorativa; si la información de la imagen no está duplicada en el texto visible, necesita un texto alternativo adecuado y quizás un ajuste que no recorte.

Este patrón también puede contener un reproductor embebido mediante un marco con las medidas correspondientes, pero hay que verificar su interfaz y sus controles: `object-fit` no ajusta el documento de un iframe. Tampoco debes imponer a todos los vídeos una misma proporción de reproducción si la experiencia requiere un encuadre vertical en algunos casos. El contrato de la caja puede variar según el tipo de contenido o el espacio efectivo del componente; las [container queries para tarjetas reutilizables](/posts/css-container-queries-tarjeta-reutilizable/) son una opción para adaptar esa decisión sin depender únicamente del ancho de la ventana.

Si tu objetivo es alinear todas las fichas de un catálogo, no es necesario recortar sus descripciones para conseguirlo. Puedes separar las reglas de geometría del medio, alineación del contenido de las fichas y posición de los botones. Una ficha con un título largo podrá ocupar más alto; si el contexto de rejilla iguala el tamaño de cada fila, esa altura adicional se comparte según las reglas de grid, no porque toda la tarjeta tenga una relación obligatoria.

## Lista de comprobación para revisar una regresión real

Empieza por reproducir la discrepancia en el menor componente posible, con el mismo ancho y sin imágenes externas. Si desaparece al eliminar el contenido, investiga los mínimos automáticos. Si solo aparece en una variante compacta, inspecciona las dimensiones efectivas y no únicamente las declaraciones de proporción.

Antes de modificar la propiedad, verifica:

1. Si hay dos tamaños independientes fijados por CSS o por el contexto de layout.
2. Si un mínimo explícito o automático impide alcanzar la altura proporcional.
3. Si estás comparando las dimensiones del contenido o del borde.
4. Si `auto` permite que la relación natural del recurso reemplazado prevalezca.
5. Si la relación inicial antes de cargar coincide con las dimensiones reales del recurso.

Después, repite la prueba con los tamaños de pantalla y el contenido difícil de tu producto: descripción larga, traducción, fuente ampliada e imágenes de relaciones distintas. En diseños flexibles, verifica además que la caja recibe un ancho que realmente puede usar; el [mínimo automático de ancho en Flexbox](/posts/css-flex-min-width-cero-texto-desborda/) es un problema distinto que también puede cambiar el valor del que parte la proporción.

Una prueba de regresión útil mide las cajas sin depender exclusivamente de capturas de pantalla. Si el contrato exige 16:9 en una miniatura, compara su alto con el ancho multiplicado por 9/16 y admite una tolerancia pequeña por subpíxeles. Si también exige que una acción se mantenga visible, comprueba la accesibilidad y el desbordamiento por separado. Medir solo la proporción no detecta contenido recortado o inaccesible.

La regla final es escoger qué debe mantenerse constante. Un marco visual proporcional, un contenedor que crece según el contenido y una imagen que respeta su relación natural son tres decisiones distintas. Los componentes resultan más predecibles cuando cada una tiene su propia caja o una política explícita para resolver los conflictos.
