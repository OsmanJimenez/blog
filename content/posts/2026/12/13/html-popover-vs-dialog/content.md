Un panel de filtros y una confirmación de descarte pueden verse casi iguales y tener contratos opuestos. El filtro debe permitir seguir usando la página; para eso, empieza con `popover`. La confirmación exige resolver una decisión antes de volver al fondo; ahí conviene `<dialog>` abierto con `showModal()`. Elegir por la apariencia produce componentes que se ven correctos con el ratón pero pierden el foco, bloquean controles que deberían seguir disponibles o dejan operar el fondo de un modal.

La distinción evita equiparar «por encima» con «modal». Ambos mecanismos pueden usar la capa superior del navegador, fuera de la competencia habitual de `z-index`. Esa capa resuelve el apilamiento; no define por sí sola el recorrido de teclado, la modalidad ni la función semántica del contenido.

## Filtros que no impiden seguir navegando

Este panel contiene controles de formulario normales. No es un menú de aplicación, así que no lleva `role="menu"`. El usuario debe poder continuar con Tab y mantener disponibles los controles de la página. La asociación se declara con el ID del panel:

```html
<button id="filtros" type="button" popovertarget="panel">
  Filtros de la tabla
</button>
<section id="panel" popover="auto" aria-label="Filtros de la tabla">
  <label><input id="archivadas" type="checkbox" /> Incluir archivadas</label>
  <button type="button" popovertarget="panel" popovertargetaction="hide">
    Cerrar filtros
  </button>
</section>
<button id="fondo" type="button">Ver resultados</button>
```

Un popover `auto` se puede cerrar con un clic fuera o con Escape. Un popover `manual` exige que controles expresamente el cierre y puede convivir con otros; no lo elegiría solo para evitar que el panel se cierre si se pulsa el fondo. Pregunta primero si cerrar los filtros debe aplicar, descartar o conservar sus valores. Si los inputs reflejan cambios inmediatos, cerrar presentación no tiene por qué cambiar los datos. Si existe un estado provisional, rotula de forma distinta «Aplicar» y «Cerrar» y documenta qué ocurre con el borrador en ambos caminos.

La posición merece otra prueba. La capa superior evita quedar tapado por un contenedor vecino, pero un popover no adopta automáticamente una posición familiar junto a cada botón. Su geometría es una decisión de CSS. Si el producto necesita alineamiento con un activador y espacio limitado en móvil, revisa posicionamiento de ancla o un layout sencillo de panel centrado en pantallas pequeñas. Inspecciona un activador junto al borde después de hacer zoom; un panel visible pero fuera del área interactuable sigue siendo un problema.

## Un modal para una decisión que sí bloquea

El ejemplo no usa el atributo `open` para abrir ni usa `show()`: esos caminos no expresan la modalidad que buscamos. La decisión de menor riesgo es conservar los cambios, por eso ese botón recibe el foco inicial. Los dos botones de un formulario con `method="dialog"` cierran el diálogo y ofrecen su valor al código que decide cómo actuar. No uses un clic fuera como forma implícita de autorizar un descarte.

```html
<button id="abrir" type="button">Salir del editor</button>
<dialog id="salir" aria-labelledby="pregunta">
  <h2 id="pregunta">¿Descartar los cambios sin guardar?</h2>
  <form method="dialog">
    <button autofocus value="keep">Seguir editando</button>
    <button value="discard">Descartar cambios</button>
  </form>
</dialog>
```

```js
const modal = document.querySelector('#salir');
document.querySelector('#abrir').addEventListener('click', () => {
  modal.returnValue = '';
  modal.showModal();
});
modal.addEventListener('close', () => {
  if (modal.returnValue === 'discard') {
    // Ejecutar el descarte autorizado por el botón explícito.
  }
});
```

Se limpia `returnValue` antes de abrir porque se reutiliza el mismo elemento. Si una apertura anterior terminó en descarte, el cierre de otra no debe conservar ese resultado por accidente. La prueba útil consiste en cerrar por el botón, reabrir y usar Escape, y comprobar que el segundo recorrido no activa el efecto del primero. Si el descarte es una operación asíncrona, no dispares dos solicitudes ni muestres un éxito que todavía no se confirmó. El evento de cierre comunica una decisión, no el éxito de una operación remota.

El [estándar HTML sobre el diálogo](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element) define el cierre y su comportamiento modal. En navegadores que admiten el atributo `closedby`, es posible elegir un comportamiento de cierre más específico; aquí se conserva el comportamiento normal de un modal y no se depende de una versión concreta de esa característica. Un aviso con texto largo puede requerir otro foco inicial, por ejemplo una introducción enfocada programáticamente que permita leer desde el comienzo. Para una pregunta breve con dos botones, el camino seguro es más fácil de identificar.

## Haz que la prueba detecte el error real

Un test que solo comprueba que existe un cuadro en pantalla no diferencia los contratos. Usa controles reales y escucha los resultados de su interacción. En una página de prueba, monta el panel, el diálogo y un botón externo. Comprueba por separado:

1. Abre filtros desde el teclado. Comprueba si Tab lleva al contenido esperado y si Escape cierra el panel.
2. Con los filtros abiertos, prueba si un clic real sobre el fondo cierra el panel y activa un botón externo. No reemplaces el clic por `.click()` sobre el elemento: disparar el manejador por código no reproduce las restricciones de interacción.
3. Tras abrir el diálogo, el foco debe caer en «Seguir editando». Intenta moverlo al fondo con `.focus()`; cuando el fondo es inerte, el elemento externo no debe recibirlo. Usa Escape y observa a dónde vuelve el foco.
4. Envía el formulario con «Descartar cambios» en el fixture, reabre y usa Escape. El segundo cierre no puede devolver la misma confirmación.

