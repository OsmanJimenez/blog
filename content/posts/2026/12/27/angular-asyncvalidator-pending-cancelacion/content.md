Un usuario escribe `sol` en un formulario de registro. El navegador consulta si ese nombre está disponible, pero antes de recibir la respuesta el usuario lo cambia por `luna`. La consulta anterior termina más tarde y dice que el nombre está ocupado. ¿Debe aparecer un error en el campo actual? No: ese resultado corresponde a otro valor. Y mientras llega la respuesta para `luna`, tampoco podemos asegurar que el formulario sea válido.

En los formularios reactivos de Angular, un `AsyncValidatorFn` se evalúa como parte del ciclo de validación del control. Angular reemplaza la suscripción de una validación asíncrona en curso cuando vuelve a validar un nuevo valor. Durante la espera el control puede estar en estado `PENDING`; en ese estado tanto `valid` como `invalid` son falsos. Si el botón de registro depende únicamente de `form.invalid`, hay una ventana en la que se puede activar el envío sin haber concluido la comprobación.

El objetivo es que solo la respuesta pertinente determine el resultado, distinguir un nombre ocupado de un fallo de comprobación y mostrar la espera.

:::note
El laboratorio de esta guía ejecutó 39 aserciones con Angular 22.3.4, RxJS 7.8.2 y Node.js 24.24.0. Utiliza los controles reales de Angular y observables sintéticos, sin conexión a un servidor ni montaje de una interfaz. No mide latencia de red ni verifica la cancelación de una petición HTTP real.
:::

## Qué significa PENDING y cuándo aparece

Los cuatro estados del control son mutuamente excluyentes.

| Estado | `valid` | `invalid` | Qué representa |
| --- | --- | --- | --- |
| `VALID` | Sí | No | Las comprobaciones han producido un resultado válido |
| `INVALID` | No | Sí | Existe una regla incumplida |
| `PENDING` | No | No | Falta un resultado de validación |
| `DISABLED` | No | No | El control está deshabilitado y excluido de sus comprobaciones |

El campo puede superar la comprobación de formato, tener `errors === null` y seguir esperando. Mostrar una marca verde en ese punto presentaría una confirmación que aún no existe.

Angular ejecuta los validadores síncronos antes de los asíncronos. Si un identificador exige entre tres y veinte letras minúsculas o dígitos, no hace falta consultar una cadena vacía o demasiado corta; la operación costosa empieza al superar las reglas locales.

En un `FormGroup`, un hijo pendiente puede llevar al grupo a `PENDING`. El estado global depende además de las reglas del propio grupo y de los otros controles; no es necesario inferirlo contando manualmente las peticiones. Decide el envío con el estado del grupo y conserva el estado del campo para explicar al usuario qué se está comprobando.

## Una validación nueva reemplaza a la anterior

Un `AsyncValidatorFn` devuelve una promesa o un observable que produce `null` si el dato cumple la regla, o un objeto de errores si la incumple. El control vuelve a iniciar la validación cuando corresponde según su estrategia de actualización.

El laboratorio crea una fuente controlable por suscripción, conserva el valor de origen y simula una respuesta tardía para registrar la liberación de la suscripción previa.

```js title="validacion.mjs"
import '@angular/compiler';
import assert from 'node:assert/strict';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { Observable, Subject, EMPTY, NEVER, of, timer,
  map, switchMap, timeout, catchError } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

let count = 0;
const eq = (actual, esperado) => {
  assert.deepEqual(actual, esperado);
  count++;
};

const canales = new Map();
const liberados = [];
const iniciados = [];
const control = new FormControl('', {
  nonNullable: true,
  validators: [Validators.required, Validators.minLength(3)],
  asyncValidators: c => new Observable(sub => {
    const valor = c.value;
    iniciados.push(valor);
    canales.set(valor, sub);
    return () => liberados.push(valor);
  }),
});
const form = new FormGroup({ name: control });
const estados = [];
control.statusChanges.subscribe(s => estados.push(s));

eq(control.status, 'INVALID');
eq(iniciados, []);

control.setValue('sol');
eq(control.status, 'PENDING');
eq(form.status, 'PENDING');
eq(control.valid, false);
eq(control.invalid, false);
eq(control.errors, null);

control.setValue('luna');
eq(liberados, ['sol']);
eq(iniciados, ['sol', 'luna']);

// El origen anterior intenta emitir después de la cancelación.
canales.get('sol').next({ taken: true });
canales.get('sol').complete();
eq(control.status, 'PENDING');
eq(control.errors, null);

canales.get('luna').next(null);
canales.get('luna').complete();
eq(control.status, 'VALID');
eq(form.status, 'VALID');
eq(liberados, ['sol', 'luna']);
eq(estados, ['PENDING', 'PENDING', 'VALID']);

control.setValue('sol');
eq(control.status, 'PENDING');
control.setValue('x');
eq(control.status, 'INVALID');
eq(liberados, ['sol', 'luna', 'sol']);
```

