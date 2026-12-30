Un usuario modifica el correo de contacto de su perfil. En pantalla aparece la dirección nueva, pero el cuerpo de la petición que sale al confirmar todavía contiene la anterior. El servicio HTTP funciona. Los validadores también. ¿Cómo es posible? Una causa que no siempre es visible en el depurador es configurar el control con `updateOn: 'blur'` y permitir enviar sin que el campo pierda el foco.

En Reactive Forms de Angular, `updateOn` determina cuándo los cambios realizados desde la interfaz pasan al modelo. No es una configuración exclusiva del momento de mostrar los errores: también afecta a qué valor leen los consumidores de `valueChanges`, cuándo cambia el estado de validez y qué información se obtiene al construir un payload.

La decisión más segura para un formulario con cálculos inmediatos es conservar `'change'`. `'blur'` puede servir para campos cuya comprobación es costosa, si el flujo asegura que el valor se confirma antes de usarlo. `'submit'` es apropiado para formularios transaccionales en los que se desea recoger los cambios al intentar enviarlos. En este último caso, el botón debe poder iniciar ese intento aunque el estado anterior sea inválido.

La diferencia se comprobó con una aplicación sintética de Angular 22.3.4 ejecutada sobre un DOM simulado, sin backend ni tráfico de usuario. Más adelante se incluye el montaje, el resultado y las pruebas adicionales que hacen falta en un navegador real.

## Tres estrategias, un modelo y dos momentos distintos

Supón que el valor inicial es `"Ana"`. La persona escribe `"Andrea"`, sin salir del campo. Existe un texto visible y un valor confirmado en el modelo. El valor del elemento y el de `FormControl` no tienen por qué coincidir en todos los instantes.

| Estrategia | Momento habitual de actualización desde la vista | Valor del modelo antes de ese momento |
| --- | --- | --- |
| `change` | Notificación de modificación del control | El último valor comunicado |
| `blur` | Notificación de pérdida de foco o interacción equivalente | El último valor confirmado |
| `submit` | Envío del formulario integrado con Forms | El valor confirmado en el intento anterior |

El nombre `change` no significa que un campo de texto nativo tenga que esperar al evento DOM llamado literalmente `change`. El adaptador de Angular para el elemento comunica las ediciones, habitualmente a partir de `input`; Angular decide si aplicarlas al modelo según la estrategia. En otros tipos de controles, y en componentes con adaptadores personalizados, la notificación puede provenir de otra interacción. Por eso, no conviene cambiar manualmente el nombre de los listeners para intentar simular otra política.

Después de actualizar el modelo, un validador asíncrono puede seguir trabajando. Son dos retrasos diferentes: aplazar la actualización del modelo y esperar el resultado de una comprobación iniciada. El estado `PENDING` de Forms describe lo segundo, no indica que haya letras escritas en un input sin confirmar.

Tampoco existe una regla general según la cual todos los cambios esperan al evento configurado. Una actualización mediante la API, como `setValue` o `patchValue`, modifica directamente el modelo y recalcula su estado sin tener que desenfocar el campo. Por eso, una prueba unitaria que solo llama a `control.setValue()` no sirve para demostrar el comportamiento del usuario al escribir.

## Configura el límite en el control que lo necesita

Una política útil no tiene por qué ser idéntica para todos los campos. En un formulario de pedido, la cantidad puede intervenir en la vista previa del precio; la nota de entrega solo interesa al guardar. Además, un nombre público puede requerir una comprobación de disponibilidad.

```ts title="pedido.form.ts"
import { FormControl, FormGroup, Validators } from '@angular/forms';

const pedido = new FormGroup({
  cantidad: new FormControl(1, {
    nonNullable: true,
    validators: [Validators.min(1)],
    updateOn: 'change',
  }),
  alias: new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
    updateOn: 'blur',
  }),
  nota: new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(200)],
  }),
}, { updateOn: 'submit' });
```

La nota hereda la política del grupo. Cantidad y alias la sobrescriben explícitamente. Esta herencia ayuda a mantener una configuración compacta, pero también facilita introducir cambios indirectos: si el equipo modifica la política del grupo, todos los hijos sin configuración propia pueden pasar a comportarse de otra forma.

