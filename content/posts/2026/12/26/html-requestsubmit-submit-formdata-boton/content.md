Cuando una aplicación ofrece guardar un borrador y publicar desde el mismo formulario, no basta con recuperar los valores de sus campos. Es necesario conservar **qué acción desencadenó el envío**. Una llamada a `form.submit()` puede saltarse los campos requeridos y el controlador de envío; otra a `new FormData(form)` puede perder el nombre y valor del botón pulsado incluso si la interfaz funciona visualmente.

La solución habitual combina tres elementos: `form.requestSubmit(boton)` para iniciar el flujo de envío, `event.submitter` para identificar su desencadenante y `new FormData(form, event.submitter)` cuando se quiere recoger el contenido mediante JavaScript. Si el evento no tiene un botón asociado, hay que definir explícitamente qué debe hacer esa ruta, no inventar una acción predeterminada potencialmente destructiva.

Para comprobar las diferencias, este artículo utiliza un formulario sintético con dos operaciones, navegador Chromium 158.0.8127.0, Node.js 24.24.0 y Playwright Core. Ejecutamos 25 aserciones contra el navegador y un servidor HTTP de prueba que escucha únicamente en loopback. Se verificaron las entradas de FormData y dos solicitudes HTTP reales; no se midieron tiempos, no se probaron servicios externos y no se ejecutó la prueba en Safari, Firefox ni un dispositivo móvil.

## Un formulario, dos operaciones distintas

Imagina un editor de informes con un título obligatorio para publicar, etiquetas opcionales y una barra de acciones situada fuera del formulario. Guardar un borrador vacío es válido según las reglas del producto, mientras que publicar exige un título. La distinción importa tanto al usuario como al contrato HTTP: el servidor necesita distinguir la intención del envío y aplicar sus propias reglas.

No necesitamos duplicar los campos en dos formularios. El atributo `form` vincula un botón externo con el elemento de formulario por su identificador. Los atributos particulares de un botón de envío permiten cambiar el destino o la validación para esa operación.

```html
<form id="report" action="/publish" method="post">
  <label>Título <input name="title" required></label>
  <input name="tag" value="one">
  <input name="tag" value="two">
  <button id="publish" type="submit"
          name="intent" value="publish">
    Publicar
  </button>
</form>

<button id="draft" form="report" type="submit"
        name="intent" value="draft"
        formaction="/draft" formnovalidate>
  Guardar borrador
</button>
```

El botón de borrador no necesita estar dentro del formulario, pero su asociación debe corresponder al identificador correcto y al mismo árbol del documento. Un formulario situado en otro iframe no se convierte en propietario por compartir el mismo texto de identificador. Tampoco se recomienda crear formularios anidados: además de producir marcado inválido, complican la asociación real de los controles.

En el ejemplo, publicar intenta validar el título mediante `required`; guardar un borrador no ejecuta esa validación interactiva. La excepción es intencional y corresponde únicamente a esa acción. El formulario no lleva un atributo global `novalidate`, que eliminaría esa comprobación también para publicar.

## Qué cambia entre requestSubmit, submit y click

Las tres alternativas pueden parecer equivalentes si el formulario es pequeño y sus valores ya son correctos. La diferencia aparece al introducir validación, eventos que cancelan la navegación, una barra de acciones externa o un borrador con campos pendientes.

| Llamada | Validación interactiva | Evento submit | Botón como origen |
| --- | --- | --- | --- |
| `form.requestSubmit(boton)` | Sí, salvo excepción aplicable | Sí, si supera las restricciones | El indicado |
| `form.requestSubmit()` | Sí, salvo excepción aplicable | Sí, si supera las restricciones | Ninguno |
| `form.submit()` | No | No | Ninguno |
| `boton.click()` | Si activa el envío | Si llega a la fase de envío | El botón activado |

Cuando se ejecuta el método `submit()` directamente, el navegador inicia el mecanismo de envío sin los pasos de validación interactiva y sin emitir el evento `submit`. Un controlador que intercepta el formulario para mostrar errores, generar analítica o hacer una solicitud mediante fetch no recibe necesariamente el aviso que espera.