Estas 18 aserciones verifican tres transiciones importantes. El campo empieza siendo inválido y no se suscribe a una operación asíncrona. Al cambiar de `sol` a `luna`, la primera suscripción se libera, aunque la segunda continúe pendiente. Una emisión tardía de la primera fuente no instala el error `taken`. Después de que la segunda devuelve `null`, tanto el campo como su grupo son válidos.

Al volver a escribir `sol` y reemplazarlo por `x`, la suscripción se libera y el campo pasa a inválido por la longitud mínima, sin esperar una respuesta innecesaria.

La lista de eventos observada termina en `PENDING, PENDING, VALID, PENDING, INVALID`. Los dos primeros eventos son consecutivos, lo que significa que `statusChanges` expresa recálculos y no necesariamente cambios a un estado distinto. Si se usa para animar una etiqueta, se pueden evitar transiciones visuales repetidas con `distinctUntilChanged()`. No se debería usar para contar solicitudes remotas: una validación pendiente no garantiza que una petición haya salido.

La distinción se parece al problema de la [búsqueda remota con Signals y switchMap](/posts/angular-signals-rxjs-busqueda-remota-switchmap/), pero aquí Angular Forms es quien controla el ciclo de la validación. Construir otra suscripción global para cancelar resultados por fuera del validador puede duplicar responsabilidades y complicar las pruebas.

## Por qué un validador se queda pendiente indefinidamente

El contrato necesita un resultado. Una fuente que no emite, que filtra el único dato esperado o que completa sin entregar nada puede mantener la validación sin resolver.

El siguiente bloque continúa el mismo laboratorio. Compara `EMPTY`, que completa sin una emisión, con `NEVER`, que no emite ni completa. También compara proporcionar una función directamente con proporcionar una lista de validadores.

```js title="validacion.mjs — continuación"
const vacio = new FormControl('abc', {
  asyncValidators: () => EMPTY,
});
eq(vacio.status, 'PENDING');

const interminable = new FormControl('abc', {
  asyncValidators: () => NEVER,
});
eq(interminable.status, 'PENDING');

const s = new Subject();
const unico = new FormControl('abc', {
  asyncValidators: () => s,
});
eq(unico.status, 'PENDING');
s.next(null);
eq(unico.status, 'VALID');
s.complete();

const s2 = new Subject();
const combinado = new FormControl('abc', {
  asyncValidators: [() => s2, () => of(null)],
});
eq(combinado.status, 'PENDING');
s2.next(null);
eq(combinado.status, 'PENDING');
s2.complete();
eq(combinado.status, 'VALID');
```

Las siete aserciones pasan en la versión probada. La función individual puede actualizar la validez al emitir un resultado, incluso antes de completar su fuente. En cambio, la composición de varios validadores espera que finalicen las fuentes que intervienen para combinar sus resultados. Así, un validador individual puede comportarse de otra forma al integrarse en una lista.

No conviene aprovechar esa particularidad de implementación para mantener un flujo abierto. La recomendación sólida es devolver un observable finito que produzca exactamente una decisión para cada ejecución. Si puede completar sin datos, utiliza `first()` y captura el error resultante, o un valor alternativo deliberado mediante `defaultIfEmpty`. `take(1)` limita las emisiones, pero por sí solo no transforma una fuente vacía en una decisión.

Hay otro patrón frecuente: devolver `control.valueChanges` desde el propio validador. Aunque se agregue un `debounceTime`, el flujo está ligado a una fuente continua de cambios. Depende de cuándo se emita el valor, puede no recibir ninguna entrada en ciertas actualizaciones silenciosas y necesita un mecanismo adicional para finalizar. El enfoque más pequeño es capturar el valor que se está validando en ese momento y crear una operación independiente. De ese modo el alcance temporal del dato coincide con el alcance de la suscripción que Angular administra.

## Una promesa no permite deducir que el trabajo se detuvo

