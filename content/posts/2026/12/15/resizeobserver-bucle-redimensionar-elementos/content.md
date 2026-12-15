Si una tarjeta mide 340 px, se hace compacta y pasa a medir 280 px, el observador puede interpretar ese nuevo ancho como una orden para expandirla. Volverá a medir 340 px y repetirá la decisión. El navegador puede emitir `ResizeObserver loop completed with undelivered notifications.` o, si distribuyes las escrituras con `requestAnimationFrame`, dejar de emitirlo mientras la tarjeta sigue cambiando de tamaño. **Corrige la dependencia que produce la oscilación, no el mensaje.**

En una prueba sintética con Chromium 158.0.8127.0, tanto la escritura directa como la diferida alternaron entre 340 y 280 px. Solo la directa disparó el aviso en esa ejecución. Dos variantes alcanzaron un estado estable: una consulta de contenedor sin JavaScript y un observador que lee un panel de ancho independiente y solo cambia un descendiente cuando cambia la condición. No probamos una biblioteca de gráficos, otros motores ni el rendimiento de una aplicación real.

## Qué quedó pendiente de entregar

El mensaje no dice que el navegador rechazó tu cambio de ancho ni que una promesa falló. [Resize Observer, del CSSWG](https://drafts.csswg.org/resize-observer/#deliver-resize-error), especifica un evento de error: al procesar cambios de tamaño como parte del renderizado, el algoritmo limita qué observaciones puede entregar en cada iteración. Tras entregar un conjunto, solo considera para otra pasada los objetivos más profundos que el menos profundo de los ya notificados. Las observaciones activas descartadas por ese criterio no desaparecen: pueden entregarse en un ciclo posterior.

Eso explica dos síntomas que parecen contradecirse. Un cambio que necesita dos ciclos para asentarse puede producir el evento una sola vez y terminar con el ancho esperado. En cambio, si la tarjeta regresa al ancho inicial cada vez que se estrecha, la limitación del navegador evita que bloquee toda una actualización, pero no hace que la aplicación se estabilice. Añadir un `try/catch` alrededor de `observe()` no aborda ninguno de los dos: el evento no es una excepción lanzada sincrónicamente desde esa llamada.

Para distinguirlos, registra tres cosas durante un cambio controlado: el ancho **leído**, la decisión **aplicada** y cuánto tarda en quedarse quieta la interfaz al dejar de cambiar el contenedor. Un aviso aislado merece inspección si provoca un destello o se repite durante navegación. Una secuencia A → B → A con la entrada quieta indica que cambiar el momento de la escritura no basta, incluso con cero avisos.

## Laboratorio: el mismo cambio de ancho, cuatro resultados

El ejemplo separa el ancho del panel del de su tarjeta. Abre un HTML local con este fragmento. Cambia la constante `modo` y recarga entre variantes; no dejes la variante oscilante ejecutándose. En la prueba automatizada se usaron siete callbacks de frame por etapa.

```html
<style>
  .panel { width: 600px; container-type: inline-size; }
  .card { width: 340px; height: 45px; background: lavender; }
  .card.compressed { width: 280px; }
  @container (width < 500px) {
    .card { outline: 2px dashed indigo; }
  }
</style>
<div class="panel"><div class="card"></div></div>
```

Con ese HTML abierto, pega este bloque independiente en la consola:

```js
(async () => {
  const modo = 'directo'; // directo | raf | css | guardia
  const panel = document.querySelector('.panel');
  const card = document.querySelector('.card');
  const lecturas = [];
  let avisos = 0;
  let pendiente = 0;
  const contar = e => {
    if (e.message.includes('ResizeObserver')) avisos++;
  };
  window.addEventListener('error', contar);

  const obs = new ResizeObserver(([entrega]) => {
    const ancho = entrega.contentBoxSize[0].inlineSize;
    lecturas.push(ancho);
    if (modo === 'guardia') {
      const compacto = ancho < 500;
      if (card.classList.contains('compressed') !== compacto) {
        card.classList.toggle('compressed', compacto);
      }
      return;
    }
    const escribir = () => {
      card.style.width = (ancho === 340 ? 280 : 340) + 'px';
    };
    if (modo === 'raf') pendiente = requestAnimationFrame(escribir);
    else escribir();
  });

  if (modo !== 'css') obs.observe(modo === 'guardia' ? panel : card);
  const avanzar = async (frames = 7) => {
    while (frames--) await new Promise(requestAnimationFrame);
  };
  try {
    await avanzar();
    panel.style.width = '460px';
    await avanzar();
    console.log('estrecho', getComputedStyle(card).outlineStyle, card.offsetWidth);
    panel.style.width = '600px';
    await avanzar();
    console.log('amplio', getComputedStyle(card).outlineStyle, card.offsetWidth);
    console.log({ lecturas, avisos });
  } finally {
    obs.disconnect();
    cancelAnimationFrame(pendiente);
    window.removeEventListener('error', contar);
  }
})();
```

El ancho fijo y los tamaños enteros eliminan ruido para el experimento; no son requisitos de la técnica.

| Variante | Lectura y decisión | Resultado observado |
| --- | --- | --- |
| Directa | Lee la tarjeta y escribe el ancho opuesto | Alternó 340/280 px y registró 20 avisos. |
| Escritura con rAF | Lee la tarjeta y aplaza la misma decisión | Alternó 340/280 px y no registró avisos. |
| Consulta de contenedor | CSS consulta el panel, sin observador | Contorno discontinuo a 460 px y sin contorno a 600 px; la tarjeta se quedó en 340 px. |
| Observador con guardia | Lee el panel y alterna el estado del hijo solo cuando corresponde | Tres lecturas, 600 → 460 → 600 px, cero avisos y tarjeta 340 → 280 → 340 px. |

El CSS del laboratorio hace visible el cruce del umbral con un contorno, no con el ancho. Así puedes observar dos cosas por separado: cuándo cambia la condición del panel y cuándo cambia la tarjeta. Si necesitas que la variante CSS ejecute también la decisión de diseño, incluye `width: 280px` dentro de la consulta. El contorno por sí mismo no altera el tamaño de la caja.

Los 20 avisos describen una corrida, no una garantía de cuándo aparece el evento. Un frame no tiene una duración fija, especialmente si la pestaña está en segundo plano. La comprobación útil es que la escritura directa reportó avisos y que, con o sin avisos, las dos variantes defectuosas alternaron los dos anchos. La variante estable respondió a dos cambios externos y luego paró.

## Si cambia solo la apariencia, empieza por CSS

Usa una consulta de contenedor si el resultado se expresa en estilos: apilar un formulario en un panel estrecho, cambiar la distribución de controles o compactar una tarjeta dentro de un sidebar. Una consulta de medios pregunta por el viewport; tu sidebar puede estrecharse aunque la ventana siga igual. Con [CSS Containment](https://www.w3.org/TR/css-contain-3/) puedes declarar un contenedor de consulta con `container-type: inline-size` y elegir su ancho disponible como entrada de la decisión.

El detalle importante es **quién asigna el ancho de ese contenedor**. En el laboratorio es el estilo del propio panel. En una cuadrícula real podría ser la pista asignada por el padre. No pongas el contenedor en un elemento que dependía de su contenido para determinar su ancho sin revisar ese contrato: el containment en el eje consultado cambia cómo contribuyen los hijos al tamaño. Si el panel se encoge o empieza a desbordarse tras el cambio, mira primero la pista, el tamaño mínimo del elemento y si estás consultando el contenedor correcto. Subir el umbral a ciegas solo mueve el problema.

Si necesitas un ejemplo más completo de diseño independiente del viewport, consulta la [guía de container queries para una tarjeta reutilizable](/posts/css-container-queries-tarjeta-reutilizable/).

Una vez migrado, elimina el observador viejo y su clase imperativa si ambos daban la misma orden. Si mantienes los dos controles puedes terminar con reglas correctas por separado y contradictorias cuando coinciden. Verifica las tres condiciones del layout: una columna claramente estrecha, exactamente el umbral y una claramente amplia. En este ejemplo `< 500px` excluye 500; eso es una decisión explícita que conviene conservar en la prueba.

## Si necesitas ejecutar código, observa una entrada que la salida no gobierne

Un gráfico, editor o canvas sí puede necesitar código al cambiar su espacio asignado. Observa el marco que recibe el espacio y actualiza el elemento interno. La pregunta de revisión es concreta: **¿puede cambiar el marco como consecuencia de redibujar el hijo?** Si la respuesta es sí, ya encontraste una ruta de retroalimentación. Un canvas puede modificar sus dimensiones intrínsecas al cambiar su backing store; si su tamaño CSS no está fijado independientemente, esa escritura puede alterar el layout que pretendías medir. Un gráfico puede añadir leyenda, provocar una barra de desplazamiento y reducir el ancho disponible.

La variante con guardia comprueba el estado actual antes de mutar, pero su estabilidad viene de dos condiciones: recibe un ancho que no depende del hijo, y el mismo ancho produce siempre la misma decisión. No se arreglaría aplicando solo la guardia al primer ejemplo: cuando la tarjeta oscila, la clase realmente es diferente en cada decisión alterna. Si trabajas con decimales y tu diseño admite una zona neutra, puedes usar dos umbrales, por ejemplo entrar en modo compacto por debajo de 480 px y salir a partir de 500 px. Eso evita alternar cerca del límite por ruido de redondeo, pero introduce dependencia del estado anterior dentro de la banda. No lo uses como sustituto de separar entrada y salida: una oscilación que cruza ambos umbrales continúa.

Lee la caja que expresa tu contrato. `contentBoxSize` es razonable cuando el área disponible excluye padding y borde. Si lo que pasas a la biblioteca incluye el borde, configura la observación y lee la caja correspondiente en vez de combinar una notificación de contenido con otra medición ambigua. `inlineSize` sigue el modo de escritura; si el cálculo necesita específicamente ancho físico, deja esa elección explícita. El laboratorio tiene un único fragmento y escritura horizontal, por eso usa el primer elemento de la colección y no pretende cubrir columnas o modos verticales.

## Cuándo sí ayuda requestAnimationFrame

Aplazar una escritura es útil para combinar varias notificaciones en una sola actualización visual. Una implementación para un gráfico puede quedarse con la última medida, programar como máximo un callback pendiente, comprobar si la medida coincide con la que ya se pintó y, al desmontar el widget, cancelar el callback y desconectar el observador. [El ciclo de actualización del renderizado de HTML](https://html.spec.whatwg.org/multipage/webappapis.html#update-the-rendering) da el contexto de cuándo se despachan estas tareas; no ofrece una promesa de que aplazar una decisión la vuelva correcta.

La diferencia es importante para monitoreo: filtrar el evento puede bajar el conteo de errores, pero no prueba que haya menos recálculos ni menos parpadeo. Antes de tocar el filtro, usa una grabación de rendimiento en un flujo representativo: cambia el ancho una vez, suelta el divisor y verifica que el componente deja de escribir. Si el gráfico se queda quieto pero el aviso aparece al montar otro widget, separa los componentes en la reproducción mínima y registra sus entradas y mutaciones; no asumas que la línea donde se reportó el evento identifica al responsable.

Criterio de cierre: después de estrechar y ensanchar el panel, el resultado debe revertir en la dirección esperada, quedar estable con el panel quieto y no escribir tras desmontar el componente. El laboratorio respalda las dos primeras propiedades para su DOM sintético. La tercera y el comportamiento en tu cuadrícula, biblioteca o WebView deben comprobarse en la integración real.
