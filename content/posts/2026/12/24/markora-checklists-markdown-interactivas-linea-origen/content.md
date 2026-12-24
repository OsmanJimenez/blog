Un editor muestra tres tareas en su vista previa. La primera y la tercera contienen exactamente las mismas palabras. El usuario marca la tercera casilla, pero al exportar el documento descubre que se modificó la primera. El error no está en el aspecto de la casilla: está en cómo se identificó el fragmento de Markdown que debía actualizarse.

Para construir listas de tareas interactivas en Markdown, conviene que el texto siga siendo la fuente de verdad. La casilla representa el estado de un marcador del documento, no un estado independiente que posteriormente deba reconciliarse con ese documento. En [Markora](https://osmanjimenez.github.io/Markora/), proyecto público de Osman Jimenez, esta relación se establece mediante el número de línea de origen.

Analizamos el código público del commit `18d2292d8e0fb2ca536ff64e9053d652c5f6ad07` y ejecutamos el transformador de tareas original con Node.js 24.24.0, sin instalar las dependencias de la aplicación. Las dieciséis comprobaciones sobre texto sintético incluyen tanto garantías útiles como límites del algoritmo. No son una prueba de extremo a extremo de Angular, el editor, el navegador, IndexedDB ni el sistema de guardado.

## Qué diferencia una casilla visual de una tarea editable

La especificación [GitHub Flavored Markdown](https://github.github.com/gfm/#task-list-items-extension-) define una extensión para reconocer tareas dentro de listas. La forma más habitual utiliza un guion, un espacio y un marcador entre corchetes. El marcador representa si la tarea está pendiente o completada.

```markdown
- [ ] Revisar dependencias
- [x] Ejecutar las pruebas
  - [ ] Comprobar el resultado
```

El significado del marcador es independiente de cómo se muestra el documento. Un renderizador puede producir una casilla HTML deshabilitada. Otro puede permitir que se cambie mediante el ratón, el teclado o una acción desde un menú. La especificación no establece un protocolo para modificar el documento fuente cuando ocurre esa interacción: esa responsabilidad corresponde a la aplicación.

Un fallo de arquitectura consiste en almacenar para cada tarea un booleano solo en el componente de vista previa. Cuando el Markdown se vuelve a interpretar, el componente pierde la modificación o el estado local contradice al marcador escrito en el archivo. Si hay otras acciones disponibles, como cambiar una tarea desde el editor, se crean dos canales que pueden discrepar sobre cuál de los dos estados es válido.

Esta distinción importa incluso en una aplicación que no utiliza ningún servidor. La ausencia de sincronización remota elimina una clase de problemas, pero no elimina la necesidad de coordinar la representación visual, el historial de edición y el contenido que finalmente persistirá en el navegador. Si el usuario comparte el Markdown con alguien que usa otro editor, la casilla debería viajar junto con el texto del documento.

## Cómo Markora relaciona la vista previa con el origen

En el [servicio de renderizado](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/core/markdown/markdown-render.service.ts), la implementación inspecciona los tokens producidos por markdown-it. Busca contenido en línea precedido por la apertura de un párrafo y de un elemento de lista. Cuando reconoce el marcador de tarea, crea un token adicional que representa la casilla.

El renderizador obtiene la línea desde el mapa de origen que acompaña al token de lista, o utiliza el mapa del token en línea como alternativa. La numeración interna basada en cero se convierte en una línea basada en uno. La casilla generada incorpora un atributo `data-task-line` con ese número, así como el estado de marcado y una descripción accesible de la línea.

La [vista previa](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/features/workspace/components/markdown-preview.component.ts) escucha cambios de contenido. Verifica que el elemento sea una casilla HTML, comprueba que el número de línea sea entero y positivo, y emite la línea junto con el estado que el usuario ha solicitado. El [componente coordinador](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/features/workspace/workspace-shell.component.ts) transmite esos datos al almacén.

El [almacén de estado](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/core/state/workspace.store.ts) obtiene el documento activo, ejecuta la transformación sobre su contenido y solicita la actualización solo cuando el texto resultante es diferente. No necesita buscar la frase que aparece al lado de la casilla: conoce la posición que el renderizador le asignó.

Esta división permite probar cada responsabilidad sin depender de toda la aplicación. El renderizador sabe interpretar la estructura y generar referencias de origen; la vista recoge la intención del usuario; el almacén decide cómo incorporar el cambio, y el transformador trabaja exclusivamente con texto. Cada función tiene un contrato suficientemente pequeño para reproducir los problemas de manipulación del documento.

## Cambiar un carácter sin reconstruir el documento

El [transformador de tareas](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/core/markdown/checklist-transformer.ts) ofrece dos operaciones diferenciadas. Una enumera posibles tareas con su número de línea y estado; la otra recibe el Markdown, una línea y un estado deseado opcional.

La operación valida el índice, comprueba que la posición exista, recorre las líneas anteriores para reconocer cercas de código y utiliza una expresión regular anclada al inicio de la línea para comprobar el marcador. Reconoce viñetas habituales, marcadores numéricos y prefijos de cita. No decide el estado por la aparición de una equis en cualquier parte de la frase.

La elección evita reconstruir todos los elementos mediante HTML o un serializador Markdown. En una tarea como la siguiente, existen dos grupos de corchetes con propósitos diferentes:

```markdown
- [ ] Revisar [guía de instalación](https://example.com/)
```

El cambio esperado se limita al espacio del primer marcador. La referencia a la guía, las mayúsculas, la indentación y el resto del texto no deben cambiar. Una búsqueda global de corchetes, un reemplazo por el primer fragmento coincidente o una conversión de todo el HTML nuevamente a Markdown pueden modificar partes que no tienen relación con la interacción.

El transformador también acepta una solicitud explícita de estado. Si la tarea ya está marcada y se vuelve a solicitar el estado marcado, devuelve el Markdown sin cambiarlo. Esta propiedad de idempotencia resulta apropiada para eventos repetidos: establecer un booleano concreto tiene un significado más estable que invertirlo cada vez que llega una señal. Cuando el usuario utiliza un comando que debe alternar el estado, puede omitir ese argumento.

## Laboratorio reproducible con el código público

El ensayo utiliza el archivo TypeScript del commit indicado, sin modificar su implementación. Node.js 24.24.0 puede ejecutar este código, porque las anotaciones utilizadas por el módulo pueden eliminarse sin transformación adicional. El repositorio debe estar en un directorio descartable; no es necesario modificar ni desplegar la aplicación.

```bash
git clone https://github.com/OsmanJimenez/Markora.git
cd Markora
git checkout --detach 18d2292d8e0fb2ca536ff64e9053d652c5f6ad07
node --version
```

Guarda el siguiente archivo como `checklists.mjs` en la raíz de esa copia. Las líneas se construyen mediante cadenas para que sea explícito qué separadores y caracteres contienen. No dependemos de que el editor de texto del lector convierta automáticamente todos los finales de línea a un formato determinado.

```js title="checklists.mjs"
import assert from 'node:assert/strict';
import {
  findTaskLines,
  toggleTaskAtLine,
} from './src/app/core/markdown/checklist-transformer.ts';

const md = [
  '- [ ] Revisar',
  '  - [ ] Subtarea',
  '- [ ] Revisar',
  '~~~markdown',
  '- [ ] Ejemplo',
  '~~~',
  '> 1. [X] Listo',
  '- [ ]sin espacio',
].join('\r\n');

assert.deepEqual(findTaskLines(md), [
  { line: 1, checked: false },
  { line: 2, checked: false },
  { line: 3, checked: false },
  { line: 7, checked: true },
]);

const changed = toggleTaskAtLine(md, 3, true);
assert.equal(
  changed,
  md.replace(
    /(- \[ \] Revisar\r\n  - \[ \] Subtarea\r\n)- \[ \] Revisar/,
    '$1- [x] Revisar',
  ),
);
assert.equal(toggleTaskAtLine(changed, 3, true), changed);
assert.equal(toggleTaskAtLine(changed, 3, false), md);
assert.equal(toggleTaskAtLine(md, 5, true), md);
assert.equal(
  toggleTaskAtLine(md, 7, false),
  md.replace('[X]', '[ ]'),
);
assert.equal(toggleTaskAtLine(md, 8, true), md);
assert.equal(toggleTaskAtLine(md, 0, true), md);
assert.equal(toggleTaskAtLine(md, 99, true), md);
assert.equal(toggleTaskAtLine(md, 2.5, true), md);

const fenced = [
  '````markdown',
  '```',
  '- [ ] Ejemplo',
  '````',
  '- [ ] Real',
].join('\n');

assert.deepEqual(findTaskLines(fenced), [
  { line: 5, checked: false },
]);
assert.equal(toggleTaskAtLine(fenced, 3, true), fenced);
```

La primera aserción verifica que no se cuentan ni el ejemplo dentro de la cerca ni el marcador que carece de un espacio antes de su descripción. La segunda comprueba la cadena completa resultante: no es suficiente buscar una equis en la salida, porque también hay que detectar cambios accidentales en otras líneas.

El fragmento con cuatro comillas invertidas abre una cerca más larga que la habitual. Una secuencia interna de tres comillas no debe cerrarla. La comprobación reproduce esa situación y verifica que solo la tarea situada después del cierre válido es reconocida.

## Resultados del ensayo y situaciones límite

El laboratorio del 24 de diciembre obtuvo las doce comprobaciones anteriores correctamente, junto con cuatro adicionales que se muestran más adelante. En el entorno utilizado Node emitió un aviso sobre el tipo de módulo del paquete al importar el archivo TypeScript, pero la ejecución terminó con código cero.

| Situación | Resultado observado |
| --- | --- |
| Dos tareas con idéntico texto | Solo cambia la tercera línea solicitada |
| Subtarea indentada | Se conserva al modificar su vecina |
| Estado solicitado igual al actual | No se altera la cadena |
| Marcador con equis mayúscula | Se reconoce y puede desmarcarse |
| Cerca de cuatro comillas | No se cierra con tres |
| Línea inexistente, cero o fraccionaria | Devuelve el documento original |
| Documento con CRLF uniforme | Se conservan sus separadores |

No se midió cuánto tarda la transformación en un documento de miles de líneas. Tampoco se ha observado ninguna de estas interacciones como un clic real en la aplicación. La función permite demostrar el comportamiento de la transformación aun cuando no dispongamos de una interfaz gráfica en el entorno de pruebas.

El siguiente bloque añade comprobaciones que documentan limitaciones del transformador. Que una prueba pase significa que se reprodujo el resultado indicado, no que ese resultado sea siempre el comportamiento deseado.

```js title="checklists.mjs (continuación)"
const mixed = '- [ ] Uno\r\n- [ ] Dos\nFin';
assert.equal(
  toggleTaskAtLine(mixed, 2, true),
  '- [ ] Uno\r\n- [x] Dos\r\nFin',
);

const indented = '    - [ ] Código';
assert.deepEqual(findTaskLines(indented), [
  { line: 1, checked: false },
]);
assert.equal(
  toggleTaskAtLine(indented, 1, true),
  '    - [x] Código',
);

const stale = '- [ ] Otra\n- [ ] Revisar';
assert.equal(
  toggleTaskAtLine(stale, 1, true),
  '- [x] Otra\n- [ ] Revisar',
);
console.log('16 comprobaciones superadas');
```

Para ejecutar ambos fragmentos basta añadir el segundo al mismo archivo y llamar a `node checklists.mjs`. Los resultados negativos comprueban tres contratos que un editor podría necesitar reforzar.

Primero, el transformador selecciona un único separador de líneas para la salida. Si encuentra CRLF, utiliza CRLF para reconstruir el texto. En un documento con separadores mezclados, los saltos LF originales se normalizan al realizar un cambio. No debe confundirse la conservación de finales uniformes con la preservación exacta de todos los caracteres de un archivo arbitrario. Para una herramienta de revisión que deba generar un diff mínimo, puede ser preferible calcular un intervalo y sustituir únicamente el marcador sin dividir y reconstruir la cadena completa.

Segundo, la expresión regular permite espacios iniciales y no implementa una gramática Markdown completa. El ejemplo de cuatro espacios al comienzo de un documento forma un bloque de código indentado según las reglas de Markdown, pero la función aislada reconoce la línea como candidata. Esto no demuestra que la interfaz ofrezca una casilla sobre ese bloque: la vista obtiene sus referencias de los tokens del renderizador, no de la mera enumeración de la función aislada. Sí demuestra que no se debería utilizar esa función como único validador semántico de una línea arbitraria.

Tercero, una línea numérica representa una posición, no una identidad duradera. Si un usuario inserta una tarea antes de que se procese un evento generado a partir de una vista anterior, el mismo número puede señalar otra tarea perfectamente válida. En el ensayo de texto sintético se reprodujo exactamente esta posibilidad. No afirmamos que ocurra durante la utilización real de Markora; el escenario muestra qué sucede si se entrega un índice obsoleto al transformador.

## Cómo reforzar el contrato sin duplicar el estado

La solución depende del tiempo que pueda pasar entre la interpretación del Markdown y la aplicación de un cambio. Para una vista síncrona que actualiza continuamente su representación, el número de línea puede ser un identificador económico y suficiente. Si hay renderizado diferido, acciones en segundo plano o varias modificaciones simultáneas, interesa asociar el evento a una revisión del documento.

Una propuesta de evolución consiste en incluir el identificador del documento, su revisión y la línea de origen en cada evento. El receptor compara primero la identidad y revisión de origen con las actuales. Si no coinciden, solicita volver a renderizar o remapear la posición mediante el historial de ediciones, en vez de aplicar el cambio a ciegas. No sirve buscar un título idéntico en el documento porque precisamente puede haber duplicados. Tampoco basta comparar el estado anterior de una casilla: dos tareas pueden estar pendientes y tener el mismo texto.

Para un editor integrado con CodeMirror, las [transacciones de estado](https://codemirror.net/docs/ref/#state.Transaction) permiten representar cambios delimitados en el texto. Un diseño basado en intervalos de caracteres puede aprovechar mecanismos de mapeo de posiciones entre versiones, sin obligar a mantener una lista de tareas independiente. El estado de una casilla sigue derivándose del Markdown. Si se utiliza esta estrategia, la actualización de un marcador debe incorporarse a la misma historia de edición que el cambio escrito a mano; de otro modo, deshacer la interacción podría comportarse de forma inesperada.

Estas ideas describen una posible evolución, no funciones adicionales verificadas del proyecto. Antes de implementarlas conviene medir qué problemas necesita resolver realmente la aplicación. Un editor pequeño con vista sincronizada no necesita un sistema de identificadores persistentes para cada tarea si nunca conserva referencias fuera de la revisión actual. Esa complejidad se justifica cuando la navegación, selección o colaboración requieren mantener la identidad incluso después de reorganizar el documento.

## Pruebas de integración que aportan evidencia diferente

Una segunda fase de pruebas debería abrir una copia de la aplicación con un documento descartable. Su objetivo no sería repetir los dieciséis casos del transformador, sino verificar cómo se coordinan las capas que no fueron ejecutadas en este laboratorio.

Es útil empezar por el caso más fácil de confundir: dos líneas idénticas con diferente posición. Conviene marcar la segunda desde la vista previa y comprobar el texto completo que presenta el editor. Después, cambiar manualmente el marcador de la primera y verificar que la vista actualiza ambas casillas correctamente. El recuento de tareas completadas también debería concordar con los marcadores que realmente interpreta el renderizador.

Otra prueba relevante es insertar una línea entre dos tareas antes de efectuar la siguiente interacción. Si existe retraso en el renderizado, hay que confirmar que el evento se resuelve contra el origen correcto o se rechaza con una actualización de vista. Una prueba de navegación debe verificar que una casilla perteneciente al documento anterior nunca termine modificando el documento recién seleccionado.

Finalmente, un ensayo de persistencia debe guardar, cerrar y volver a abrir la aplicación con la misma copia de prueba. Al exportar el archivo, una comparación de texto permite comprobar que lo que se escribe en disco refleja las decisiones del usuario. La guía sobre [importación y exportación local en Markora](/posts/markora-importar-exportar-markdown-local/) aborda por separado las fronteras entre bytes de archivo y texto de trabajo; no conviene extrapolar esas pruebas a la sincronización de casillas.

La decisión práctica es mantener una operación acotada, explícita e inspeccionable. Una lista de tareas no requiere un segundo modelo de verdad ni un parser personalizado para cada detalle del documento. Reutilizar la información de origen que proporciona el renderizador, validar el cambio y enviarlo al almacén permite implementar una interacción útil sin abandonar Markdown como formato compartible. Los casos de separadores mezclados, código indentado y referencias desactualizadas indican dónde invertir esfuerzo si se necesita una garantía más estricta.
