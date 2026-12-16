La clave para animar un panel que pasa de `display: none` a visible es no pedirle a `display` que haga el movimiento. Deja que `opacity` y `translate` interpolen, permite que `display` participe como transición discreta y usa `@starting-style` para darle a la entrada un estado de partida. A la salida, el panel conserva su caja lo suficiente para que se vea el desvanecimiento; después deja de ocupar espacio.

Esto sirve para un panel de filtros en línea que aparece debajo de una barra y empuja los resultados. No es una receta de menús flotantes o modales: no necesitas la capa superior, atrapar el foco ni usar `overlay`. El ejemplo mantiene el panel en el DOM, usa `hidden` para representar su estado y muestra cómo evitar que queden controles activos durante la salida. Incluye un protocolo reproducible para comprobar los cambios por separado.

## Dos problemas diferentes en una misma transición

Imagina un listado de pedidos ficticios. Los filtros avanzados se abren unas pocas veces por sesión. Cerrados no deben ocupar una fila vacía; abiertos deben seguir el flujo del documento para que el primer resultado quede debajo y no tapado. Un panel con `opacity: 0` resuelve el efecto visual pero no el layout. Conserva su caja y, sin medidas adicionales, sus controles pueden seguir recibiendo foco. Si saltas directamente a `display: none`, desaparece tanto el espacio como la oportunidad de ver la salida.

Una transición compara valores calculados antes y después de un cambio de estilo. Cuando una caja empieza a renderizarse tras estar en `display: none`, no tiene el estilo previo que una transición normal necesita. Decirle que su valor visible es `opacity: 1` no inventa el valor anterior. `@starting-style` permite definir ese punto de partida cuando no existe un estilo previo utilizable. No es una segunda clase que debas añadir con JavaScript ni define cómo se va el elemento.

