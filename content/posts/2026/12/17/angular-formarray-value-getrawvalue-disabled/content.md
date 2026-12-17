Si una fila deshabilitada desaparece de `formArray.value`, no reconstruyas su identidad usando el índice del resultado. Cuando el arreglo sigue habilitado, Angular reúne los valores de las filas habilitadas y la posición puede cambiar. Para un envío que debe conservar filas e identificadores, lee `getRawValue()` y transforma ese resultado en el contrato de la API. Si solo quieres guardar las filas editables, recorre los controles, filtra según la política de tu pantalla y conserva el ID de cada fila. Son dos decisiones distintas.

El caso de esta guía es una configuración de notificaciones con tres canales. El canal central está bloqueado por una política de ejemplo y conserva su destino. El formulario no debe perderlo al guardar el conjunto completo ni confundirlo con el canal siguiente. La prueba es un modelo de formularios reactivos sin interfaz, ejecutado con Angular Forms 21.0.0 y Node.js 24.24.0; no prueba comportamiento de plantilla, navegador ni servidor.

## La fila existe aunque no salga en value

Un `FormArray` mantiene una secuencia de controles. Deshabilitar un grupo de esa secuencia no lo elimina: sigue disponible en la colección `controls` y conserva sus datos. Sin embargo, cuando hay otros hermanos habilitados, la vista agregada `value` no incluye ese grupo. Si las tres filas son A, B y C y se deshabilita B, obtienes A y C. El segundo elemento de `value` viene de C, pero el segundo control sigue siendo B. No hay un hueco vacío que haga visible el desajuste.

Ese detalle importa si tienes identificadores en una lista separada, como sucede en formularios que muestran metadatos por fila. Un `map((item, i) => ...)` que una los valores con `configOriginal[i].id` podría construir un objeto con el ID de B y el destino de C. La compilación no lo detecta. Tanto B como C tienen campos con los mismos tipos, y el índice utilizado es válido en los dos arreglos. El error se produce al tratar el orden como identidad, incluso si la estructura nunca llega a lanzar una excepción.