Una promesa también satisface el contrato de `AsyncValidatorFn`. Angular puede ignorar su resultado si una validación posterior la sustituyó. Sin embargo, una promesa ordinaria no incluye un mecanismo de cancelación de su ejecutor. La operación que la creó puede seguir realizando trabajo aunque nadie espere su resultado.

```js title="validacion.mjs — promesas"
const resolver = new Map();
const efectos = [];
const conPromesa = new FormControl('', {
  validators: Validators.required,
  asyncValidators: c => new Promise(resolve => {
    const valor = c.value;
    resolver.set(valor, error => {
      efectos.push(valor);
      resolve(error);
    });
  }),
});

conPromesa.setValue('sol');
conPromesa.setValue('luna');
resolver.get('sol')({ taken: true });
await Promise.resolve();
eq(conPromesa.status, 'PENDING');
eq(conPromesa.errors, null);
eq(efectos, ['sol']);

resolver.get('luna')(null);
await Promise.resolve();
eq(conPromesa.status, 'VALID');
eq(efectos, ['sol', 'luna']);
```

Las cinco aserciones muestran que el efecto asociado a `sol` sí se ejecutó, pero no modificó el estado del formulario; la comprobación de `luna` seguía pendiente. No son dos formas equivalentes de liberar una operación. Con un observable cuyo productor implemente una limpieza efectiva, la desuscripción permite liberar recursos. Con una promesa podemos diseñar un mecanismo de aborto externo, aunque ya no lo proporciona automáticamente el hecho de devolverla.

La documentación de Angular indica que sus observables de `HttpClient` abortan una solicitud en curso al desuscribirse. Eso es útil si se devuelve directamente esa cadena al control. No constituye una garantía de que el servidor no haya recibido la solicitud o no haya ejecutado su propia lógica. Por esa razón un validador de disponibilidad debería hacer una consulta sin efectos de escritura, no reservar nombres ni crear registros como consecuencia de cada tecla. Un observable compartido cuya fuente sigue activa también puede tener un ciclo de vida diferente, tal como se explica en [shareReplay y refCount](/posts/angular-rxjs-sharereplay-refcount-cache/).

## Elegir entre validar al escribir, perder el foco o enviar

Validar con cada cambio no obliga a consultar el servidor con cada tecla. Si el usuario tarda algunas décimas en terminar de escribir, podemos aplazar la operación remota hasta que transcurra un breve intervalo sin nuevas actualizaciones. Como Angular sustituye la suscripción anterior, se cancela también el temporizador que aún no inició la consulta.

En el laboratorio se utiliza un reloj virtual del `TestScheduler`, así que los tiempos son deliberados y no dependen de la velocidad de ejecución de la máquina.

```js title="validacion.mjs — temporizador y plazo"
const reloj = new TestScheduler((a, b) => assert.deepEqual(a, b));
const peticiones = [];

const conEspera = new FormControl('', {
  validators: Validators.required,
  asyncValidators: c => {
    const valor = c.value;
    return timer(30, reloj).pipe(
      switchMap(() => {
        peticiones.push(valor);
        return timer(10, reloj).pipe(
          map(() => valor === 'sol' ? { taken: true } : null),
        );
      }),
    );
  },
});

reloj.schedule(() => conEspera.setValue('sol'), 0);
reloj.schedule(() => conEspera.setValue('luna'), 10);
reloj.schedule(() => {
  eq(conEspera.status, 'PENDING');
  eq(peticiones, []);
}, 20);
reloj.schedule(() => {
  eq(peticiones, ['luna']);
  eq(conEspera.status, 'PENDING');
}, 45);
reloj.flush();
eq(conEspera.status, 'VALID');
eq(peticiones, ['luna']);

const relojPlazo = new TestScheduler((a, b) => assert.deepEqual(a, b));
const conPlazo = new FormControl('sol', {
  asyncValidators: () => NEVER.pipe(
    timeout({ first: 50, scheduler: relojPlazo }),
    catchError(() => of({ unavailable: true })),
  ),
});
eq(conPlazo.status, 'PENDING');
relojPlazo.flush();
eq(conPlazo.status, 'INVALID');
eq(conPlazo.errors, { unavailable: true });

console.log('Aserciones superadas:', count);
```

Las nueve aserciones restantes pasan: seis prueban el reemplazo de la espera virtual y tres prueban el límite de espera. En el primero, la nueva entrada llega diez unidades de tiempo después de la anterior. Antes de que venza el temporizador original no se inicia ninguna consulta; al final, solo se registra `luna`. En el segundo, una fuente que nunca responde genera un error de disponibilidad cuando supera el plazo, en vez de mantener el campo pendiente.

