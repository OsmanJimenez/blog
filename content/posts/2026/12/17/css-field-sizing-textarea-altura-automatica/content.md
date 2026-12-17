Si la caja de comentarios necesita crecer con lo que se escribe, no hace falta medir `scrollHeight` en cada pulsación. Empieza con un `textarea` nativo que funcione con dos filas y desplazamiento interno. Sobre esa base, aplica `field-sizing: content`, fija el ancho disponible y deja que la altura se ajuste entre dos límites. El control tendrá sitio para una nota breve y no desplazará el botón de envío fuera de la pantalla al pegar un párrafo largo.

Aquí se compara esa configuración con dos controles: uno que conserva su tamaño convencional y otro que sí declara `field-sizing: content` pero sigue atado a una altura fija. La comparación explica un fallo fácil de pasar por alto: comprobar que el navegador reconoce la propiedad no demuestra que la caja pueda crecer. El espacio que le permite la cascada importa tanto como el soporte.

La prueba se ejecutó en Chromium 158.0.8127.0 con los tres controles del ejemplo. El campo ajustable midió 66, 114, 162 y 66 píxeles al pasar de vacío a cuatro líneas, treinta líneas y vacío otra vez. Los otros dos conservaron 66 píxeles; todos conservaron 320 de ancho. Solo al llegar al límite de 162 el control ajustable necesitó desplazamiento interno. No se probaron Safari, Firefox ni teclados móviles.

## El ancho es una decisión distinta de la altura

En un formulario de soporte, el ancho de la descripción suele pertenecer a la cuadrícula del formulario. La altura, en cambio, puede depender del texto. Dile esas dos cosas al navegador por separado. Si dejas que ambos ejes dependan solo del contenido, el control puede empezar demasiado estrecho o intentar expandirse lateralmente antes de necesitar más líneas. Si anclas el eje horizontal al contenedor, una línea más larga se ajusta al ancho disponible y la caja puede crecer en vertical.