Una revisión de código debería comenzar por identificar quién consume cada valor. Una vista previa, un campo dependiente que habilita opciones, un total, un autoguardado y un buscador remoto tienen requisitos temporales distintos. Un formulario puede funcionar al enviar y, al mismo tiempo, actualizar de manera tardía la vista previa que lee sus cambios. No es suficiente buscar los validadores en el constructor para saber qué altera una modificación de `updateOn`.

La configuración también se hereda en grupos anidados. Inspecciona `control.updateOn` ante un comportamiento inesperado; no manipules propiedades internas para modificar la estrategia en ejecución.

## El problema del envío con un campo todavía enfocado

Al pulsar un botón con el ratón, es habitual que el campo de texto pierda el foco. Esa interacción puede ocultar un defecto relevante. La tecla Enter, un botón activado desde el teclado, un comando externo o una barra de acciones de un componente compuesto pueden producir un envío sin el desenfoque esperado.

El procesamiento de submit de Angular sincroniza los controles configurados con `updateOn: 'submit'` antes de emitir `ngSubmit`. Esa sincronización no equivale a un blur global. Un control que espera el desenfoque puede conservar su valor anterior mientras otro que espera el envío adopta el nuevo.

El recorrido reproducible ofrece una forma de distinguir los dos casos. En un proyecto de demostración, importa `ReactiveFormsModule`, usa un elemento form real y enlaza los tres controles siguientes. El campo `submitted` es obligatorio y hereda la política del grupo.

```ts title="demo.component.ts"
import { Component } from '@angular/core';
import {
  FormControl, FormGroup, ReactiveFormsModule, Validators,
} from '@angular/forms';

@Component({
  selector: 'app-demo',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="save()">
      <label>Inmediato <input formControlName="immediate"></label>
      <label>Al salir <input formControlName="blurred"></label>
      <label>Al enviar <input formControlName="submitted"></label>
      <button type="submit">Guardar</button>
    </form>
  `,
})
export class DemoComponent {
  readonly form = new FormGroup({
    immediate: new FormControl('a', {
      nonNullable: true, updateOn: 'change',
    }),
    blurred: new FormControl('a', {
      nonNullable: true, updateOn: 'blur',
      validators: [Validators.required],
    }),
    submitted: new FormControl('', {
      nonNullable: true, validators: [Validators.required],
    }),
  }, { updateOn: 'submit' });

