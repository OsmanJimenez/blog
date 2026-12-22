El texto de una fila flex no se encoge por el solo hecho de tener `flex: 1`. Si el hijo flex que lo contiene conserva su mínimo automático, el navegador puede ensanchar ese hijo para alojar el texto y empujar un botón fuera de la fila. En una fila horizontal, prueba `min-inline-size: 0` en el **ítem flex que debe ceder espacio**. Después decide por separado si el texto completo debe envolver, cortarse con puntos suspensivos o desplazarse.

Este problema engaña por un detalle: la caja donde escribes `text-overflow: ellipsis` puede no ser la caja que se niega a encoger. En un componente con varias capas flex, la declaración que desbloquea el ancho y la que dibuja los puntos suspensivos pueden vivir en nodos distintos. Aquí se muestra cómo separar las dos decisiones en una fila sintética de laboratorio, sin atribuir el resultado a un producto real.

## La pista: el botón se sale, pero el texto no está desbordando su propia caja

Piensa en una fila de un selector de archivos. El nombre está en la izquierda y un botón «Abrir» ocupa su espacio a la derecha. Con nombres normales todo parece correcto; un identificador sin espacios o un título configurado con `white-space: nowrap` estira la zona izquierda. El botón mantiene su tamaño, pero aparece fuera de los 320 píxeles disponibles. Terminas viendo desplazamiento lateral en la página o un botón cortado en un panel.

Lo primero que conviene medir no es el ancho del texto aislado, sino **quién lo está alojando**. Si el nombre y la caja que lo contiene miden lo mismo y son más anchos que la fila, el navegador no considera que el texto rebose su caja inmediata. No tiene por qué dibujar una elipsis. Lo que desborda es la fila, porque uno de sus ítems conserva una base mínima demasiado grande. En cambio, si el ancho del texto alojado supera el ancho visible de su caja y el botón sigue dentro de la fila, ya resolviste la geometría; ahora estás ante una decisión de presentación.

Por eso poner `text-overflow: ellipsis` en la fila completa no suele arreglar nada. Si hay que recortar una frase, la frase debe tener una caja que realmente quede más estrecha que su contenido. Si la fila aloja un botón, recortar todo el contenedor no equivale a reservar su espacio. Es posible que la barra lateral desaparezca y el problema no: el control sigue fuera, solo que ahora no puedes verlo.

## El mínimo, la base flexible y el máximo son decisiones distintas