El [borrador de CSS Form Control Styling](https://drafts.csswg.org/css-forms-1/#field-sizing) distingue el tamaño preferido fijo, con el que el control no sigue cada cambio de valor, del tamaño basado en contenido. Eso no elimina las demás reglas de dimensionamiento. Una altura explícita continúa limitando la caja. Un mínimo y un máximo, por el contrario, definen un intervalo dentro del cual el navegador tiene margen para calcularla.

Una referencia útil es la [guía de Chrome para ajustar campos de formularios](https://developer.chrome.com/docs/modern-web-guidance/guides/forms/form-fields-automatically-fit-contents). Advierte de dos detalles que suelen quedar fuera de la demo corta: el marcador de posición puede participar en el tamaño y las reglas previas de ancho o alto pueden anular el ajuste deseado. No bases la altura mínima en la longitud del texto de ayuda. Haz que el campo vacío tenga aproximadamente el espacio deseado por diseño y deja las instrucciones extensas fuera de él, donde seguirán visibles al escribir.

## Un control funcional antes de aplicar la mejora

El laboratorio usa un contenedor de 320 píxeles, un texto de altura de línea fija y una caja entre 66 y 162 píxeles. Con el relleno y el borde elegidos, esos límites permiten dos y seis líneas respectivamente. No son medidas recomendadas para todos los formularios. Son valores redondos que permiten reconocer con facilidad cada fase del experimento y que deben elegirse de nuevo si cambian el tamaño de letra, el relleno o el espacio real en la interfaz.

```html
<!doctype html>
<meta charset="utf-8">
<title>Prueba de textarea autoajustable</title>
<style>
  main { inline-size: min(100%, 320px); }
  label { display: block; margin-block-start: 1rem; }

  textarea {
    display: block;
    box-sizing: border-box;
    inline-size: 100%;
    font: 16px / 24px monospace;
    padding: 8px;
    border: 1px solid;
    overflow: auto;
    resize: vertical;
  }

  @supports (field-sizing: content) {
    .ajustable {
      field-sizing: content;
      block-size: auto;
      min-block-size: 66px;
      max-block-size: 162px;
    }
    .fijo { block-size: 66px; }
  }
</style>
<main>
  <label for="ajustable">Descripción ajustable</label>
  <textarea id="ajustable" class="ajustable" rows="2"></textarea>
  <label for="base">Descripción convencional</label>
  <textarea id="base" rows="2"></textarea>
  <label for="fijo">Descripción con altura explícita</label>
  <textarea id="fijo" class="ajustable fijo" rows="2"></textarea>
</main>
```

`rows` le da al campo su tamaño convencional cuando no se activa la mejora. No lo uses para imponer el límite cuando esté activo `field-sizing: content`: el mínimo y el máximo pertenecen a CSS. `box-sizing: border-box` hace que los números representen la caja exterior, con borde y relleno incluidos. `overflow: auto` conserva una salida cuando ya no cabe más texto. No intentes ocultar esa barra para hacer más limpio el formulario: llegar al tope no puede ocultar contenido que la persona todavía necesita revisar o editar.

`resize: vertical` conserva el ajuste manual cuando el navegador lo ofrece. Es especialmente útil como alternativa en el control que no cambia por contenido. No confundas esa preferencia con el autoajuste: después de arrastrar el tirador, comprueba el resultado real en tus motores objetivo antes de dar por hecho que la caja volverá al tamaño anterior al borrar. Para el laboratorio no se arrastra el tirador: se mide exclusivamente el comportamiento del dimensionamiento normal.

## Comprueba crecimiento, tope y contracción por separado

Pega esta comprobación en la consola del documento anterior. Es instrumentación para la prueba, no código de aplicación. Escribir directamente en `value` permite repetir la misma entrada en los tres controles y aislar la geometría del teclado, el portapapeles y el envío de formularios. El ejemplo pide leer la medida después del cambio; no convierte esa lectura en una operación que deba ejecutarse al escribir de verdad.

```js
const campos = [...document.querySelectorAll('textarea')];
const etapas = [
  ['vacío', ''],
  ['cuatro líneas', Array(4).fill('fila').join('\n')],
  ['treinta líneas', Array(30).fill('fila').join('\n')],
  ['vacío de nuevo', ''],
];
const resultados = etapas.flatMap(([etapa, valor]) => campos.map(campo => {
  campo.value = valor;
  return {
    etapa,
    campo: campo.id,
    alto: campo.getBoundingClientRect().height,
    ancho: campo.getBoundingClientRect().width,
    desborda: campo.scrollHeight > campo.clientHeight,
  };
}));
console.table(resultados);
```

En un motor compatible, el resultado esperado para la caja ajustable es 66 píxeles al empezar y 114 con cuatro líneas: cuatro veces 24, más 18 de borde y relleno. Con treinta líneas debe quedarse en 162, con desbordamiento interno; al vaciarla regresa a 66. El control de dos filas y el de altura explícita no deberían acompañar ese crecimiento. Si el navegador trata de otra forma los detalles de la caja nativa o las barras, prioriza las relaciones entre medidas: la caja crece, deja de crecer y vuelve a encogerse, mientras que su ancho no cambia.

No basta con poner una cadena de muchos caracteres en la prueba. Con una sola palabra muy larga estarías probando además las reglas de ajuste y corte del texto. Cuatro líneas explícitas crean un control fácil de interpretar. Después agrega otra corrida que haga lo contrario: una frase bastante larga sin saltos de línea, pegada a un ancho de teléfono. Compara la caja del control con la de su contenedor y verifica que se formen renglones nuevos sin un desplazamiento horizontal inesperado. Esa corrida debe comprobarse por separado porque programar saltos de línea no representa cómo quedan enlaces, nombres o identificadores pegados.

## Por qué un campo compatible puede seguir inmóvil

Empieza por poner texto de cuatro líneas y revisar la altura calculada. Si ya hay espacio suficiente o si la caja alcanzó su máximo, que no crezca no es un error. Si el contenido se desplaza internamente antes de llegar al máximo esperado, inspecciona la altura aplicada. Una regla global como `textarea { height: 7rem; }`, una utilidad de tamaño de la biblioteca o un estilo en línea de una directiva pueden mantener la caja bloqueada. No añadas `!important` como primer diagnóstico: identifica qué capa debería decidir ese tamaño y elimina el doble propietario.

También importa dónde lo montas. Si en una fila flexible el control o su contenedor tiene un mínimo intrínseco que impide encoger, el efecto visible puede ser un ancho desbordado en vez de más renglones. En una cuadrícula con una altura impuesta a la fila, puede que la caja tenga espacio para crecer y aun así quede tapada por un ancestro con desbordamiento oculto. Prueba primero el campo solo, después dentro de la tarjeta, y finalmente en el diálogo o cajón real. Si el experimento aislado funciona y el producto no, revisa las restricciones de los ancestros en lugar de atribuir el problema a la detección del navegador.

Una prueba con el campo vacío y un marcador en dos o tres líneas sirve como control adicional. Puede mostrar que el tamaño en blanco depende del mensaje inicial y no solo del mínimo. Mantén una etiqueta visible asociada con `for` e `id`; cuando la ayuda tenga condiciones de formato o límites, ponla en un elemento aparte y relaciónala con `aria-describedby` si corresponde. El [estándar HTML para `textarea`](https://html.spec.whatwg.org/multipage/form-elements.html#the-textarea-element) especifica el control nativo y sus atributos. Aprovecha esa semántica en vez de sustituirlo por una caja editable que te obligue a reconstruir el comportamiento de un campo de formulario.

## Elige el fallback según lo que está en juego

**Dos filas con desplazamiento y ajuste manual** es la primera alternativa que probaría para un formulario ocasional. No requiere código y el texto sigue siendo editable aunque no crezca la caja. Su inconveniente aparece cuando el equipo necesita leer de un vistazo respuestas largas y compararlas con campos vecinos. Si para esa tarea abrir desplazamientos internos todo el tiempo implica errores repetidos, el crecimiento puede dejar de ser una mejora opcional.

**Un ajuste de altura por JavaScript** tiene sentido si el producto exige ese comportamiento también en motores que no entienden la propiedad. No copies una suma fija sobre `scrollHeight` sin comprobar el modelo de caja: esa métrica incluye relleno pero no bordes, y el cálculo debe permitir encoger cuando se borra. Define quién recalcula ante un cambio programático, un redimensionamiento del contenedor o un reset del formulario. Si una directiva ya hace ese trabajo correctamente, evita habilitar dos algoritmos a la vez. Primero comprueba la rama CSS, deja la directiva solo en la rama que lo necesita y mide ambos recorridos en el producto real.

**Un espejo invisible dentro de CSS Grid** puede dejar que otra caja determine el tamaño de la fila, pero hay que mantener sincronizado el texto del espejo y replicar sus métricas tipográficas, espacios y saltos de línea. Si el espejo cuenta para la lectura o la selección, también introduce un defecto de accesibilidad. Es una opción si ya tienes un componente que encierra esa complejidad y una razón para seguir usándolo. Para un único campo dentro de una pantalla, suele ser más simple aceptar el desplazamiento en los navegadores de respaldo y eliminar el espejo.

La revisión final no debe acabar en la consola. Con teclado, escribe, borra, pega y tabula hacia el siguiente botón. Con el zoom que exige tu producto, verifica que el texto siga siendo alcanzable cuando la caja llega a su límite. Si el formulario vive al pie de una pantalla, prueba el teclado virtual en los dispositivos que usen tus lectores: un control que crece correctamente puede seguir empujando la acción principal fuera del área visible. Y si elevas el mínimo o cambias la tipografía, vuelve a medir los casos corto y largo antes de atribuir una regresión al motor. El criterio de salida es sencillo: una nota breve no desperdicia espacio, una larga conserva acceso a todo su contenido y el formulario se puede terminar sin depender de que la mejora exista.

## Fuentes

- [CSSWG: dimensionamiento de los controles de formulario](https://drafts.csswg.org/css-forms-1/#field-sizing)
- [Chrome for Developers: campos ajustados al contenido](https://developer.chrome.com/docs/modern-web-guidance/guides/forms/form-fields-automatically-fit-contents)
- [WHATWG: elemento textarea](https://html.spec.whatwg.org/multipage/form-elements.html#the-textarea-element)