  save() {
    console.log(this.form.getRawValue(), this.form.status);
  }
}
```

Para aislar el comportamiento de Forms, se ejecutaron los mismos controles y la misma plantilla mediante Angular 22.3.4, RxJS 7.8.2, Node.js 24.24.0 y jsdom 31.3.0. Se arrancó el componente con `bootstrapApplication`, se escribieron valores en los elementos y se despacharon eventos DOM de entrada y desenfoque. El envío se inició con `requestSubmit()` sin despachar antes el blur del segundo control.

Este fue el recorrido observado:

| Acción | Resultado del modelo |
| --- | --- |
| Escribir `one` en immediate | Cambió a `one` |
| Escribir `two` en blurred, sin blur | Conservó `a`; aún no estaba dirty |
| Marcar blurred como touched y recalcular su validez | Conservó `a` |
| Escribir `three` en submitted, sin submit | Conservó la cadena vacía; el formulario seguía inválido |
| Ejecutar `requestSubmit()` sin blur | El callback leyó `one`, `a`, `three`; el formulario era válido |
| Despachar blur en blurred | Cambió a `two` y quedó dirty |
| Llamar a setValue con `manual` en submitted | Cambió inmediatamente a `manual` |

Las aserciones comprobaron estados públicos sin modificar el framework. El modelo confirmado durante el envío fue:

```json
{
  "immediate": "one",
  "blurred": "a",
  "submitted": "three"
}
```

La prueba demuestra la diferencia de estrategias en el manejo de los eventos. No mide latencia de red, no prueba un teclado físico, ni permite afirmar el orden de eventos en todos los navegadores. En concreto, el ejercicio solicita el envío programáticamente para controlar la ausencia de blur. Debe repetirse con teclado, ratón y, si se distribuye una aplicación móvil, en el teclado virtual y la WebView soportados.

## Por qué marcar como touched no recupera el texto

Cuando una validación impide avanzar, es habitual usar `markAllAsTouched()` para hacer visibles los errores de los campos. Es una forma válida de presentar los mensajes, pero no es una operación que recupere las ediciones almacenadas por los adaptadores.

En el caso anterior, marcar el control como tocado no hizo que adoptara el texto nuevo. Lo mismo ocurrió al llamar a `updateValueAndValidity()`: la llamada calculó de nuevo la validez del valor confirmado en lugar de adoptar el texto todavía ausente del modelo.

Llamar repetidamente a estas APIs no arregla un envío que usa datos previos. Tampoco conviene buscar un método privado de sincronización o acceder a una propiedad interna que contenga un valor pendiente. La solución debe estar en el diseño de la interacción y en la elección de la política de actualización.

Una opción es reservar `blur` para datos que no deben consumirse hasta que se complete la interacción y mantener los campos críticos en `change` o `submit`. Otra es, si realmente se necesita esa política, documentar y probar que todos los caminos hacia el envío cierran la interacción primero. Forzar el foco a otro elemento justo antes del envío puede tener consecuencias de accesibilidad y no resuelve necesariamente el estado de los componentes compuestos. No debería ser un parche genérico para todo el formulario.

## Un envío real y un botón que no se bloquea antes de tiempo

Un formulario con estrategia `submit` no debería bloquear permanentemente su único mecanismo de sincronización. Imagina un campo obligatorio inicialmente vacío y un botón con `[disabled]="form.invalid"`. Aunque el usuario escriba contenido correcto, el modelo puede seguir vacío y el formulario seguir inválido hasta que ocurra el evento que precisamente está impidiendo el botón.

Es mejor permitir iniciar el intento de envío y validar dentro de `ngSubmit`. El guardado debe tener una condición explícita, bloquear ejecuciones duplicadas durante el trabajo y no enviar si el resultado de validación todavía es desconocido.

```ts
onSubmit() {
  if (this.saving) return;

  this.form.markAllAsTouched();

  if (this.form.pending) {
    this.validationMessage = 'La comprobación sigue en curso.';
    return;
  }
  if (!this.form.valid) {
    this.validationMessage = 'Revisa los campos indicados.';
    return;
  }

  const { cantidad, alias, nota } = this.form.getRawValue();
  this.persist({ cantidad, alias, nota });
}
```

Este fragmento supone que los valores relevantes ya se confirmaron mediante una estrategia compatible con el envío, y que la persistencia administra la exclusión de solicitudes simultáneas y sus errores. No convierte de manera retroactiva un campo blur en un campo submit. Si hay controles deshabilitados, `getRawValue()` también los incluye: selecciona explícitamente los campos autorizados por el contrato, en vez de enviar el objeto entero por comodidad.

El botón de un formulario no debe sustituir silenciosamente el envío real por un evento `click` que llama directo al mismo método. Si se necesita un botón externo, puede asociarse al formulario mediante su identificador; desde código, `requestSubmit()` permite solicitar el envío nativo. Invocar `submit()` del propio elemento no es equivalente porque omite el evento que necesitan las capas de integración. Consulta la comparación entre [requestSubmit, submit y FormData](/posts/html-requestsubmit-submit-formdata-boton/) para decidir cómo integrar acciones externas y múltiples botones.

## Validación asíncrona: aplazar la edición o solamente el acceso remoto

Supón que se consulta la disponibilidad de un alias. Con la estrategia inmediata, cada modificación puede provocar una comprobación remota si los requisitos síncronos se cumplen. No obstante, cambiar a blur solo para reducir esas peticiones tiene un costo: otros consumidores dejan de recibir el valor intermedio. La vista previa de un perfil, por ejemplo, deja de reaccionar al texto actual.

Si el dominio necesita el valor al instante, una alternativa es mantener `change` y controlar específicamente el costo de la consulta en un validador asíncrono. Puede esperarse un intervalo antes de lanzar la operación, cancelar la comprobación anterior cuando el control se actualice y tratar de forma explícita los fallos de red. Si el campo no cumple las reglas síncronas, no debería llegar innecesariamente a la consulta remota.

En cambio, blur resulta razonable si la comprobación debe ocurrir al terminar una interacción natural, como pasar al campo siguiente. Entregar feedback inmediatamente o al finalizar no es una decisión puramente técnica: altera cuándo la persona conoce los problemas que deberá corregir.

En submit, el validador asíncrono puede iniciarse durante el primer intento. En ese momento el formulario todavía no está listo para guardar. Se puede informar el estado y permitir un nuevo intento cuando termine. Si se implementa un envío automático tras el resultado, hay que identificar el intento concreto y verificar que ningún dato haya cambiado entretanto. Un resultado válido obtenido para una edición antigua no justifica persistir una versión distinta. La alternativa de pedir una nueva confirmación puede simplificar esa coordinación, aunque exige una acción adicional al usuario.

La gestión del estado transitorio y las cancelaciones se desarrolla con más detalle en [validadores asíncronos y PENDING en Angular](/posts/angular-asyncvalidator-pending-cancelacion/). Sea cual sea la estrategia, la comprobación del lado del servidor sigue siendo imprescindible para reglas de negocio que dependen de información compartida.

## Si hay un componente personalizado, prueba también su adaptador

El contrato de un `ControlValueAccessor` incluye notificar las ediciones y notificar que se ha completado la interacción. No debería decidir por su cuenta toda la estrategia de actualización del formulario padre. Si emite cambios desde `writeValue`, por ejemplo, confunde la actualización que viene del modelo con la acción del usuario.

En un componente con varios elementos focusables, determinar cuándo se abandona la interacción requiere especial cuidado. Saltar de un input interno a un botón del mismo componente no tiene por qué equivaler a abandonarlo. En cambio, salir del componente completo mediante Tab debería permitir al formulario considerar terminado el contacto. Un adaptador que nunca llama al callback de touched puede dejar sin confirmar las ediciones de un control en blur.

También importa el orden: si ambos callbacks se generan al finalizar una interacción, notificar touched antes de notificar el valor nuevo puede confirmar una edición anterior. La integración del componente debería probar esa secuencia con el formulario real y no limitarse a comprobar que el callback se invocó alguna vez. Más detalles en [writeValue y onChange en ControlValueAccessor](/posts/angular-controlvalueaccessor-writevalue-onchange/).

## Qué comprobar antes de desplegar

Una prueba útil comienza por modificar el contenido visible y observar el modelo sin tocar las propiedades privadas de Forms. Incluye un valor anterior válido, un nuevo valor incorrecto y la secuencia inversa. Así se cubren tanto los errores indebidamente aceptados como los bloqueos injustificados.

Comprueba estos escenarios en el punto de integración donde se construye la petición:

- Escritura y lectura del modelo antes y después de perder el foco.
- Envío con Enter desde el último campo y con el botón de guardar.
- Acciones externas que utilizan el mismo formulario.
- Validación pendiente y resultado inválido.
- Reintento después de corregir el campo y eventual guardado duplicado.
- Modificación programática del valor y reinicio del formulario.
- Navegación entre elementos dentro de un control personalizado.
- Actualización de los campos dependientes y de la vista previa.

El valor enviado debe coincidir con la edición que el usuario entiende que confirmó. También resulta útil registrar durante el desarrollo una secuencia de eventos con datos ficticios. Suscribirse al control permite observar cuándo cambia su propio valor; si interesa la fotografía consolidada del grupo, observa el grupo: su valor puede actualizarse después del hijo durante la propagación. Una emisión aislada no prueba que todas las dependencias ya estén sincronizadas.

La decisión final debería hacerse por los requisitos de actualización, no por el número de llamadas a un validador que se observó en una prueba superficial. Mantén separados el estado de edición, la validación y la persistencia. Cuando esos momentos están definidos y se prueban desde el camino real de interacción, cambiar la estrategia deja de ser una apuesta y se convierte en una decisión explícita del formulario.