`requestSubmit()` existe precisamente para solicitar el flujo normal de envío desde código. Con un botón concreto, el navegador tiene además la información necesaria para aplicar los atributos de ese botón y asociarlo con la operación. Sin argumento, el proceso no elige automáticamente el primer botón de la interfaz como origen: el submitter del evento es nulo.

Ejecutar `click()` sobre un botón real también puede iniciar el envío, pero ejecuta los eventos de clic. Si ya hay un manejador de clic que llama al método de envío, es fácil introducir recursión o duplicar un efecto. Además, un botón deshabilitado no responde a la llamada `click()` como uno habilitado. `requestSubmit` no equivale a una comprobación de que el botón esté disponible para el usuario; si existe un bloqueo de negocio, comprueba esa condición expresamente antes de invocar el método.

Otro detalle: el atributo `name="submit"` o un identificador del mismo nombre puede ocultar la función `form.submit` con un control del formulario. Si aparece el error de que submit no es una función, inspecciona el objeto en DevTools antes de añadir otra capa de eventos. Usar nombres de negocio como `intent` evita esa colisión.

## El evento de envío no es el clic del botón

El controlador que concentra la operación debería escuchar al formulario. Así recibe tanto envíos iniciados por la interfaz como los programáticos que pasan por el algoritmo normal. También se conserva el comportamiento de teclado en aquellos escenarios donde el navegador realiza un envío implícito. No hay que asumir que la tecla Enter siempre implica el último botón pulsado: el estándar define un botón predeterminado y distintos casos según los controles asociados.

```js
const form = document.querySelector("#report");
const publish = document.querySelector("#publish");

form.addEventListener("submit", (event) => {
  event.preventDefault();

  const submitter = event.submitter;
  const data = new FormData(form, submitter ?? undefined);
  console.table([...data.entries()]);
});

// Por ejemplo, desde un comando de la interfaz:
form.requestSubmit(publish);
```

Llamar a `preventDefault()` evita la navegación nativa del formulario, pero no deshace los pasos de validación que ocurrieron antes del evento. Es una diferencia útil: se puede conservar la experiencia de campos obligatorios y, solo cuando proceda, procesar la solicitud con JavaScript.

Un `event.target` no sustituye a `event.submitter`. El evento se dispara sobre el formulario; su propiedad específica indica el botón que lo originó o contiene un valor nulo si no hubo ninguno. Si recibes un evento sin botón en una interfaz con varias acciones, decide si existe una operación segura para ese caso o si debes detenerlo. El ejemplo anterior permite inspeccionar los datos sin ejecutar ninguna operación.

La validación nativa tampoco reemplaza las reglas del servidor. Tanto una llamada directa a submit como un cliente HTTP independiente pueden mandar valores que no pasarían por la interfaz. Antes de publicar, el backend debe verificar permisos, titularidad del documento, estado permitido y validez de los datos, aunque la acción provenga de un botón de apariencia correcta.

## FormData no es una copia de todos los elementos

El constructor trabaja con los controles asociados que contribuyen al conjunto de entradas en ese instante. No convierte automáticamente cada nodo del DOM en una propiedad. El valor de un botón de envío solo contribuye cuando ese botón se pasa como submitter al constructor, si cumple las condiciones de inclusión; proporcionar el formulario sin el segundo argumento deja fuera los botones.

Algunas reglas son especialmente importantes para editores que esconden y vuelven a mostrar secciones:

- Un campo con `disabled` normalmente no aparece en los datos. Un campo de texto con `readonly` y nombre sí puede aparecer.
- Los checkboxes no marcados no producen una entrada. Si la API distingue una ausencia de un falso explícito, hay que modelar esa diferencia.
- Dos controles llamados `tag` pueden producir dos entradas. `getAll("tag")` recupera ambas; convertirlas con `Object.fromEntries()` conserva solo la última de ese nombre.
- Un control asociado mediante el atributo `form` puede aportar datos incluso si no es descendiente del formulario.
- Un control sin nombre generalmente no contribuye con un par nombre-valor. La entrada de tipo imagen tiene reglas propias para sus coordenadas.

El conjunto de datos no se actualiza solo si el usuario continúa editando después de construirlo. Es una captura de las entradas obtenidas en ese punto. Por eso, cuando la interfaz agrega una fila y deshabilita otra durante el envío, importa cuándo se ejecuta el constructor.

