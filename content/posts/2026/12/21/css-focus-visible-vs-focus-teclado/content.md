Un botón puede tener el foco después de un clic sin que el navegador decida mostrarle un anillo. Un campo de búsqueda puede tener el foco después del mismo clic y sí enseñar el anillo. La diferencia no es que el campo detecte un teclado oculto: `:focus` describe qué elemento tiene el foco, mientras que `:focus-visible` indica que el navegador considera apropiado mostrar una señal. Esa separación permite personalizar el foco de una barra de herramientas sin borrar la referencia que necesita la persona que navega con Tab.

La [técnica C45 de W3C](https://www.w3.org/WAI/WCAG22/Techniques/css/C45.html) muestra el uso de este selector para indicar el foco del teclado. La decisión segura para una interfaz nueva es dejar intacto el indicador nativo y mejorarlo con `:focus-visible`. Si hay que admitir un entorno viejo que no reconoce el selector y el anillo nativo no sirve con el tema, agrega una reserva con `:focus` dentro de una consulta de soporte negativa. El resultado menos grave en esa reserva es ver un anillo adicional al hacer clic; lo grave es que el foco se vuelva invisible.

## El problema: la tecla Enter no sabe qué control estás viendo

Imagina una barra con un botón «Aplicar filtro» y un enlace «Ver filtros guardados». Al cambiar de página, el equipo quiere que los botones no conserven un borde después de pulsarlos con el ratón. El cambio rápido suele ser quitar `outline` de todos los controles enfocados. El clic se ve como esperaba el diseño, pero Tab sigue avanzando entre ambos controles y la pantalla ya no indica en cuál quedó. Enter puede activar una acción distinta de la que el usuario anticipa. No se rompió la navegación de teclado en el DOM; se rompió la posibilidad de seguirla visualmente.

Para diagnosticarlo, separa tres preguntas:

1. ¿A qué elemento llegó el foco? Consulta `document.activeElement`. Si apunta a otro control, busca un problema de orden, semántica o gestión del foco, no un problema de pintura.
2. ¿Coincide ese elemento con `:focus-visible`? Consulta `element.matches(':focus-visible')` después de una interacción real. No basta con forzar la pseudo-clase en DevTools: eso prueba una regla CSS, no cuándo coincide en uso.
3. ¿El indicador que debería verse se pinta y sigue a la vista? Examina el estilo computado y luego la página. Un contorno de tres píxeles puede quedar recortado por el contenedor o detrás de una cabecera fija.

Esta distinción también evita confundir `:focus-within` con un reemplazo de `:focus-visible`. El primero es útil para cambiar la apariencia de una tarjeta mientras alguno de sus descendientes tiene el foco. Si la tarjeta contiene dos acciones, un solo anillo alrededor de la tarjeta no indica cuál recibirá Enter. Puedes mantener el efecto ambiental y el indicador del control a la vez.

## Qué decide el navegador y qué decide tu CSS

El [borrador de Selectors Level 4](https://www.w3.org/TR/selectors/#the-focus-visible-pseudo) describe `:focus-visible` como una condición adicional a tener el foco. También propone heurísticas: preferencias que piden mostrarlo siempre, controles que admiten entrada de texto, transiciones desde un elemento que ya mostraba el indicador y cambios de modalidad. Estas orientaciones no son un contrato según el cual cierto evento de puntero borra el indicador en todos los navegadores.

Un botón de acción no necesita que se abra un teclado para recibir foco; un campo editable sí puede necesitarlo. Por eso, incluso en una sola sesión, «hice clic» no predice ambos resultados. Tampoco es correcto decir que `focus()` equivale siempre a pulsar Tab. Pruébalo en el flujo real que mueve el foco: tras abrir un panel desde el teclado y al cerrarlo con Escape, el usuario necesita recuperar su orientación. No uses `blur()` para evitar que el anillo aparezca. Eso borra el punto de partida para la navegación siguiente y pueden cambiar los destinos de teclas que esperabas conservar.

El navegador decide la coincidencia y tu hoja decide el aspecto. Si lo único que pide el diseño es reforzar el anillo sobre el del tema del navegador, empieza por esto:

```css
:root {
  --focus-ink: #1548d4;
}

.toolbar :is(button, a[href], input):focus-visible {
  outline: 3px solid var(--focus-ink);
  outline-offset: 3px;
}
```

El selector se limita a controles nativos de una barra concreta. No intenta inventar interacción para un `div`, ni desplazar el contenido al cambiar un borde que participa en el tamaño del elemento. Elimina cualquier reinicio previo que borre el contorno global: ese reinicio también afecta controles fuera de la barra y permanecerá en efecto allí. Si hay un tema oscuro, decide el color con el fondo que realmente rodea el contorno, no solo con el texto del botón. La separación del anillo ayuda a distinguir foco de selección, pero aumenta el espacio exterior necesario.

## Reserva para navegadores o WebViews viejas

Cuando un entorno del producto no admite el selector y necesita un indicador propio, usa una regla separada:

```css
@supports not selector(:focus-visible) {
  .toolbar :is(button, a[href], input):focus {
    outline: 3px solid var(--focus-ink);
    outline-offset: 3px;
  }
}
```

Eso cubre motores que entienden la consulta de soporte pero no la pseudo-clase; un motor que tampoco entiende `@supports` o `:is()` puede ignorar la regla. El indicador nativo sigue siendo la última reserva porque no lo borramos. Si un dispositivo heredado es obligatorio y su indicador no contrasta, una regla de `:focus` sencilla, sin `@supports` ni `:is()`, es una alternativa con mejor alcance: estiliza el foco de ratón también, a cambio de menor fragilidad. Decide a partir de la matriz que realmente soportas, no imitando una lista de compatibilidad para navegadores de escritorio.

No pongas `:focus, :focus-visible` en la misma lista con la intención de que el primero salve al segundo: en un analizador que no reconoce el segundo selector, la regla ordinaria completa puede resultar inválida. En un motor moderno, además, la unión no filtra nada: coincide con cualquier foco. Dos reglas distintas dejan explícita la política. Si el producto acepta el anillo siempre, solo `:focus` es una decisión válida, sobre todo si el control cambia de apariencia en un flujo donde tanto el puntero como el teclado se usan de forma alternada.


## Laboratorio: el mismo clic, dos resultados distintos

Guarda el siguiente documento como `foco.html`. No carga bibliotecas y no contiene un detector manual de la última tecla o del último clic. Para comparar estados sin mover el foco a la consola, el test de Playwright consultó el elemento activo desde el propio documento tras cada interacción y leyó la coincidencia de los selectores y el estilo del contorno.

```html
<!doctype html>
<html lang="es">
<meta charset="utf-8">
<title>Laboratorio de foco</title>
<style>
  .toolbar { display: flex; gap: 1rem; padding: 1rem; }
  .toolbar :is(button, input):focus-visible {
    outline: 3px solid #1548d4;
    outline-offset: 3px;
  }
</style>
<div class="toolbar">
  <button id="apply">Aplicar</button>
  <label>Buscar <input id="filter" type="search"></label>
</div>
```

Abre el archivo y haz clic en un sitio de la página que no sea un control. Pulsa Tab para alcanzar «Aplicar» y Tab de nuevo para llegar al campo. Usa Shift+Tab para verificar que el recorrido inverso mantiene visible el indicador. Tras volver a cargar el documento, haz clic en el botón, anota el resultado y haz clic en el campo. Esta fue la matriz observada en Chromium 158.0.8127.0 con Playwright, usando los mismos dos controles y la regla principal. También se comprobó el regreso con Shift+Tab. No se probaron WebViews, lectores de pantalla, colores forzados ni el resultado píxel a píxel:

| Interacción | Elemento activo | `:focus` | `:focus-visible` |
| --- | --- | --- | --- |
| Tab al botón | `apply` | Sí | Sí |
| Tab al campo | `filter` | Sí | Sí |
| Clic al botón | `apply` | Sí | No |
| Clic al campo | `filter` | Sí | Sí |

La primera comprobación útil no es que el clic quite el anillo; es que Tab no lo pierda. Algunos entornos no enfocan ciertos botones con el clic según su plataforma, otros tienen preferencias de accesibilidad que piden más indicación, y las WebViews no son equivalentes a un Chrome de escritorio. Si el botón ni siquiera está activo tras pulsarlo, el resultado no es un caso de foco sin anillo. Por eso se registra el elemento activo junto al selector.

Como control negativo, agrega al final del CSS `.toolbar button:focus-visible { outline: none; }` y repite Tab. El selector puede coincidir exactamente igual y el elemento seguir activo, aunque el estilo computado ahora diga `none`. El control negativo reprodujo ese caso. Tanto en ese control como en el clic sobre el botón, el ancho computado seguía indicando 3 px, pero el estilo era `none`: verificar solo el ancho no basta. Eso distingue una regresión de cascada de una diferencia heurística. Quita el control negativo al terminar. No extiendas el enfoque de diagnóstico al código productivo ni sustituyas las interacciones reales por `dispatchEvent(new KeyboardEvent(...))`: despachar un evento a mano no reproduce la navegación nativa del navegador.

## Dos regresiones que no encuentra el estilo computado

**El anillo existe pero está recortado.** Una fila horizontal con `overflow: hidden` puede cortar el contorno del primer o último botón cuando están pegados al borde. Con un contorno de tres píxeles y otros tres de separación, el efecto ocupa aproximadamente seis píxeles más allá de la caja en cada lado. Deja espacio suficiente dentro de la región o cambia qué elemento tiene el recorte. Si no puedes reservar espacio, un indicador interior con separación negativa puede funcionar, pero compite con el texto y el fondo del propio botón: comprueba ambos estados y los controles más pequeños. En un menú desplazable, verifica además la primera y última acción al volver a la región con Shift+Tab.

**Una capa cubre el control enfocado.** Esto es distinto del recorte. El contorno y el contenido pueden existir, pero estar por debajo de una barra fija o un panel. Reproduce la navegación con un viewport pequeño y zoom alto. La [explicación del criterio 2.4.11 de WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) trata de que el componente con foco no quede completamente oculto por contenido creado por el sitio. El [criterio 2.4.7](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) trata de que el foco de teclado tenga una indicación visible. Una comprobación de colores o selector no sustituye a ninguna de esas verificaciones visuales.

En modos de colores forzados, un `box-shadow` puede dejar de dibujarse. No lo uses como única señal sin comprobar el tema de alto contraste. Un contorno CSS conserva la forma de la señal aunque el sistema cambie su color, y puedes probar `@media (forced-colors: active)` con un color de sistema como `Highlight` si necesita un ajuste. Evita excluir todo el componente de la corrección de colores para conservar el tono de marca. [CSS Color Adjustment](https://www.w3.org/TR/css-color-adjust-1/#forced-colors-properties) explica qué propiedades pueden ajustarse. Comprueba también que el foco se distingue del estilo seleccionado cuando aparecen a la vez; no son el mismo estado.

## Qué probar antes de adoptar la regla en toda una biblioteca

Primero, aplica el cambio a una familia de controles nativos con riesgo bajo, como una barra de filtros. Verifica con teclado cada control y con puntero los dos tipos que usan reglas distintas, por ejemplo un botón y un campo editable. Si el producto incluye un componente compuesto que mantiene su foco en un único nodo y modifica un descendiente activo, este laboratorio no modela su semántica: prueba su patrón por separado antes de reutilizar la misma regla.

Después automatiza lo que se puede comprobar de forma estable: el identificador enfocado después de Tab o Shift+Tab, la coincidencia del selector en los navegadores de tu matriz y el ancho computado del estilo propio. Conserva al menos una prueba visual o una revisión manual a ancho estrecho para capturar recortes, cabeceras fijas y contraste. Si estás construyendo un [sistema de componentes](/posts/disenar-libreria-componentes-sin-convertirla-en-carga/), trata esta regla como parte del contrato del control: documenta el color y el espacio exterior que necesita para que el equipo que consume el componente no los borre al encapsularlo.

Si una pantalla es muy antigua o depende de una WebView que no puedes reproducir, deja explícito lo que no está probado. Un anillo de `:focus` que aparece también con el ratón es una degradación tolerable. Un usuario que recorre un formulario y no puede saber dónde va a escribir no tiene una degradación equivalente: ha perdido una señal para operar la pantalla.

## Fuentes y referencias

- [Selectors Level 4: :focus-visible](https://www.w3.org/TR/selectors/#the-focus-visible-pseudo)
- [W3C: técnica C45](https://www.w3.org/WAI/WCAG22/Techniques/css/C45.html)
- [WCAG 2.2: Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)
- [WCAG 2.2: Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
- [CSS Color Adjustment: colores forzados](https://www.w3.org/TR/css-color-adjust-1/#forced-colors-properties)
