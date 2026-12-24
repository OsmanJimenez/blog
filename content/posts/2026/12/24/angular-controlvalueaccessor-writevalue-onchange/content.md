Un formulario reactivo recibe los datos guardados de un perfil y ejecuta `control.setValue('externo')`. El componente de edición muestra el texto correcto, pero el suscriptor de `valueChanges` recibe dos emisiones. Además, el campo aparece como modificado aunque el usuario todavía no lo haya tocado. Si ese suscriptor dispara búsquedas, validaciones remotas o persistencia automática, el coste de una mala implementación de `ControlValueAccessor` deja de ser exclusivamente visual.

El defecto habitual es llamar al callback registrado por `registerOnChange` desde `writeValue`. **El valor que el formulario entrega a la vista no debe volver al formulario como si fuese una acción del usuario.** Se puede compartir una función para actualizar el estado interno, pero la notificación externa debe reservarse a acciones que realmente representan cambios provenientes de la vista.

El 24 de diciembre de 2026 comprobamos este comportamiento con Angular 22.3.4, Node.js 24.24.0 y npm 11.21.3. El experimento utiliza un `FormControl` y una `FormControlDirective` reales, enlazados a un accesor de memoria sin interfaz gráfica. Pasaron 18 aserciones sobre valores, emisiones, estado de interacción, deshabilitación y actualización al perder el foco. No se ejecutó una plantilla Angular en un navegador ni se evaluaron Signal Forms; el alcance es el puente de los formularios reactivos clásicos.

## Cuatro operaciones, cuatro responsabilidades

`ControlValueAccessor` conecta la API de formularios con un elemento de entrada personalizado. En un selector de unidades, una caja de texto con formato, un editor rico o una calificación por estrellas, el modelo de datos debería seguir formando parte del formulario padre. El componente tiene que saber representarlo y comunicar las acciones de quien lo utiliza.

| Operación | Dirección | Responsabilidad |
| --- | --- | --- |
| `writeValue(value)` | Modelo a vista | Reflejar el valor recibido sin publicar otro cambio |
| `registerOnChange(fn)` | Registro del puente | Guardar la función que se invocará ante un cambio en la vista |
| `registerOnTouched(fn)` | Registro del puente | Guardar la función que informa de la interacción equivalente a perder el foco |
| `setDisabledState(disabled)` | Modelo a vista | Ajustar el control visual y bloquear sus acciones cuando corresponda |

El registro de estos callbacks no es una invitación a ejecutarlos inmediatamente. El formulario puede entregar el valor inicial antes de que registre las funciones. Por eso deben inicializarse con funciones vacías, no con variables indefinidas que provocan un error cuando se invocan demasiado pronto.

Tampoco conviene confundir el estado local con una segunda fuente de verdad. Un elemento puede almacenar temporalmente lo que el usuario está escribiendo, como ocurre al preparar un valor para `updateOn: 'blur'`, sin que ese valor haya sido adoptado aún por el formulario. Esto no significa que la vista esté desconectada; significa que el formulario tiene una política explícita sobre cuándo confirmar una edición.