Los plazos virtuales no son mediciones ni recomendaciones universales.

| Estrategia | Ventaja | Coste o límite |
| --- | --- | --- |
| `updateOn: 'change'` con espera cancelable | Retroalimentación antes de abandonar el campo; evita muchos disparos intermedios | El estado permanece pendiente durante la espera y necesita mensajes acordes |
| `updateOn: 'blur'` | Reduce solicitudes mientras se escribe sin temporizadores adicionales | La comprobación comienza al salir del campo; el modelo puede conservar temporalmente el valor anterior |
| `updateOn: 'submit'` | Concentra la comprobación al intentar enviar | El intento inicial puede iniciar validación pendiente; debe coordinarse el posterior envío válido |

En las dos últimas alternativas, la estrategia se refiere a actualizaciones provenientes del formulario, no a posponer cualquier llamada programática a `setValue()`. El laboratorio usa únicamente el API programático y no ensaya eventos de teclado, foco ni envío de un formulario real.

Para identificadores únicos, un valor inicial entre 250 y 400 milisegundos facilita la prueba de una espera después de escribir. Ajusta ese intervalo observando número de consultas, abandono del formulario y tiempo hasta que el usuario recibe una respuesta útil en un entorno autorizado; evita confundir un intervalo corto con una mejora de rendimiento demostrada. Si el equipo no puede justificar la comprobación temprana, validar al perder el foco es una alternativa más simple.

## Aplicar el patrón a una consulta HTTP

El contrato propuesto para una API de ejemplo responde con un JSON que tiene una propiedad booleana `taken`. Los valores que cumplen el formato local pueden consultar disponibilidad. Los errores de red o una respuesta que incumpla el contrato generan `unavailable`, un error distinto al de ocupación. Este es un fragmento de integración propuesto, no el código de una API existente ni una ruta probada desde el navegador.

```ts title="username.validator.ts"
import { HttpClient } from '@angular/common/http';
import { AsyncValidatorFn, FormControl, Validators } from '@angular/forms';
import { catchError, first, map, of, switchMap, timer, timeout } from 'rxjs';

export function uniqueUsername(http: HttpClient): AsyncValidatorFn {
  return control => {
    const name = String(control.value);
    return timer(300).pipe(
      switchMap(() => http.get<unknown>('/api/usernames/availability', {
        params: { name },
      })),
      timeout({ first: 3_800 }),
      first(),
      map(body => {
        if (typeof body !== 'object' || body === null ||
            !('taken' in body) || typeof body.taken !== 'boolean') {
          return { unavailable: true };
        }
        return body.taken ? { taken: true } : null;
      }),
      catchError(() => of({ unavailable: true })),
    );
  };
}

export function createUsernameControl(http: HttpClient) {
  return new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.pattern(/^[a-z0-9]{3,20}$/),
    ],
    asyncValidators: [uniqueUsername(http)],
    updateOn: 'change',
  });
}
```

La espera sucede antes de la consulta y el plazo de 3.800 milisegundos abarca ambos. No hay un `subscribe()` oculto en el servicio ni se cambia `control.errors` desde una respuesta tardía. El tipo genérico de `HttpClient` no convierte un JSON recibido en datos fiables: la comprobación explícita permite que un objeto con `taken: 'false'` se trate como respuesta inválida.

Este ejemplo elige bloquear un envío durante un fallo de disponibilidad. No presentar el problema de red como «nombre ocupado» evita que alguien tenga que inventar identificadores distintos cuando el fallo no tiene relación con los datos. Otra política posible sería mostrar una advertencia aparte y permitir que el servidor valide el dato en la operación definitiva; requiere dejar claro al usuario que la disponibilidad no se comprobó. La decisión pertenece al producto y su contrato con el servicio, no a una captura genérica de errores.

Una comprobación previa tampoco reserva el dato. Entre una respuesta válida y el alta de una cuenta, otra solicitud puede registrar el mismo nombre. La API debe aplicar la regla de unicidad al escribir y devolver el conflicto correspondiente, con un contrato que el frontend sepa representar. Un campo válido mejora la experiencia, pero no sustituye la garantía del servidor.

## Mostrar la espera y proteger el envío

Esta plantilla supone que `username` referencia el control, `form` es su grupo y el componente importa los módulos de Reactive Forms.