Por otro lado, entre `block` y `none` no hay estados intermedios. `transition-behavior: allow-discrete` permite iniciar transiciones para propiedades discretas que formen parte de la lista. `display` tiene un comportamiento especial cuando uno de los extremos es `none`: al entrar, se vuelve visible al inicio; al salir, cambia a `none` al final. Así el navegador tiene algo que pintar durante todo el recorrido. No generalices esa regla a cualquier propiedad discreta: otras pueden cambiar a mitad de camino. El [borrador de CSS Transitions Level 2](https://www.w3.org/TR/css-transitions-2/) define el estilo inicial y las transiciones discretas; la [guía de Chrome](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/animate-element-entry-exit?hl=es) muestra cómo se combinan en un elemento que usa `hidden`.

## Una demo que no depende de un temporizador

Guarda el siguiente contenido en `panel.html` y ábrelo en el navegador. La etiqueta del campo permite probar el recorrido del teclado; el resultado de abajo permite observar el cambio de layout. Los 280 ms son una duración ilustrativa, no una recomendación universal.

```html title="panel.html"
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Filtros avanzados</title>
<style>
  body { font: 1rem system-ui; margin: 2rem auto; max-width: 36rem; padding: 0 1rem; }
  .filters {
    display: block;
    border: 1px solid currentColor;
    padding: 1rem;
    margin-block: 1rem;
    opacity: 1;
    translate: 0 0;
  }
  .filters[hidden] { display: none; opacity: 0; translate: 0 -.4rem; }

  @supports (transition-behavior: allow-discrete) {
    .filters {
      transition: opacity 280ms ease, translate 280ms ease, display 280ms allow-discrete;
    }

    @starting-style {
      .filters:not([hidden]) { opacity: 0; translate: 0 -.4rem; }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .filters { transition: none; }
  }
</style>
<main>
  <h1>Pedidos de prueba</h1>
  <button id="toggle" type="button" aria-expanded="false" aria-controls="filters">
    Filtros avanzados
  </button>
  <div class="filters" id="filters" hidden inert>
    <label for="reference">Referencia</label>
    <input id="reference" type="search">
    <button id="hide" type="button">Cerrar filtros</button>
  </div>
  <p>Resultado de ejemplo: pedido A-1042.</p>
</main>
<script>
  const toggle = document.querySelector('#toggle');
  const filters = document.querySelector('#filters');
  const hide = document.querySelector('#hide');

  function setOpen(open) {
    if (!open && filters.contains(document.activeElement)) toggle.focus();
    toggle.setAttribute('aria-expanded', String(open));
    filters.inert = !open;
    filters.hidden = !open;
  }

  toggle.addEventListener('click', () => setOpen(filters.hidden));
  hide.addEventListener('click', () => setOpen(false));
</script>
```

La transición se declara en el estado base para que esté disponible después de abrir y después de cerrar. Si la declaras solo en `.filters:not([hidden])`, el estado resultante del cierre puede quedar sin transición. La regla de `@starting-style` viene después de la visible y solo coincide cuando el panel no está marcado como oculto. La cascada sigue contando: si una regla más específica o posterior gana para `opacity`, el origen puede acabar siendo igual al destino. Evita solucionar eso con un `!important` sin entender qué regla gana.

`hidden` tiene un significado en HTML, pero el CSS de autor puede anular su representación por defecto. Por eso el ejemplo declara `.filters[hidden] { display: none }` explícitamente: sin esa regla, el `display: block` del propio panel podría dejarlo visible desde la carga. No uses este selector para un estado `hidden="until-found"`; ese mecanismo tiene otro propósito y `display: none` impediría que el navegador revele el contenido mediante búsqueda. Aquí solo se usa el atributo booleano convencional.

El JavaScript no decide cuándo acaba el movimiento. Actualiza la semántica del botón y del panel de inmediato. Si el usuario cierra desde dentro, devuelve el foco al disparador **antes** de volver inerte el subárbol. `inert` bloquea la interacción con los controles durante los cuadros en que el panel aún se pinta al cerrar. Abrir no lleva el foco automáticamente al campo: el usuario puede seguir tabulando desde el disparador, un patrón razonable para una sección no modal. Si el producto promete enfocar el buscador al abrir, diseña ese cambio explícitamente y verifica el orden con teclado; no lo compares con la obligación de un diálogo de controlar el foco.

## Cómo comprobar qué parte está funcionando

**Comprobación realizada.** En Chromium 158.0.8127.0, con un perfil temporal, amplié las duraciones de la demo para poder leer estados intermedios. Al abrir vi `display: block` con opacidad aún inferior a uno; durante la salida, `display` seguía en `block` aunque el atributo `hidden` ya estaba aplicado, el panel era inerte y el foco había regresado al disparador. Al finalizar, `display` pasó a `none`. También comprobé Tab hasta el campo y hasta el botón de cierre, el cierre con Enter y el comportamiento inmediato con movimiento reducido emulado. Los controles en pestañas nuevas confirmaron la entrada inmediata sin estilo inicial y la desaparición inmediata sin la transición de `display`. Esto no prueba otros navegadores, lectores de pantalla, ni el comportamiento de una app que desmonta el nodo.

Abre la demo y usa Tab desde el botón de filtros. Al abrir, debe aparecer el campo en el orden normal; al pulsar «Cerrar filtros», el foco debe quedar en el botón principal, no en el cuerpo del documento. Repite cerrando desde el botón superior. Confirma que el campo no vuelve a recibir el foco mientras el panel se desvanece. El texto del resultado no se anima por separado: baja cuando aparece la caja y vuelve a subir al desaparecer. Si eso te resulta brusco no es un fallo de `translate`: es una consecuencia del layout elegido.

Para entender el papel de cada declaración, cambia una cosa por vez:

| Variante | Qué esperar al abrir | Qué esperar al cerrar |
| --- | --- | --- |
| Código completo, movimiento normal | El panel gana opacidad y se desplaza a su posición definitiva. | Pierde opacidad y ocupa espacio hasta el final. |
| Sin `@starting-style` | El panel aparece ya en su estado visible. | La salida conserva su transición. |
| Sin la entrada de `display` en `transition` | Una vez visible, la entrada todavía puede interpolar desde el estilo inicial. | El panel pierde la caja de inmediato; no ves la salida. |
| Con movimiento reducido | Cambio inmediato, con la misma interacción. | Cambio inmediato, con la misma devolución de foco. |

Amplía temporalmente las tres duraciones a un segundo para observar el comportamiento sin depender de clics rápidos. En DevTools, inspecciona `display`, `opacity` y el atributo `hidden` a mitad de la salida: puedes tener `hidden` en el DOM y un `display` calculado todavía visible debido a la transición. No es una contradicción; una cosa es el estado de la interacción y otra el valor visual animado en ese instante. La señal de que terminó no es que el atributo aparezca: es que el valor calculado llegó a `none` y la caja ya no existe.

No conviertas `@supports (transition-behavior: allow-discrete)` en una garantía de toda la combinación en todos los entornos. Comprueba también la entrada con el navegador o WebView objetivo. Si solo se entiende parte de la técnica, el panel sigue abriendo y cerrando; puede faltar una de las transiciones. Si el fallback debe ser estrictamente sin movimiento, verifica el resultado en tu matriz de soporte, no solo con un número de versión de escritorio.

Prueba también reabrir mientras se cierra. CSS puede invertir una transición en curso: el recorrido y su duración efectiva no tienen por qué ser idénticos a los de un ciclo completo. Eso es preferible a obligar al usuario a esperar un temporizador. Lo que sí debe coincidir siempre es el último estado solicitado: botón expandido, caja visible y control accesible cuando abrió; botón contraído, campo inerte y caja ausente al terminar cuando cerró. Si un framework elimina el nodo al mismo tiempo que cambia el estado, el navegador ya no tiene qué pintar durante la salida. En ese caso conserva temporalmente la caja o usa el mecanismo de salida del framework; la demo evita esa dependencia manteniendo el nodo montado.

## Lo que esto no resuelve: expandir la altura progresivamente

La caja aparece al inicio de la entrada y sale del flujo al final de la salida. Eso puede bastar si los filtros están cerca del botón y nadie está leyendo el contenido que se mueve. Pero en una lista donde los resultados estaban bajo el puntero o el usuario ya había empezado a leerlos, el salto puede ser más importante que el desvanecimiento. Dale prioridad a la estabilidad de la interfaz: no alargues un fade para intentar corregir un problema de geometría.

Si necesitas que el espacio crezca durante la apertura, puedes animar un contenedor que recorte su contenido y que tenga tamaños inicial y final conocidos. Un alto medido en JavaScript exige decidir qué pasa con el contenido que cambia, con el ancho que modifica el ajuste del texto y con las aperturas consecutivas. Medir, escribir estilos y medir otra vez de forma intercalada puede forzar trabajo de layout. Para paneles simples, un contenedor con una pista de grid que pase de `0fr` a `1fr` y un hijo que pueda colapsar puede evitar medir píxeles; revisa recortes, foco, espaciado y contenido que no debe quedar accesible cuando está cerrado. No son dos sintaxis para el mismo efecto: aquí sí importa cómo cambia el espacio durante cada cuadro.

Cuando el diseño admite dejar el área reservada, un cambio de `opacity` sin alterar `display` puede ser suficiente; asegúrate de que el panel cerrado no reciba foco ni clics. Si hay que reemplazar contenido completo entre dos vistas y mostrar la transición visual entre ambos layouts, la [guía de View Transitions del blog](https://blog.osmanjimenez.dev/posts/view-transitions-css-entre-paginas/) explica una técnica distinta basada en capturas, no en retener una caja de este panel. Para un panel que abre por encima del contenido y requiere otro comportamiento de foco o cierre, compara primero [`popover` y `dialog`](https://blog.osmanjimenez.dev/posts/html-popover-vs-dialog/): elige la semántica antes de copiar el efecto.

Quédate con los tres estados que sí necesitas controlar: visible, no interactivo durante la salida y sin caja una vez cerrado. Si la interfaz se sostiene sin animación, tienes un fallback útil; si también se entiende con teclado y durante una reapertura rápida, la transición ya no está dictando las reglas de interacción.

## Fuentes
- [CSS Transitions Level 2, CSS Working Group](https://www.w3.org/TR/css-transitions-2/).
- [Animar la entrada y la salida de elementos, Chrome for Developers](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-behaviors/animate-element-entry-exit?hl=es).
- [Atributo `hidden`, HTML Living Standard](https://html.spec.whatwg.org/multipage/interaction.html#the-hidden-attribute).
- [Subárboles inertes, HTML Living Standard](https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees).