Los detalles de cada responsabilidad están descritos en la [API de ControlValueAccessor](https://angular.dev/api/forms/ControlValueAccessor). La interfaz permite conectar componentes sin que el código consumidor deba conocer cómo dibujan su valor o cómo reciben las acciones del usuario.

## Cómo se origina el eco

Imaginemos un accesor que reutiliza una única función:

```ts
private applyValue(value: string) {
  this.text = value;
  this.onChange(value);
}

writeValue(value: string | null) {
  this.applyValue(value ?? '');
}

userEdited(value: string) {
  this.applyValue(value);
}
```

La reutilización parece razonable: ambas operaciones modifican un texto. El error es que `applyValue` hace dos cosas diferentes. Cambia la representación y, además, emite un mensaje hacia el formulario. La dirección de la operación se pierde en ese método común.

En un formulario reactivo clásico, un cambio que parte del modelo puede producir esta secuencia:

1. El consumidor llama a `setValue` para actualizar el valor.
2. Angular transmite el nuevo valor al accesor mediante `writeValue`.
3. El accesor interpreta esa escritura como una edición y llama a `onChange`.
4. Angular procesa esa notificación como un cambio de vista, actualiza nuevamente el control y lo puede marcar como modificado.
5. La operación de modelo original termina y notifica sus propios observadores.

No hace falta que el navegador dibuje nada dos veces para que exista el defecto. En el laboratorio, incluso un accesor que únicamente guarda texto en memoria reproduce ambas emisiones. Angular evita devolver inmediatamente al accesor el valor procedente del procesamiento de una edición en ese camino interno. No debe confundirse esa protección con una garantía general contra efectos recursivos. Si un suscriptor de `valueChanges` escribe otra vez sobre el control, por ejemplo para normalizar datos, todavía puede formar una nueva cadena de llamadas.

Un filtro `distinctUntilChanged` puede ocultar algunas repeticiones en un suscriptor concreto. No corrige el estado `dirty` ni impide que otros observadores reciban eventos incorrectos. Tampoco soluciona las ediciones de objetos que mantienen la misma referencia o las transformaciones que devuelven un valor diferente. Antes de deduplicar aguas abajo, comprueba quién produjo la notificación.

## Un accesor pequeño que mantiene las direcciones separadas

La implementación siguiente es una propuesta de integración para un campo de texto. Utiliza una señal para la representación visual y no utiliza un efecto que observe cada escritura y propague cambios al padre. Los dos métodos que cambian la señal tienen responsabilidades explícitas.

```ts title="texto-editable.component.ts"
import {
  Component,
  forwardRef,
  signal
} from '@angular/core';
import {
  ControlValueAccessor,
  NG_VALUE_ACCESSOR
} from '@angular/forms';

@Component({
  selector: 'app-texto-editable',
  standalone: true,
  template: `
    <label>
      Nombre
      <input
        [value]="text()"
        [disabled]="disabled()"
        (input)="userEdited($event)"
        (blur)="onBlur()"
      />
    </label>
  `,
  providers: [{
    provide: NG_VALUE_ACCESSOR,
    useExisting: forwardRef(() => TextoEditableComponent),
    multi: true
  }]
})
export class TextoEditableComponent
  implements ControlValueAccessor {

  readonly text = signal('');
  readonly disabled = signal(false);

  private change: (value: string) => void = () => {};
  private touch: () => void = () => {};

  writeValue(value: unknown): void {
    this.text.set(typeof value === 'string' ? value : '');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.change = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.touch = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  userEdited(event: Event): void {
    if (this.disabled()) return;
    const next = (event.target as HTMLInputElement).value;
    this.text.set(next);
    this.change(next);
  }

  onBlur(): void {
    this.touch();
  }
}
```

El proveedor `NG_VALUE_ACCESSOR` identifica la instancia del componente como accesor. `useExisting` evita crear otra instancia y `multi: true` conserva el carácter múltiple del token. Estos detalles son importantes cuando el componente se utiliza con `[formControl]` o `formControlName`.

La comprobación de tipo dentro de `writeValue` es una política concreta: un valor desconocido se representa mediante texto vacío. No intenta corregir automáticamente el modelo. Si el consumidor utiliza un control numérico por accidente, el formulario seguirá conservando ese número hasta que una acción explícita solicite cambiarlo. Un componente de producción puede preferir documentar ese caso y lanzar un error de desarrollo, pero no debería modificar silenciosamente el formulario desde una escritura de representación.

Para una máscara de moneda, el criterio sería parecido, aunque el valor mostrado y el valor emitido sean diferentes. El modelo puede contener un número y el campo mostrar una cadena localizada. Una escritura programática formatea el número; una edición de la vista lo interpreta y comunica el resultado de acuerdo con las reglas de la aplicación. Confundir ambas funciones convierte cada formateo en una nueva edición.

## Laboratorio: el formulario real detecta el eco

El experimento utiliza las clases de formularios del mismo paquete que usaría una aplicación, sin TestBed, renderizado o inyección de dependencias de una plantilla. Se crea directamente una directiva reactiva y se le asigna un accesor de memoria. El constructor de la directiva puede cambiar entre versiones: la prueba es deliberadamente específica de la versión instalada y no es una recomendación para inicializar directivas manualmente en producción.

En una carpeta aislada instala las versiones:

```bash
npm install @angular/core@22.3.4 @angular/forms@22.3.4 @angular/compiler@22.3.4 @angular/common@22.3.4 rxjs
```

Guarda el siguiente ejemplo como `lab.mjs`. La importación del compilador permite utilizar las clases parcialmente compiladas de Angular sin un proyecto construido con el CLI.


```js title="lab.mjs"
import '@angular/compiler';
import { FormControl, FormControlDirective } from '@angular/forms';
import { SimpleChange } from '@angular/core';
import assert from 'node:assert/strict';

class MemoryInput {
  constructor(echo = false) {
    this.echo = echo;
    this.value = '';
    this.disabled = false;
    this.change = () => {};
    this.touch = () => {};
  }
  writeValue(value) {
    this.value = value ?? '';
    if (this.echo) this.change(this.value);
  }
  registerOnChange(fn) { this.change = fn; }
  registerOnTouched(fn) { this.touch = fn; }
  setDisabledState(value) { this.disabled = value; }
  userInput(value) {
    if (this.disabled) return;
    this.value = value;
    this.change(value);
  }
  blur() { this.touch(); }
}

function setup(echo, updateOn = 'change') {
  const control = new FormControl('inicio', { updateOn });
  const input = new MemoryInput(echo);
  const directive = new FormControlDirective(
    [], [], [input], null, 'always'
  );
  directive.form = control;
  directive.ngOnChanges({
    form: new SimpleChange(undefined, control, true)
  });
  const seen = [];
  control.valueChanges.subscribe(v => seen.push(v));
  return { control, input, seen, directive };
}
const correct = setup(false);
correct.control.setValue('externo');
assert.deepEqual(correct.seen, ['externo']);
assert.equal(correct.input.value, 'externo');
assert.equal(correct.control.pristine, true);
correct.input.userInput('manual');
assert.deepEqual(correct.seen, ['externo', 'manual']);
assert.equal(correct.control.dirty, true);
assert.equal(correct.control.touched, false);
correct.input.blur();
assert.equal(correct.control.touched, true);
correct.control.reset();
assert.equal(correct.input.value, '');
assert.equal(correct.control.value, null);
correct.control.disable();
correct.input.userInput('ignorado');
assert.equal(correct.input.value, '');
assert.equal(correct.input.disabled, true);
const broken = setup(true);
broken.control.setValue('externo');
assert.deepEqual(broken.seen, ['externo','externo']);
assert.equal(broken.control.dirty, true);
console.log('eco', broken.seen, 'dirty', broken.control.dirty);
broken.control.setValue('silencioso', {emitEvent: false});
assert.deepEqual(broken.seen, ['externo','externo','silencioso']);
const blur = setup(false,'blur');
blur.input.userInput('pendiente');
assert.equal(blur.control.value,'inicio');
assert.deepEqual(blur.seen,[]);
blur.input.blur();
assert.equal(blur.control.value,'pendiente');
assert.deepEqual(blur.seen,['pendiente']);
console.log('correcto', correct.seen, 'blur', blur.seen);
for (const x of [correct, broken, blur]) x.directive.ngOnDestroy();
console.log('18 assertions passed');
```

Ejecuta `node lab.mjs`. En el laboratorio se obtuvo:

```text
eco [ 'externo', 'externo' ] dirty true
correcto [ 'externo', 'manual', null, null ] blur [ 'pendiente' ]
18 assertions passed
```

La salida de la variante correcta contiene dos valores nulos, pero no corresponde al mismo defecto: uno procede de `reset()` y el otro de `disable()`. Según la documentación de [FormControl](https://angular.dev/api/forms/FormControl), deshabilitar un control también puede notificar `valueChanges` y `statusChanges` cuando no se establece `emitEvent: false`. El historial correcto no debe interpretarse como una obligación de emitir únicamente cuando cambia el contenido del campo. Cada prueba necesita aislar la operación que pretende verificar.

En la variante con eco, por el contrario, las dos emisiones con el texto externo aparecen después de una sola llamada a `setValue`. El control también pasa a `dirty`, porque Angular procesa una actualización como si proviniera de la vista. La comparación demuestra por qué mirar únicamente el texto renderizado sería una verificación insuficiente.

La prueba también establece un límite importante: ejecutar la llamada correcta con una opción de formulario no sustituye la responsabilidad del accesor. En la variante defectuosa, la llamada siguiente añade una emisión al historial, pese a que la llamada externa pide silenciar los eventos:

```ts
control.setValue('silencioso', { emitEvent: false });
```

La opción silencia la operación del modelo, pero el accesor defectuoso inicia otra operación de actualización por la vía de la edición. En formularios reactivos clásicos, la opción `emitModelToViewChange: false` omite la notificación a la vista para esa llamada, pero utilizarla como parche general dejaría el componente sin actualizar. La solución debe preservar tanto la representación como el silencio esperado.

## Distinguir touched, dirty y el momento de confirmar el valor

Es frecuente que un componente invoque tanto `onChange` como `onTouched` cada vez que recibe un carácter. En un campo nativo, sin embargo, la modificación del texto y la pérdida de foco son acciones diferentes. El formulario puede mostrar errores al salir del campo y no mientras la persona sigue introduciendo el valor.

Esta distinción cambia también el comportamiento funcional cuando se configura `updateOn: 'blur'`. En el laboratorio, el accesor recibe el texto «pendiente» y lo refleja internamente, pero el modelo conserva «inicio» hasta que se llama al callback de interacción. En ese momento, Angular adopta el valor pendiente y notifica una sola vez al suscriptor. Si el accesor llamase al callback de interacción durante cada edición, adelantaría la confirmación.

En un selector compuesto por dos botones y un campo, perder el foco de un botón para entrar en otro elemento del mismo control no siempre equivale a abandonar el selector. Puede ser necesario escuchar `focusout` y comprobar si el nuevo destino se encuentra todavía dentro de sus límites. En un sistema de selección visual, una acción de interacción completa podría ser seleccionar y cerrar el desplegable. La convención tiene que coincidir con lo que el usuario percibe como una edición terminada.

Para un acceso por teclado, es esencial probar el mismo recorrido que con el ratón. Si solo se informa de interacción mediante clic, una persona que usa Tab y Enter podría no activar el mismo estado de validación. No todas las políticas requieren una prueba adicional de navegador, pero los controles compuestos sí necesitan una verificación real de foco y teclado antes del despliegue.

## Deshabilitar y reiniciar sin publicar cambios espurios

El estado deshabilitado pertenece al formulario. Un accesor que únicamente cambia el color de sus botones sigue permitiendo acciones. El ejemplo propuesto utiliza el atributo nativo `disabled` y una comprobación adicional en el método de edición. En un componente basado en elementos que no incluyen ese comportamiento nativo, hay que controlar también teclado, eventos de puntero y cualquier mecanismo alternativo de edición.

`setDisabledState` recibe un booleano; no debe llamar por su cuenta a `control.disable()`, ni publicar un valor diferente. El formulario es quien decide si activa o desactiva el campo y cómo se integra en el valor del grupo. Ese segundo aspecto se explica en la guía de [value y getRawValue en FormArray](/posts/angular-formarray-value-getrawvalue-disabled/).

La opción [SetDisabledStateOption](https://angular.dev/api/forms/SetDisabledStateOption) también diferencia el comportamiento de compatibilidad legado y el que comunica siempre el estado al enlazar el accesor. Implementar el método de manera idempotente permite que el componente represente tanto `true` como `false` correctamente, incluso si recibe un mismo estado varias veces.

Los reinicios merecen otra prueba separada. Un `FormControl<string | null>` puede recibir `null` al reiniciarse; un control no nullable seguirá la política de su inicialización. La interfaz CVA no traslada automáticamente esa garantía de tipos al componente. No es seguro ejecutar operaciones de cadena como `trim()` sin manejar primero el valor susceptible de ser nulo. La vista puede representar el valor vacío mientras el modelo mantiene la distinción entre cadena vacía y ausencia de dato.

## Cuando el componente contiene su propio formulario

Un accesor compuesto puede utilizar un grupo reactivo interno. No es necesario descartar esa arquitectura si facilita la validación y permite separar campos de una dirección, un rango de fechas o una configuración. El peligro está en suscribir las emisiones del grupo y llamar al callback externo incluso cuando el grupo se actualiza como respuesta a `writeValue`.

Una propuesta para ese caso es actualizar el grupo interno con `emitEvent: false` durante una escritura programática. Después, una única suscripción comunica las ediciones genuinas al formulario padre. Esa suscripción necesita limpieza al destruir el componente; también conviene silenciar los eventos que procedan de la deshabilitación o reactivación interna para evitar representar un cambio de disponibilidad como cambio de valor.

Otra alternativa es utilizar los controles del formulario padre directamente, en lugar de envolverlos con un accesor único. Para una sección de varios campos que requiere validaciones independientes, esta opción hace más visibles las responsabilidades de cada control. Para una unidad de dato que tiene significado propio, un CVA puede proporcionar una interfaz más estable. No hay que implementar uno simplemente porque el componente tiene estilo visual personalizado.

Con bibliotecas de editores ajenas a Angular, el análisis cambia ligeramente. Algunas emiten eventos tanto ante una interacción humana como ante una llamada programática que sustituye su contenido. Si ofrecen metadatos de origen o una opción para escribir silenciosamente, utilízalos para evitar el eco. Una bandera temporal solo es válida si la biblioteca garantiza que la notificación es síncrona; si puede notificar de forma diferida, la bandera podría haberse restaurado antes de recibir el evento. No conviertas una suposición sobre el orden de llamadas en la base de la integración.

## Qué comprobar en una prueba de componente real

El laboratorio prueba el comportamiento de la directiva y del modelo en memoria, pero no verifica la plantilla propuesta. Para pasar de ese contrato a una prueba de integración, monta un componente anfitrión que importe `ReactiveFormsModule`, renderice el componente y le asigne un control real. A continuación, verifica de manera independiente:

- Inicializar el control y escribir un nuevo valor desde el padre: el elemento refleja el valor, el campo conserva su estado pristine y el historial de emisiones contiene una única actualización.
- Ejecutar una escritura silenciosa: el valor visual se actualiza, pero no se incrementa el historial de eventos.
- Editar mediante el elemento de interfaz: el modelo recibe el dato, y se comprueba si la política configurada lo confirma inmediatamente o espera a perder el foco.
- Salir del elemento usando Tab: se establece el estado touched, sin una emisión duplicada del valor cuando no hay ninguna edición pendiente.
- Reiniciar el formulario: la representación se limpia o adopta el valor inicial según corresponda; se restauran los estados de interacción.
- Deshabilitar y volver a habilitar el campo: la interacción se bloquea y se recupera, mientras el modelo no recibe cambios inventados por el accesor.

Una prueba automatizada que solo compara el valor final puede aprobar una implementación con eco. Guarda también las emisiones y sus órdenes, comprueba las propiedades del formulario y mantén las pruebas de interacción separadas. Así podrás mejorar la máscara, cambiar el elemento nativo por otro componente o introducir una señal para la presentación sin alterar inadvertidamente el contrato de formularios.

Las animaciones de un control personalizado y su apariencia son libres de evolucionar. Lo que debe permanecer inequívoco es el origen de cada notificación. Representar una decisión tomada en otro lugar y comunicar una decisión tomada por el usuario son operaciones diferentes, incluso cuando modifican exactamente el mismo texto.