```js
const data = new FormData(form, publish);
const tags = data.getAll("tag");
console.log(data.get("intent"), tags);
// publish, ["one", "two"]
```

Si la API espera JSON, no envíes a ciegas una conversión de todas las entradas en un objeto. Define una transformación explícita para listas, números, valores ausentes y archivos. El artículo sobre [identificar campos innecesarios en contratos API](/posts/identificar-campos-innecesarios-contratos-api-reducir-payloads/) complementa esta decisión: conservar lo que significa cada campo es distinto de reducir el tamaño del cuerpo.

## Laboratorio: comprobar el contrato desde el navegador

En la prueba se añadieron al formulario controles de solo lectura, deshabilitados, dos etiquetas con el mismo nombre, checkboxes y un botón que no es de envío. Se interceptó el evento `submit` en los primeros escenarios para registrar quién inició el envío y qué entradas se construyeron.

Este fragmento reproduce el mecanismo de observación si el formulario anterior se carga en una página HTML local. Puede ejecutarse en la consola antes de pulsar los botones. Los mensajes de invalidación se registran en fase de captura porque el evento `invalid` no burbujea hasta el formulario.

```js
const f = document.querySelector("#report");
const draft = document.querySelector("#draft");
const publish = document.querySelector("#publish");

f.addEventListener("invalid", e => {
  console.log("invalid:", e.target.name);
}, true);

f.addEventListener("submit", e => {
  e.preventDefault();
  console.log("submit:", e.submitter?.id ?? "none");
  console.log([...new FormData(f, e.submitter ?? undefined)]);
});

f.requestSubmit(publish); // Título vacío
f.requestSubmit(draft);
f.elements.title.value = "Informe";
f.requestSubmit(publish);
f.requestSubmit();
```

Estos fueron los resultados observados, no estimaciones de comportamiento:

| Escenario | Resultado |
| --- | --- |
| Título vacío + requestSubmit(publicar) | invalid:title, sin submit |
| Título vacío + requestSubmit(borrador) | submit:draft, intent=draft |
| Título completo + clic en publicar | submit:publish, intent=publish |
| Título completo + requestSubmit() | submit:none, sin intent |
| FormData(form), sin submitter | Sin intent |
| Etiquetas duplicadas | getAll devuelve one y two |
| readonly frente a disabled | readonly incluido, disabled ausente |
| Checkbox marcado frente a desmarcado | Solo se incluye el marcado |

También se creó un campo llamado `extra` mediante JavaScript. Antes de deshabilitarlo, FormData contenía `extra=new`. Después de deshabilitarlo, una nueva construcción ya no contenía ese campo, aunque el objeto construido anteriormente conservaba el valor. Esta comprobación reproduce un problema habitual al cambiar el estado de los controles durante un formulario reactivo.

Para probar la asociación se utilizaron además un botón de tipo `button` y un botón de envío propiedad de otro formulario. Tanto requestSubmit como el constructor de FormData con esos botones produjeron, respectivamente, TypeError y NotFoundError. El segundo argumento no es cualquier elemento que parezca un botón: debe ser un botón de envío perteneciente al formulario.

La segunda parte de la prueba navegó nuevamente a la página, esta vez sin interceptar submit. Un servidor Node local registró el destino, el método y el cuerpo de las solicitudes nativas. La comparación muestra que no se trataba únicamente de una diferencia de eventos en memoria.

```text
POST /publish
title=&readonly=R&tag=one&tag=two&checked=yes

POST /draft
title=&readonly=R&tag=one&tag=two&checked=yes&intent=draft
```

El primer envío se inició mediante `f.submit()`: llegó al servidor con el título vacío y sin intención. El segundo mediante un clic en el botón externo de borrador: llegó al destino alternativo, también con título vacío, e incluyó `intent=draft`.

Las 25 aserciones verificaron estas características en una página sintética, no en un framework o sistema de formularios de producción. Se recomienda trasladar los escenarios a pruebas del navegador que utilice el producto y a pruebas de integración del propio endpoint. Una prueba unitaria que construye manualmente un objeto de datos no detecta por sí sola esta pérdida del botón.

## Si interceptas el envío con fetch, conserva la intención y el contrato

