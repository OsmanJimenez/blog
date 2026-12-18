Si una sección larga tarda en aparecer, no siempre tienes que rehacer el listado con un virtualizador. Prueba primero si el problema está en calcular y pintar lo que queda lejos de la pantalla. `content-visibility: auto` permite que el navegador omita el trabajo de renderizado interno de una sección cuando todavía no es relevante. La caja exterior sigue formando parte del documento. Dale una altura de reserva con `contain-intrinsic-block-size: auto 320px`: antes de renderizar, dispone de esos 320 píxeles; después puede recordar la altura real. Si el valor provisional se parece poco al contenido, el desplazamiento todavía puede cambiar al acercarte.

No es una forma de descargar menos datos ni de crear menos nodos. Si tu cuello de botella está en cargar el JSON, transformar diez mil registros o mantener cientos de controles suscritos al estado, esa carga puede seguir ahí. Y el `auto` no equivale a ocultar una sección: según la especificación, el contenido sigue disponible para mecanismos como la búsqueda en página y la navegación de foco. Esa diferencia es parte de la decisión, no un detalle de implementación.

## El espacio reservado no es una altura fija

Si usas `height: 320px`, limitas la caja incluso después de que se renderice su contenido. Si usas `contain-intrinsic-block-size: auto 320px`, defines el tamaño interior de sustitución cuando el navegador aplica contención de tamaño en ese eje. Cuando procesa el contenido y ya no está omitiendo el interior, puede calcular el tamaño a partir de la sección real. Usar el eje de bloque también evita confundir la reserva de altura habitual con una reserva sobre ambos ejes en un sitio que cambia el modo de escritura.

Hay dos decisiones independientes:

| Declaración | Cuándo resulta útil |
| --- | --- |
| `content-visibility: auto` | Dejar que el motor difiera el trabajo de una zona no relevante. |
| `contain-intrinsic-block-size: 320px` | Declarar la reserva inicial. Comprueba si el motor agrega `auto` al combinarla con `content-visibility: auto`. |
| `contain-intrinsic-block-size: auto 320px` | Dar esa reserva inicial y permitir el último tamaño recordado cuando esté disponible. |

La reserva no describe el tamaño completo de todas las cajas de la página. Añade márgenes, relleno y borde según el modelo de caja que uses. Tampoco representa una estadística de todas las secciones: cada elemento puede recordar una altura distinta. Si varias secciones tienen el mismo estilo pero una contiene tres líneas y otra tiene una galería, la segunda puede crecer mucho más al llegar a la zona de interés.

## Reproduce el ciclo sin medir el documento entero

Este ejemplo aísla un artículo entre dos separadores largos. No usa fuentes remotas, animaciones ni peticiones. El hijo mide 300 píxeles de alto, mientras la estimación inicial es 160. Guarda el archivo como HTML y ábrelo con una ventana cuya altura sea inferior a la distancia hasta el artículo; para repetir las medidas del caso controla la ventana a 800 × 600.

```html
<!doctype html>
<meta charset="utf-8">
<title>Reserva de una sección</title>
<style>
  body { margin: 0; }
  .spacer { height: 5000px; }
  article {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 160px;
  }
  .inner { height: 300px; }
</style>
<div class="spacer"></div>
<article><div class="inner">Contenido de 300 px</div></article>
<div class="spacer"></div>
```

Abre la consola y mide la caja del artículo con `document.querySelector('article').getBoundingClientRect().height`. Al inicio debería reservar 160 píxeles si el motor está omitiendo el interior. Después usa `scrollTo(0, 5000)` y toma la medida cuando la caja visible ya mida 300. Vuelve al principio con `scrollTo(0, 0)`, deja pasar la actualización de renderizado y toma la tercera medida. Con la variante `auto 160px` el comportamiento esperado es conservar el último tamaño conocido. Para el control, vuelve a abrir el documento desde el principio y cambia la declaración por una que diga solo `160px`; la hipótesis inicial era que volvería a 160 al omitir el contenido. No la des por cierta: comprueba los valores calculados con `getComputedStyle`.

Observa el artículo exterior, no los elementos dentro de él. Pedir geometría para un descendiente puede forzar precisamente trabajo que querías evitar. Del mismo modo, no añadas un inspector que consulte todos los elementos de una lista en cada evento de desplazamiento para saber cuáles se renderizan. Para automatizar el experimento, mide únicamente la caja del artículo y espera que el valor visible cambie a 300 antes de regresar al principio. No conviertas un tiempo fijo de espera en criterio universal de compatibilidad: importa que el motor haya pasado al estado correspondiente, no que siempre lo haga en el mismo fotograma.