Prueba también casos con dos activadores diferentes. Ambos pueden abrir el mismo panel, pero el usuario espera regresar al lugar desde el que empezó. Si actualizas el panel mientras está abierto, conserva el nodo del control activo cuando sea posible. Volver a pintar toda la lista de controles por un cambio de orden puede perder el foco aunque el mecanismo de apertura sea correcto. Un test de teclado con elementos estáticos no demuestra que el componente conserve el foco al reaccionar a una petición.

En Chromium 158.0.8127.0 se ejecutaron las comprobaciones básicas sobre el HTML del artículo. Enter abrió el panel, Tab llegó al checkbox y Escape devolvió el foco al botón. En una apertura posterior, el clic en «Ver resultados» contó una vez y cerró el panel. Con el modal abierto, un intento de enfocar ese botón externo dejó el foco en la opción segura. Tras un descarte sintético y una nueva apertura, Escape cerró sin repetir el descarte y devolvió el foco al activador. No se midió compatibilidad en otros motores ni se usó un lector de pantalla.

Hay un caso adicional que conviene verificar si usas animaciones. Cuando se abre o se cierra el componente, el foco y la disponibilidad de sus controles no deben esperar a que termine un temporizador visual. Una persona que desactiva las animaciones o presiona Escape seguido de Tab debe poder seguir al próximo control. Mantén un solo estado de apertura: si el componente nativo se cerró, no dejes un backdrop de la aplicación capturando clics. Y si un framework vuelve a montar el modal, comprueba que al cerrar no se pase a otro elemento con un ID coincidente.

La prueba automatizada puede detectar parte de esas condiciones sin capturas: enfocar el activador, abrir, consultar el elemento activo, realizar un cierre y verificar el destino. Para la revisión manual, escribe el mismo recorrido como una tarea de usuario, no como una lista de atributos ARIA. «Cierra filtros y vuelve a ordenar la tabla» comprueba si la persona conserva contexto; «existe un atributo» comprueba solamente el marcado.

En un flujo que elimina una fila, el activador puede desaparecer al confirmar. Un destino razonable puede ser la siguiente fila o el encabezado de la sección, según el propósito. En cambio, si la interacción cancela y la fila permanece, devolver el foco al activador ubica al usuario donde estaba. Ese caso no se resuelve añadiendo el mismo `tabindex` a cada elemento del diálogo. Incluye una lista vacía en tu prueba para asegurarte de que el destino de foco no desaparece junto con la última fila.

## Elige por la tarea, no por la forma

Un panel de ordenación, un selector de acciones no modal o una explicación complementaria no deberían bloquear toda la aplicación. Si necesitas patrones especializados como combobox, listbox o menú con flechas, el popover aporta presentación, no ese comportamiento. Revisa las interacciones y el significado de los elementos en [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/). Un conjunto de botones normales no adquiere mejores teclas solo porque se le añadió un rol de menú.

La confirmación para una decisión que puede bloquear al usuario debería nombrar la acción y ofrecer una salida clara. Si el mensaje puede esperar o solo informa de que algo se guardó, considera una notificación no modal o una actualización de estado en el contenido. Abrir un diálogo para cada éxito interrumpe una tarea que ya terminó. Al otro extremo, no conviertas un cambio irreversible en un clic de fondo que aplica una opción implícita.

Un portal manual que reubica el DOM sigue teniendo sentido si debes soportar un entorno sin la API o necesitas una interacción que no encaja con el comportamiento nativo. Ese camino te deja a cargo de apilamiento, foco, cierre y limpieza. Limita la detección de características al comportamiento que realmente usas, y define una alternativa funcional: por ejemplo, mostrar el formulario de filtros dentro del flujo sin flotación. Para un diálogo modal, usar un panel en línea sin ajustar la tarea no es un reemplazo equivalente; rediseña la confirmación o el flujo para que no dependa de una modalidad que no puedes ofrecer.

En una librería de componentes, conviene probar esos contratos en el lugar donde se consume el componente: un formulario dentro del panel, dos activadores y un cambio de datos tras confirmar. La [guía sobre diseño de librerías de componentes](/posts/disenar-libreria-componentes-sin-convertirla-en-carga/) sirve para decidir qué comportamiento merece incorporarse al componente compartido. No encapsules en la librería la decisión de borrar: entrega el resultado confirmado al producto, que conoce el impacto de esa acción.

En pantalla estrecha, el mismo panel no modal puede ser más cómodo en línea, al principio de la tabla. Si el diseño decide cambiarlo a un modal, cambia también el contrato: ofrece un cierre a la vista, define si conserva cambios y verifica que el gesto del sistema no los aplique de forma inesperada. Usa el mismo modelo de filtros en las dos presentaciones; las reglas de validación no deberían depender de dónde está dibujado el formulario.

Al migrar un cuadro personalizado, elimina las piezas antiguas de una en una y vuelve a pasar el recorrido de teclado. Mantener a la vez el detector global de Escape, dos trampas de foco y un portal heredado puede producir un cierre doble o un foco que cambia después de la devolución nativa. El orden razonable es reemplazar apertura y cierre, comprobar la interacción, y solo después migrar el posicionamiento o las transiciones. Si hay un efecto irreversible, preserva primero la confirmación explícita de ese efecto.

Si el panel deja usar el fondo, el diálogo lo bloquea mientras está abierto y cada cierre deja el foco en un lugar útil, ya verificaste lo que separa ambos mecanismos. Completa las pruebas con teclado real y tecnologías de asistencia de las plataformas que soportas; el comportamiento de un solo navegador no certifica accesibilidad.