Los atributos `formaction`, `formmethod` y `formenctype` participan en el envío nativo. Sin embargo, después de cancelar la navegación no configuran automáticamente la solicitud que hagas con fetch. El controlador debe reproducir conscientemente las decisiones relevantes o construir una capa de transporte propia con rutas conocidas.

Para el caso del editor se puede limitar la operación a dos destinos del mismo origen. La ausencia de intención es un error de flujo, no una invitación a publicar de todas formas.

```js
let sending = false;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending) return;

  const data = new FormData(form, event.submitter ?? undefined);
  const intent = data.get("intent");
  const route =
    intent === "draft" ? "/draft" :
    intent === "publish" ? "/publish" : null;

  if (!route) {
    console.error("Elige una acción válida");
    return;
  }

  sending = true;
  try {
    const response = await fetch(route, {
      method: "POST",
      body: data
    });
    if (!response.ok) throw new Error("No se pudo guardar");
  } catch (error) {
    console.error(error);
  } finally {
    sending = false;
  }
});
```

Este controlador es una propuesta de implementación, no un tercer envío medido en el laboratorio. Requiere que el endpoint acepte multipart/form-data, pues fetch añade automáticamente la delimitación correspondiente al recibir FormData. No configures manualmente una cabecera Content-Type con un límite inexistente: el navegador debe proporcionar ese valor. El envío nativo del laboratorio usó la codificación predeterminada application/x-www-form-urlencoded; no son cuerpos iguales aunque ambos representen entradas de formulario.

También es importante capturar FormData antes de deshabilitar controles que deben contribuir. Si bloqueas la interfaz durante una petición asíncrona, una bandera local puede evitar la doble ejecución sin retirar prematuramente valores del formulario. Eso no garantiza que el servidor no reciba duplicados: para operaciones con efectos persistentes, complementa el bloqueo con un mecanismo de [idempotencia HTTP](/posts/idempotencia-http-post-spring-postgresql/).

En Angular o en otros frameworks, puede existir una representación del formulario independiente del DOM. No mezcles su valor serializado con el del navegador suponiendo que ambos incluyen los mismos campos. Una comparación relacionada aparece en [FormArray: value frente a getRawValue](/posts/angular-formarray-value-getrawvalue-disabled/), donde la distinción entre estado habilitado y deshabilitado también cambia el objeto que se obtiene. Elige el contrato que expresa la operación y prueba el dato final en el límite de transporte.

## Cuándo elegir cada enfoque y qué conservar en las pruebas

El envío HTML nativo es razonable cuando el servidor responde con una navegación o redirección y no necesitas retener el estado de una SPA. Tiene la ventaja de expresar la intención en marcado y dejar al navegador aplicar las reglas de asociación y codificación. Su límite aparece cuando el resultado debe modificar solo una región de la interfaz o cuando se necesita coordinar un estado asíncrono.

Un controlador `submit` con FormData y fetch ofrece control de errores, progreso y recuperación sin abandonar la página. A cambio, asumes la selección del destino, la codificación del cuerpo y la presentación accesible de los estados de éxito y error. No es suficiente capturar el clic del botón y llamar a submit después de la solicitud: esa llamada podría iniciar una segunda navegación que el controlador no intercepta.

Si necesitas un comando de teclado o un botón en una barra flotante que inicia una operación, usa un botón asociado real de envío cuando encaje con el diseño. Si la interacción se controla desde código, `requestSubmit(boton)` conserva la mayoría de las responsabilidades en el formulario. Evita fabricar eventos submit manuales para simular la interacción, pues despachar un evento no equivale a ejecutar el algoritmo completo del navegador.

En las pruebas de regresión, no te limites al caso con todos los campos completos. Simula título vacío, botón externo, acción sin submitter, campos duplicados, deshabilitados y edición dinámica. Inspecciona el destino y cuerpo recibido por el servidor y el comportamiento del foco y los mensajes de validación en los navegadores objetivo. No confundas el resultado de `checkValidity()` con una aceptación del servidor ni una solicitud abortada con una operación deshecha.

La decisión central es conservar el acto que el usuario quiso realizar desde antes de la validación hasta el punto en que el backend lo recibe. En un formulario con dos desenlaces, el botón es parte del contrato, no solamente un elemento visual.
