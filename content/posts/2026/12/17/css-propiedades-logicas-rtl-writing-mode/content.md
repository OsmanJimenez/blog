Si una tarjeta se rompe al cambiar de español a árabe, no empieces duplicando su CSS con un selector para RTL. Pregunta primero qué quiso decir cada lado: ¿la insignia va al final de la línea de lectura o siempre en la esquina derecha de una fotografía? Si va al final de la línea, usa una propiedad lógica como `inset-inline-end`. Si la derecha de la foto es parte del requisito, deja `right`. Una migración útil cambia la intención del código, no el nombre de todas sus propiedades.

El ejemplo de esta guía conserva la misma tarjeta en tres contextos: español horizontal, árabe horizontal y escritura vertical de arriba hacia abajo con columnas que avanzan de derecha a izquierda. Una insignia anclada al comienzo del bloque y al final de la línea de lectura debe pasar de arriba a la derecha, a arriba a la izquierda y luego a abajo a la derecha. La prueba reproducible comprobó las seis distancias en Chromium 158.0.8127.0. No es una auditoría multinavegador ni una evaluación de traducciones.

## No confundas un lado con una dirección de lectura

El [módulo de propiedades lógicas de CSS](https://www.w3.org/TR/css-logical-1/) ofrece dos ejes. El eje *inline* sigue la orientación de una línea de texto. El eje *block* sigue la dirección en que se apilan los bloques o las líneas. Cada eje tiene inicio y final; `writing-mode` y `direction` determinan a qué lados físicos corresponden. En español horizontal, el inicio *inline* está a la izquierda y el inicio *block* arriba. En árabe horizontal, el inicio *inline* está a la derecha sin que cambie el inicio *block*.

La intuición de que *inline* es lo mismo que horizontal funciona solo mientras nadie cambie el modo de escritura. Con `vertical-rl` y `direction: ltr`, el inicio *inline* está arriba y el inicio *block* a la derecha. Lo explica [CSS Writing Modes](https://www.w3.org/TR/css-writing-modes-4/). Probar una escritura vertical sirve como control: si algo solo se corrigió poniendo un selector RTL con los lados opuestos, probablemente seguirá atado a una fila horizontal.

| Intención del componente | Propiedad lógica | Cuándo dejar una física |
| --- | --- | --- |
| Separar el icono del texto siguiente | `margin-inline-end` o `gap` | Si la separación es respecto de un borde fijo del lienzo |
| Reservar aire antes y después de una línea | `padding-inline` | Si el espacio pertenece a un marco con lados absolutos |
| Anclar un contador al final de lectura | `inset-inline-end` | Si el lado derecho no cambia al traducir |
| Reservar longitud sobre el eje de lectura | `inline-size` | Si el ancho físico es parte de lo que se mide |
| Marcar el comienzo de una sección | `border-block-start` | Si el borde superior es una referencia geométrica fija |

El atributo HTML [`dir`](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute) expresa direccionalidad en el documento. Úsalo en el HTML principal si cambia la dirección de toda la página o en el subárbol que realmente debe comportarse distinto. `lang` declara el idioma, no reemplaza `dir`. Una frase árabe en una tarjeta española no obliga a girar el diseño de la tarjeta completa. Un nombre aportado por una persona puede necesitar un aislamiento local, por ejemplo `<bdi dir="auto">`, mientras que la distribución de la tarjeta sigue la dirección de su interfaz. No apliques `dir="auto"` a todo el componente solo para corregir un campo de contenido desconocido: una palabra podría determinar accidentalmente dónde aparecen sus controles.

## Cambia la tarjeta sin clonar sus selectores

La siguiente pieza distingue un cuerpo de texto, un icono decorativo y una insignia. El icono tiene espacio al final de su eje *inline*. La insignia usa posición absoluta para seguir la misma esquina lógica. Como sale del flujo, la tarjeta reserva espacio con `padding-inline-end`. El valor de `inline-size` del elemento interno controla cuánto avanza en la dirección de lectura, no el ancho físico.

```html
<!doctype html>
<meta charset="utf-8">
<title>Tarjeta lógica</title>
<style>
  .tarjeta {
    position: relative;
    box-sizing: border-box;
    inline-size: 16rem;
    min-block-size: 7rem;
    padding: 1rem;
    padding-inline-end: 4rem;
    border: 1px solid;
    margin-block-end: 1rem;
  }

  .etiqueta {
    position: absolute;
    inset-block-start: .5rem;
    inset-inline-end: .5rem;
    background: #d9ebff;
    color: #122d45;
    padding-block: .125rem;
    padding-inline: .375rem;
  }

  .icono { margin-inline-end: .375rem; }
  .vertical { writing-mode: vertical-rl; }
</style>
<article class="tarjeta" lang="es" dir="ltr">
  <span class="icono" aria-hidden="true">◆</span>Recursos
  <span class="etiqueta">3</span>
</article>
<article class="tarjeta" lang="ar" dir="rtl">
  <span class="icono" aria-hidden="true">◆</span>الموارد
  <span class="etiqueta">3</span>
</article>
<article class="tarjeta vertical" lang="ja" dir="ltr">
  <span class="icono" aria-hidden="true">◆</span>資料
  <span class="etiqueta">3</span>
</article>
```

El ejemplo no presupone que la insignia deba estar superpuesta en un diseño real. Si la cuenta puede crecer, o si en vez de «3» llega una frase traducida, reservar cuatro rem no garantiza que quepa. La alternativa que elegiría para una tarjeta con contenido impredecible es usar un contenedor flexible y dejar la insignia en el flujo. Un `margin-inline-start: auto` en el último elemento empuja ese elemento hacia el final si hay espacio disponible. Si solo se busca separación regular entre hijos, `gap` evita añadir un margen específico al icono. En cambio, una superposición funciona para un indicador breve de dimensiones acotadas que deba quedar alineado independientemente del texto.

No cambies `width` por `inline-size` sin revisar qué mide el contenedor. Una miniatura que se exporta con ancho físico fijo puede requerir `width` incluso dentro de una tarjeta vertical. Un bloque de prosa que debe limitar la longitud de cada línea es mejor candidato para `max-inline-size`. Mezclar ambas decisiones es una causa habitual de defectos visuales: el diseñador pide que una foto mantenga su proporción horizontal y recibe una regla que ahora restringe otra dimensión en el modo vertical.

## Comprueba los lados calculados y el resultado visible

Sirve el HTML de prueba en local y abre la consola. Lee `getComputedStyle` de cada insignia. Con estas reglas se esperan `top` y `right` en la primera, `top` y `left` en la segunda, `right` y `bottom` en la tercera. Los valores activos deben corresponder a medio rem, y los lados opuestos quedan sin el anclaje declarado. Comprueba también que `padding-inline-end` agregó la reserva en el mismo lado que la insignia: derecha, izquierda y abajo respectivamente. Esa comprobación detecta migraciones a medias, por ejemplo una insignia ya lógica sobre un cuerpo que todavía reserva el espacio con `padding-right`.

Para automatizar la prueba puedes comprobar la separación entre las cajas, no solo leer nombres de propiedades. Sin depender de capturas ni de la fuente instalada, esta comprobación espera los ocho píxeles de anclaje más el borde de un píxel. Fija `font-size: 16px` en el elemento raíz si el corredor cambia el tamaño predeterminado.

```js
const pares = [
  ['top', 'right'],
  ['top', 'left'],
  ['right', 'bottom'],
];
const cerca = (v, esperado) => Math.abs(v - esperado) < .25;

document.querySelectorAll('.tarjeta').forEach((tarjeta, i) => {
  const a = tarjeta.getBoundingClientRect();
  const b = tarjeta.querySelector('.etiqueta').getBoundingClientRect();
  const distancias = {
    top: b.top - a.top,
    bottom: a.bottom - b.bottom,
    left: b.left - a.left,
    right: a.right - b.right,
  };
  for (const lado of pares[i]) {
    if (!cerca(distancias[lado], 9)) {
      throw new Error(`Tarjeta ${i}: ${lado} = ${distancias[lado]}`);
    }
  }
});
```

Esa prueba es una confirmación geométrica del anclaje, no una prueba del recorrido del teclado ni de la traducción. Pruébala también con una vista estrecha y texto largo; para automatizar detección de rebose mide si el texto desplazó el contenedor o si intersecta la caja de la etiqueta. En un uso real donde el icono precede a un control, recorre después los botones con Tab. Si la lectura natural y el orden de interacción no coinciden, la causa probablemente está en el orden del DOM o en reglas como `order`, no en `margin-inline-end`. Conserva el orden semántico en el HTML antes de elegir un orden visual.

## Migra por intención y elimina reglas en conflicto

Un problema frecuente al modernizar un componente es añadir una regla lógica y dejar su versión física como si una reemplazara automáticamente a la otra. Por ejemplo, `margin-left: 12px` y después `margin-inline-start: 12px` pueden apuntar al mismo borde en español, pero a bordes opuestos en RTL. Lo que parecía una sobreescritura acaba añadiendo margen a ambos lados. Con reglas de posición absoluta, conservar `left` y declarar un anclaje lógico que se convierte en `right` puede además estirar la caja si su tamaño está en automático. Mira qué lado toca cada declaración en los dos contextos, no solo qué regla ganó en el inspector de un navegador abierto en español.

Haz la migración por roles. Empieza por un componente pequeño, localiza su espacio interno, sus separaciones, sus posiciones absolutas y sus límites de tamaño. Decide qué función cumple cada declaración y elimina la física cuando solo expresaba el contexto antiguo. Si necesitas compatibilidad con un motor que no soporta las propiedades lógicas, separa explícitamente los caminos, por ejemplo con `@supports (margin-inline-end: 1px)` y su negación; prueba que no se activen a la vez. Un soporte parcial o un navegador integrado debe evaluarse en los dispositivos que importan al producto. Las pruebas no deberían depender únicamente de que un nombre de propiedad exista: verifica también el lado donde actuó.

Los componentes compartidos introducen otro detalle. En una biblioteca, el menú desplegable puede renderizarse fuera del árbol del disparador. Si el panel se monta bajo `body` pero el disparador vive en una región RTL anidada, el panel no heredará necesariamente la misma dirección. Las propiedades lógicas pueden ser correctas y dar el resultado equivocado porque se calculan en otro contexto. Verifica dónde se inserta la capa y qué dirección le llega; replica ese contexto únicamente en la capa que lo necesita, sin imponer la dirección del diálogo a toda la aplicación. Una corrección que duplica todos los selectores por idioma no soluciona ese desajuste de origen.

También hay elementos que no deben reflejarse. Una flecha que significa «volver» suele seguir la navegación, mientras que una flecha de brújula o un control de una línea de tiempo puede tener una orientación física elegida por el producto. No uses el reflejo horizontal de toda la tarjeta para corregir una flecha: duplicarías el problema en imágenes y texto. Decide qué iconos se reflejan según su función y verifica que la etiqueta accesible siga describiendo la acción, no la forma.

## Un criterio de revisión que no depende del idioma del equipo

Pasa el mismo componente por LTR y RTL, y usa el modo vertical solo como diagnóstico si tu producto no ofrece escritura vertical. Para cada estado, toma nota del inicio de lectura, el lado de cada adorno y qué elementos deben ocupar el mismo espacio. Introduce un dato realista con una mezcla de texto y cifras; un contador de un dígito no revela lo mismo que un identificador largo. Si el resultado cambia al pasar de una tarjeta independiente al contenido del producto, inspecciona primero la dirección heredada y las reglas que llegan de utilidades globales. Para un equipo con componentes reutilizables, estos ejemplos funcionan bien como historias separadas en su catálogo de UI.

La pregunta más útil al revisar un cambio es «¿este lado pertenece a la lectura o al lienzo?». A veces una composición necesita ambos: un botón al final de lectura y una imagen decorativa sujeta al lado derecho. Cuando el código expresa esa diferencia, el soporte RTL deja de ser una copia paralela del diseño y se convierte en una característica que puedes comprobar con el mismo HTML.

## Fuentes

- [W3C: CSS Logical Properties and Values Level 1](https://www.w3.org/TR/css-logical-1/)
- [W3C: CSS Writing Modes Level 4](https://www.w3.org/TR/css-writing-modes-4/)
- [WHATWG: atributo dir](https://html.spec.whatwg.org/multipage/dom.html#the-dir-attribute)