```html title="register.component.html"
<form [formGroup]="form" (ngSubmit)="submit()">
  <label for="username">Nombre de usuario</label>
  <input id="username" formControlName="username"
         aria-describedby="username-help">
  <p id="username-help" role="status">
    @if (username.pending) {
      Comprobando disponibilidad…
    } @else if (username.hasError('unavailable')) {
      No pudimos comprobarlo. Intenta de nuevo.
    } @else if (username.touched && username.hasError('taken')) {
      Ese nombre ya está ocupado.
    } @else if (username.touched && username.invalid) {
      Usa entre 3 y 20 letras minúsculas o dígitos.
    } @else if (username.touched && username.valid) {
      Nombre disponible.
    }
  </p>
  @if (username.hasError('unavailable')) {
    <button type="button" (click)="username.updateValueAndValidity()">
      Reintentar comprobación
    </button>
  }
  <button type="submit" [disabled]="form.pending || form.invalid || saving">
    Crear cuenta
  </button>
</form>
```

Bloquear el envío no exige deshabilitar el campo. Hacerlo impediría corregir el valor y cambiaría la participación del control en el formulario.

El control en el manejador de envío es necesario además del estado del botón. Existe entrada por teclado, otras acciones de la interfaz o código que invoque la operación. Para evitar que se ejecuten varias altas simultáneamente, el componente debería fijar `saving` antes de iniciar la escritura y restablecerlo tanto en éxito como en error. El fragmento de protección sería:

```ts title="register.component.ts — protección del envío"
submit(): void {
  this.form.markAllAsTouched();
  if (this.saving || !this.form.valid || this.username.disabled) {
    return;
  }

  // Ejecutar la escritura mediante el servicio de registro,
  // que verifica nuevamente la unicidad y maneja conflictos.
}
```

No se debe aplicar literalmente el botón deshabilitado por invalidez previa a una interfaz cuya política sea `updateOn: 'submit'`: el intento puede ser el que activa la propia comprobación. Con esa estrategia se necesita un estado de envío separado que gestione la validación pendiente sin perder el intento ni reenviar automáticamente valores que hayan cambiado. Por eso la implementación concreta usa `change`.

Si la interfaz observa el estado desde un flujo propio, `statusChanges` no es una fotografía inicial del control, sino una emisión asociada a futuros recálculos; consulta también el estado presente al suscribirte. No confíes en las notificaciones cuando el código de actualización pasa `emitEvent: false`. El dato puede recalcularse sin que se emita la notificación habitual. Esto merece una prueba adicional al integrar componentes envolventes de formulario, especialmente si personalizan el control de valor; consulta [writeValue y onChange en Angular](/posts/angular-controlvalueaccessor-writevalue-onchange/).

## Reproducir y ampliar el diagnóstico

Instala las versiones verificadas en una carpeta vacía que no contenga una aplicación Angular. Guarda consecutivamente los cuatro bloques JavaScript del laboratorio (validación, fuentes vacías, promesas y temporizador) en `validacion.mjs`. Los bloques TypeScript y HTML posteriores no forman parte de ese archivo.

```sh
npm init -y
npm install --save-exact @angular/core@22.3.4 @angular/common@22.3.4 @angular/compiler@22.3.4 @angular/forms@22.3.4 @angular/platform-browser@22.3.4 rxjs@7.8.2
node validacion.mjs
```

El resultado esperado es `Aserciones superadas: 39`. Las pruebas comprobaron el ciclo real del control, el descarte de una emisión antigua, la propagación del estado al grupo, la diferencia entre una fuente vacía y una que emite, el efecto que todavía ejecuta una promesa y la salida de una espera con plazo.

Antes de dar por terminada la implementación en una aplicación, faltan comprobaciones que este laboratorio no hizo:

- Simular solicitudes demoradas a través de `HttpTestingController` y confirmar que una respuesta obsoleta no instala errores y que el segundo valor sí se valida.
- Introducir respuestas incorrectas, desconexión temporal y una demora superior al plazo, mostrando un mensaje recuperable.
- Escribir rápidamente y enviar con Enter mientras hay una comprobación pendiente. Comprobar que no se crea ninguna cuenta.
- Repetir el flujo usando la estrategia de pérdida del foco si se estudia adoptarla, incluyendo cambios programáticos y navegación por teclado.
- Verificar la concurrencia de dos altas con el mismo identificador en el servidor, independientemente de lo que indique la consulta de disponibilidad.

El objetivo no es eliminar `PENDING`: es conseguir que cada valor llegue a una decisión o fallo recuperable, que las respuestas antiguas no cambien el dato actual y que el envío respete la regla.