La [especificación de Flexbox](https://www.w3.org/TR/css-flexbox-1/#min-size-auto) define el mínimo automático del ítem flex en el eje principal. Para el caso habitual de un ítem no desplazable con `overflow: visible`, ese mínimo puede depender del contenido. Un nombre largo sin oportunidades de salto, una cadena con `nowrap` o el tamaño intrínseco de cierto descendiente pueden influir en el espacio que el ítem se niega a perder. No significa que siempre se use literalmente el ancho de la palabra más larga: el cálculo contempla restricciones y tamaño sugerido, incluido el aporte de elementos reemplazados o de una proporción de aspecto cuando corresponda.

`flex: 1` sirve para el reparto de espacio, no para cambiar `min-width`. De manera parecida, usar `flex-basis: 0` expresa desde qué tamaño se calcula el reparto, pero no ordena ignorar un mínimo mayor. Aunque el algoritmo quiera dar a la columna 236 píxeles, su mínimo automático puede limitar ese resultado. `flex-shrink: 1` tampoco es permiso para pasar por debajo del mínimo, y `width: 100%` no equivale a dejar el ancho restante después del botón y el espacio entre ambos.

En la demo se usa `min-inline-size`, una [propiedad de dimensionamiento lógico](https://www.w3.org/TR/css-logical-1/#dimension-properties). En un modo de escritura horizontal, `min-inline-size: 0` cumple el papel que esperarías de `min-width: 0` en una fila de diseño izquierda a derecha o derecha a izquierda. No traslades la receta por nombre de variable a cualquier dirección. Si el exceso ocurre en el eje de bloques de una columna flex, examina `min-block-size` y la restricción de altura correspondiente. El criterio es liberar el mínimo en **el eje donde el contenedor reparte espacio**.

## Un caso pequeño que expone las dos causas

Guarda el siguiente código como un archivo HTML local y ábrelo en un navegador. Alterna la clase `fixed` en la fila. No hace falta cambiar el texto ni el botón. El contenido artificial de 64 caracteres se escogió para que la diferencia sea visible aunque cambie la fuente monoespaciada instalada.

```html
<!doctype html>
<meta charset="utf-8">
<style>
  .row { display: flex; gap: 12px; width: 320px; }
  .wrap { display: flex; flex: 1; }
  .title {
    flex: 1; white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis; font: 16px monospace;
  }
  .action { flex: 0 0 72px; }
  .fixed .wrap { min-inline-size: 0; }
</style>
<div class="row fixed">
  <div class="wrap"><span class="title"></span></div>
  <button class="action">Abrir</button>
</div>
<script>
  document.querySelector('.title').textContent = 'A'.repeat(64);
</script>
```

La estructura importa: `.wrap` es a la vez ítem flex de `.row` y contenedor flex de `.title`. El mínimo que bloquea el ancho en la fila pertenece a `.wrap`. En el ejemplo, `.title` ya delimita su propio desbordamiento mediante `overflow: hidden`, así que añadir `min-inline-size: 0` únicamente al texto no cambia el mínimo que conserva su ancestro. Mantener la restricción de ancho en la fila y corregir el límite en el ancestro son dos cambios conceptualmente diferentes. Si borras el ancho de la fila y no existe un límite equivalente en el contexto real, tampoco debe sorprenderte que no aparezca el recorte.

En Chromium 158.0.8127.0 sin interfaz, medimos dos filas idénticas de la demo anterior, una sin la clase y otra con ella. Los anchos se midieron en píxeles CSS; el borde del botón se midió desde el inicio de la fila. No se midieron otros motores de navegador ni se probó una interfaz en producción.

| Medida | Sin liberar el mínimo | Con mínimo de cero en la envoltura |
|---|---:|---:|
| Ancho visible de la fila | 320 | 320 |
| Ancho desplazable de la fila | 701 | 320 |
| Ancho visible de la envoltura y del texto | 617 | 236 |
| Ancho desplazable del texto | 617 | 617 |
| Posición del extremo derecho del botón | 701 | 320 |

Antes, el texto no rebasaba su propia caja: los 617 píxeles estaban disponibles. Después, el espacio útil de la fila fue de 236 píxeles para el texto, 12 de separación y 72 para el botón. El texto pasó a desbordar hacia dentro de su propia caja, donde su regla de elipsis sí tiene un desbordamiento que tratar. Validamos esa geometría comparando los anchos; no hicimos una comparación automatizada de píxeles de los puntos suspensivos.

Puedes repetir la medición desde DevTools: toma el `clientWidth` y `scrollWidth` de la fila y de la caja de texto. Luego compara el borde derecho del botón con el de la fila mediante `getBoundingClientRect()`. No es necesario que el ancho intrínseco coincida entre equipos; la fuente y su motor de render cambian ese número. Sí interesa que en el ejemplo corregido la fila mida lo mismo incluyendo o excluyendo contenido desbordado, el texto tenga contenido más ancho que su caja visible y el botón termine dentro de la fila. No maniatamos esos números en una prueba de geometría de producto: la condición correcta es «no hay desbordamiento lateral» con una tolerancia razonable para redondeo.

## Cortar, envolver y desplazar sirven a propósitos diferentes

Si el nombre debe poder leerse completo, mantén la corrección del mínimo y permite que envuelva. Quita las declaraciones de truncado, usa `white-space: normal` y, para cadenas que vienen sin espacios, añade `overflow-wrap: anywhere`. A diferencia de `overflow-wrap: break-word`, las oportunidades de salto de `anywhere` se incluyen al calcular el tamaño intrínseco mínimo según [CSS Text](https://www.w3.org/TR/css-text-3/#overflow-wrap-property). No confíes en esa diferencia como sustituto de localizar la caja con el mínimo incorrecto: el ejemplo puede tener otro descendiente sin salto, una imagen o un ancho fijo que siga imponiendo su límite. La opción de envolver aumenta la altura de la fila, un costo normalmente aceptable para notas, títulos y resultados de búsqueda.

La elipsis sí es deliberada cuando necesitas una sola línea y hay otro lugar para leer el valor completo. Por ejemplo, en una lista compacta se puede abrir el archivo y mostrar el nombre completo en el detalle. [CSS Overflow](https://www.w3.org/TR/css-overflow-3/#text-overflow) describe `text-overflow` como tratamiento visual del contenido en línea desbordado; no crea un ancho máximo ni reemplaza un diseño accesible para revelar el valor. Evita depender de un `title` visible solo al pasar el ratón, especialmente en pantallas táctiles. Si dos acciones muestran nombres parecidos, no pierdas el sufijo identificador sin ofrecer una vía visible para verificarlo; no es el mismo riesgo recortar un título descriptivo que ocultar la diferencia entre dos archivos.

Una tercera opción es dejar desplazamiento dentro de una región que lo necesita, por ejemplo un visor de código conservando columnas. En ese caso el desplazamiento pertenece a la región interna, no a todo el documento ni a los botones de acción. El usuario puede desplazarse para revelar el final, pero cada fila se vuelve más difícil de escanear y el diseño exige probar foco y operación por teclado. Tampoco uses `overflow: hidden` en todo el panel simplemente para activar un efecto lateral sobre el mínimo; otro día puede cortar un foco, una sombra indispensable o un menú interno. Es más explícito liberar el mínimo con la propiedad de tamaño y definir el desbordamiento solo donde tenga sentido.

## Cómo encontrar el nodo responsable sin repartir ceros por toda la página

En DevTools selecciona el elemento que quedó fuera, identifica su contenedor flex y revisa sus hermanos inmediatos. Busca el ítem que se hace más ancho que el espacio restante. Para confirmar la hipótesis, cambia solo su mínimo en el panel de estilos. Si el problema cambia de nivel pero no desaparece, puede haber otra capa flex con su propio mínimo; sube un nivel y vuelve a medir. En una tarjeta, por ejemplo, el cuerpo puede ser ítem del encabezado y contener a su vez un selector de etiquetas. Un valor largo en el segundo nivel no requiere necesariamente el mismo arreglo en el primero; aplícalo allí donde cambia de hecho la geometría.

Si no se corrige al liberar el mínimo, comprueba si hay una restricción explícita: `min-width` fijo de un control, `flex: none`, un SVG con una dimensión impuesta, un bloque de código o una suma de columnas y separaciones mayor al espacio disponible. La receta no vuelve mágicos los botones: con 72 píxeles de acción y 12 de separación, quedan 236 de 320 para el nombre. Si se sustituye por dos acciones de 180 cada una, ni siquiera un nombre con ancho cero permite encajar todo. En ese caso se necesita otro diseño, como una segunda línea de acciones o una disposición vertical cuando el contenedor se estrecha. Una [consulta de contenedor](/posts/css-container-queries-tarjeta-reutilizable/) permite tomar esa decisión por el ancho del panel, no por el ancho completo de la pantalla.

Para una regresión, prueba un nombre corto, uno largo con espacios, una cadena sin separadores y el título de una traducción con botones más largos. Observa la fila en un ancho estrecho y en el ancho habitual; abre sus acciones con teclado y revisa que sigan visibles y no se pueda desplazar toda la página hacia el lado. Si elegiste elipsis, verifica una alternativa explícita para leer completo el texto; si elegiste envolver, verifica que no se corte la segunda línea por una altura fija heredada. El selector correcto no es el que hace desaparecer la barra en una captura: es aquel que hace viable la distribución con todas las entradas que el componente acepta, sin esconder accidentalmente sus controles.