La prueba real con Chromium 158.0.8127.0 a 800 × 600 dio 160 → 300 → 300 píxeles con **ambas** declaraciones. Al regresar al inicio, el evento de cambio de estado informó `skipped: true`. La altura total del documento pasó de 10.160 a 10.300 y se mantuvo allí. El control, que esperábamos que volviera a 160, no lo hizo: incluso con una declaración en línea de `160px`, `getComputedStyle(...).containIntrinsicBlockSize` devolvió `auto 160px`. Esto concuerda con la [intención de implementación de Blink de implicar `auto`](https://groups.google.com/a/chromium.org/g/blink-dev/c/aYpmS8hP2UQ). La reserva explícita sigue siendo útil al inicio, y escribir `auto` deja clara la razón de diseño. No uses la variante sin `auto` como prueba de que el motor siempre vuelve al tamaño fijo; observa el resultado en cada navegador que soportas.

Este ensayo comprueba los cambios de geometría de la caja y el estado de omisión. No mide ahorros de CPU, memoria, red, accesibilidad con un lector real ni resultados Safari o Firefox. Tampoco determina que todos los navegadores activen las secciones exactamente al tocar el borde de la pantalla: un motor puede prepararlas con margen antes de que entren por completo.

## Elige límites de sección según el contenido

En un catálogo dividido por categorías, empezaría aplicando la propiedad a las categorías que aparecen bastante abajo, no a todas las tarjetas. El grupo tiene un encabezado y una colección de tarjetas cuya altura se puede estimar a partir del diseño. Los elementos del primer pantallazo se conservan en la ruta normal de renderizado. Si una página tiene decenas de entradas con una estructura repetida, compara esa agrupación con aplicar la propiedad a cada entrada; la frontera que te conviene no se deduce del número total de elementos.

Para un grupo con tarjetas, calcula una reserva inicial a partir del número esperado de filas, la altura de las tarjetas y las separaciones. En una cuadrícula de tres columnas, doce tarjetas llenan cuatro filas; en una de una columna, las mismas doce necesitan doce filas. Si heredas la misma reserva en ambos diseños, el error en la vista estrecha puede superar toda la altura de la pantalla. Una variable CSS ajustada con el mismo punto de cambio que la cuadrícula suele ser más clara que un número único. Si una sección combina contenido editorial con una galería, dale su propia reserva en lugar de forzar la estimación calculada para tarjetas de dimensiones parejas.

No uses la reserva como excusa para dejar imágenes sin dimensiones. Un artículo que se renderiza en 300 píxeles y luego crece a 500 al cargar una portada también puede alterar el desplazamiento. Reserva el espacio de cada imagen por sus dimensiones conocidas o por la proporción de la ranura donde se muestra. Son dos escalas distintas: la estimación del grupo cuando está omitido y la estabilidad del contenido cuando ya se procesó.

## Qué comprobar antes de activarlo

Haz dos recorridos desde una recarga limpia: navegación normal con varios desplazamientos pequeños y navegación rápida a una sección cercana al final. Repite después de haber visitado las otras secciones. El primer recorrido usa reservas iniciales y el siguiente puede aprovechar tamaños recordados. Si solo pruebas el segundo, podrías concluir que el indicador de la barra es estable aunque en la primera visita cambie de manera visible. Prueba también un ancho estrecho y texto mucho más largo que el de la maqueta. No uses el rectángulo del primer artículo como prueba de todos los demás.

El foco por teclado y la búsqueda de texto merecen una verificación propia. Recorre los enlaces con Tab, abre una dirección que apunte al encabezado interno de una sección y busca una palabra que solo exista lejos del inicio. Si la experiencia falla, no añadas `aria-hidden` para que el inspector parezca más limpio: quitarías información de la representación accesible. Cambia primero la frontera, o deja sin optimizar el contenido del que depende esa interacción. Los elementos que se superponen visualmente o sobresalen de su sección también requieren cuidado, porque la contención de pintura puede recortar lo que deba aparecer fuera de la caja. Un menú que parece cortarse después de introducir la regla no se arregla con más altura de reserva si nunca debió quedar dentro de esa frontera.

Por último, compara el perfil con y sin la regla en el mismo navegador, con el mismo conjunto de datos, el mismo tamaño de ventana y una recarga equivalente. Separa el trabajo de JavaScript de las fases que construyen y pintan el diseño; identifica tanto el inicio como el momento en que una sección entra por primera vez. Un resultado útil es saber que se trasladó trabajo fuera de la carga inicial sin crear un retraso perceptible durante el desplazamiento. Reducir la carga de un tramo y concentrarla justo cuando alguien quiere leerlo no siempre mejora la experiencia.

## Cuándo pasar a un virtualizador

Si la página tiene decenas de grupos estáticos, quieres conservar enlaces directos a secciones y el perfil muestra costo de renderizado fuera de pantalla, empezaría por la mejora CSS. Si mantiene miles de filas reactivas que consumen memoria aunque nunca se pinten, un virtualizador o paginación puede atacar un problema que CSS no toca: limitar la cantidad de elementos creados o solicitados. La contrapartida del virtualizador es mantener la relación entre posición y datos cuando todavía no existen nodos de todas las filas. Prueba ahí también búsqueda, foco, enlaces directos y la manera de conservar posición cuando cambian los filtros. Para resultados que vienen del servidor, paginar puede ahorrar tanto tráfico como trabajo local; no equivale a diferir la representación de elementos que ya están descargados.

El criterio es concreto: usa la propiedad si quieres aplazar el trabajo interno de secciones ya presentes; usa otra estrategia si quieres evitar que esas secciones existan todas en memoria o que todos sus datos viajen al inicio. En el primer caso, el valor provisional y la altura recordada ayudan a conservar una experiencia de desplazamiento razonable, pero la señal final debe salir de la prueba con tu distribución de contenido, no de la primera demo de geometría.

## Fuentes

- [CSSWG: CSS Containment Module Level 2](https://drafts.csswg.org/css-contain-2/#content-visibility)
- [CSSWG: CSS Box Sizing Module Level 4](https://drafts.csswg.org/css-sizing-4/#contain-intrinsic-size)
- [web.dev: implementación de content-visibility](https://web.dev/articles/content-visibility)
- [Blink: intención de implementar auto implícito](https://groups.google.com/a/chromium.org/g/blink-dev/c/aYpmS8hP2UQ)