Hay otro nivel de omisión: puedes dejar una fila habilitada y deshabilitar solo su control de identificador. En ese caso la fila sigue apareciendo, pero dentro de su valor agregado falta ese campo. Esa diferencia explica por qué el tipo de un `FormGroup.value` permite campos opcionales aunque los controles sean no anulables. No es un fallo de inferencia. El valor de un control puede ser una cadena y el campo puede estar ausente del agregado al mismo tiempo. La [guía de formularios tipados](https://angular.dev/guide/forms/typed-forms) explica esa distinción.

## Reproduce las dos omisiones con tres canales

En un proyecto de pruebas vacío instala `@angular/forms@21.0.0` y `@angular/compiler@21.0.0` con npm. Guarda esto en `canales.mjs` y ejecútalo con `node canales.mjs`. La importación del compilador habilita el entorno de este ejemplo directo en Node. No es una recomendación para añadir esa importación al código de una aplicación Angular que ya se construye con su compilador.

~~~js
import '@angular/compiler';
import assert from 'node:assert/strict';
import { FormArray, FormControl, FormGroup } from '@angular/forms';

function canal(id, destino) {
  return new FormGroup({
    id: new FormControl(
      { value: id, disabled: true },
      { nonNullable: true },
    ),
    destino: new FormControl(destino, { nonNullable: true }),
  });
}

const a = canal('a', 'correo');
const b = canal('b', 'sms');
const c = canal('c', 'push');
const canales = new FormArray([a, b, c]);
b.disable();

assert.deepEqual(canales.value, [
  { destino: 'correo' }, { destino: 'push' },
]);
assert.equal(canales.at(1), b);
assert.equal(canales.at(1).getRawValue().id, 'b');

const todos = canales.getRawValue();
assert.deepEqual(todos, [
  { id: 'a', destino: 'correo' },
  { id: 'b', destino: 'sms' },
  { id: 'c', destino: 'push' },
]);
assert.deepEqual(canales.controls.filter(r => r.enabled)
  .map(r => r.getRawValue().id), ['a', 'c']);

canales.disable();
assert.deepEqual(canales.value, todos);
assert.equal(canales.disabled, true);
console.log('OK: filas, campos e identificadores comprobados');
~~~

La primera aserción comprueba las dos pérdidas en una sola llamada: no sale B y tampoco salen los identificadores de A y C, porque esos controles individuales están deshabilitados. Las dos siguientes distinguen la segunda posición del formulario de la segunda posición de la lista que devuelve `value`. Si necesitas mostrar un mensaje asociado a B o inspeccionar esa fila, debes referirte al grupo real, no al segundo objeto agregado. El resultado bruto conserva las tres posiciones y sus identificadores.

La última parte añade un control importante. Cuando toda esa rama se deshabilita, no debes asumir que `value` significa «filas editables». En este montaje, al deshabilitar el arreglo también se deshabilitan sus grupos descendientes, y `value` incluye los tres objetos completos, tal como comprueba el ejemplo. El [contrato de FormArray](https://angular.dev/api/forms/FormArray) documenta qué agrega `value` y cómo se diferencia de `getRawValue()`. Usar el agregado como filtro de permisos produciría un resultado distinto al que sugería la prueba con una sola fila bloqueada.

## Construye el objeto de envío según la operación

Piensa primero en qué significa omitir una fila en tu API. Un reemplazo completo de la configuración puede interpretar la ausencia de B como que hay que borrarla. Una actualización parcial puede leer esa ausencia como «no cambiar B». Otro servidor puede rechazar toda la solicitud si recibe un elemento bloqueado, incluso cuando coincide con el previamente almacenado. Ninguna variante se deduce de cómo implementa Angular sus formularios. Define la semántica antes de escoger el método de lectura.

Para un reemplazo que acepte reenviar los bloqueados sin modificarlos, el resultado bruto sirve como punto de partida. Expón solo las claves permitidas: por ejemplo, `canales.getRawValue().map(({ id, destino }) => ({ id, destino }))`. Este mapeo parece reiterativo mientras el formulario tenga solo dos campos. Cuando llegue un campo de búsqueda temporal, una etiqueta para mostrar o una copia auxiliar de un valor anterior, la función delimita qué se envía. Idealmente devuelve un tipo de solicitud independiente, en vez de exportar de la vista el tipo inferido del formulario.

Para una operación que solo acepte cambios en filas editables, comienza desde los controles, no desde posiciones de dos arreglos independientes. Por ejemplo, `canales.controls.filter(row => row.enabled).map(row => row.getRawValue())` conserva la asociación con el identificador bloqueado. Si la operación también excluye campos individuales no editables, haz esa segunda selección explícita; el resultado bruto no la implementa. Si un formulario entero se deshabilita mientras se guarda, construye el envío antes de cambiar ese estado o deriva los permisos del modelo de dominio. De lo contrario puedes obtener una lista vacía después de bloquear la interfaz para evitar dobles clics.

No confundas un control deshabilitado con una autorización. Una interfaz solo puede expresar que una edición no está disponible en ese momento. El servidor aún debe verificar qué canal puede cambiarse, si el ID pertenece al conjunto y cuáles campos acepta. Es útil guardar ese contexto en el modelo de la aplicación y mantener el estado de edición separado. Así, una fila temporalmente bloqueada porque se está cargando no se convierte sin querer en una fila que el usuario jamás puede actualizar.

## No cambies el tipo para ocultar la señal

Los controles no anulables sirven cuando, por contrato, un `reset()` sin argumentos debe devolver el valor inicial y no `null`. No sirven para obligar a que `group.value.id` exista. Añadir una aserción de no nulidad en TypeScript tampoco reincorpora un campo en tiempo de ejecución. Si tu función quiere un ID obligatorio, recupéralo del estado bruto o del modelo persistido y valida que exista de acuerdo con el contrato. El error más útil es el que nombra la fila que quedó sin identidad, no uno que aparece después de que el servidor intentó aplicar el cambio.

Cuando las filas se ordenen o eliminen en pantalla, conserva un ID estable y aplica cambios por ese ID al modelo persistido. El índice todavía puede servir para operar sobre un `FormArray` en ese instante, pero no debe viajar como identificador de negocio. Conviene agregar un caso que cambie el orden de entrada y confirme que destino e ID siempre viajan juntos. Si la configuración usa claves dinámicas en lugar de orden, evalúa [FormRecord](https://angular.dev/api/forms/FormRecord). Permite describir un conjunto abierto de controles homogéneos por clave; no elimina las diferencias entre el agregado y el valor bruto, pero evita que una posición sea la única referencia disponible.

Como alternativa a deshabilitar un control, un campo de texto nativo puede ser de solo lectura si quieres que siga presente en `value` y que permanezcan las reglas de validación del formulario. Esto exige revisar el elemento real: `readonly` no está disponible con el mismo significado para todos los tipos de controles y un selector personalizado puede necesitar otra interfaz. En muchos casos un identificador ni siquiera necesita ser un campo del formulario: puede vivir en la entidad con la que creas la fila. Esa separación evita mezclar datos persistentes con decisiones de interacción, a cambio de que el componente mantenga una asociación explícita entre sus controles y entidades.

## Verifica el envío, no solo el estado del formulario

En una prueba del mapeo, deshabilita una fila del medio y exige que el resultado tenga los IDs exactos en el orden esperado. Después prueba un campo individual deshabilitado, deshabilita el arreglo completo y agrega un caso en el que el usuario cambia el orden antes de guardar. Haz que dos filas tengan formas idénticas y destinos distintos; si cada una tiene un objeto radicalmente distinto, cuesta menos detectar una asociación incorrecta que en el caso real.

En la integración, inspecciona además la solicitud que se habría enviado y prueba el caso de un canal rechazado por el servidor. Un test cuya última línea sea `expect(form.valid).toBe(true)` no detecta que el objeto se construyó con el destino de otro canal. Tampoco basta probar que se enviaron dos filas: hay dos filas tanto en el envío correcto de A y C como en el que mezcló los valores de C con el ID de B. La garantía que importa es la relación entre identificador, datos y operación permitida.

Si el formulario representa una configuración completa, lee los valores brutos y transforma conscientemente. Si representa cambios parciales, selecciona filas y campos por la política de actualización. En los dos casos, un identificador estable y una prueba del objeto final hacen más por la integridad de los datos que cambiar una propiedad por otra a ciegas.

## Prueba también un cambio de elegibilidad entre lecturas

Hay otro caso que merece una prueba cuando los estados llegan de manera asíncrona: el usuario edita una fila y una regla de producto la vuelve no editable antes de guardar. No construyas el cuerpo en un evento de edición para reutilizarlo después; el estado con el que se evaluó podría estar vencido. Deriva las filas seleccionadas en el momento de confirmar y muestra qué se conservará o descartará si la transición afecta un cambio visible. Si guardas sin botón, aplica el mismo criterio al momento de emitir cada actualización, no a la instantánea inicial de la pantalla.

Para una operación por lotes, construye dos arreglos de prueba con el mismo conjunto de identificadores pero con órdenes distintos. Cambia la preferencia de una sola fila en ambos y comprueba que los objetos enviados tengan el mismo identificador y la misma preferencia, incluso si el índice visual cambió. Luego repite con esa fila deshabilitada y documenta el resultado que exige tu contrato: no enviarla para una actualización selectiva o conservarla sin cambios para un reemplazo completo. Son pruebas del mapeo, no de autorización; si un usuario no puede cambiar una preferencia, la API debe rechazarla aunque tu interfaz deshabilite bien el control.

## Fuentes

- [Angular: formularios reactivos estrictamente tipados](https://angular.dev/guide/forms/typed-forms)
- [Angular: API de FormArray](https://angular.dev/api/forms/FormArray)
- [Angular: API de FormRecord](https://angular.dev/api/forms/FormRecord)
