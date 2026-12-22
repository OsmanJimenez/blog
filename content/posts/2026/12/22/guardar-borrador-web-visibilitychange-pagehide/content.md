Si tu formulario guarda el borrador únicamente en `beforeunload`, el caso que más te interesa puede ser el primero que pierdas: alguien escribe en el navegador del teléfono, cambia de aplicación y más tarde vuelve a abrir el sitio después de que el sistema ya recuperó la memoria. La alternativa es persistir versiones pequeñas **mientras la persona edita** y usar `visibilitychange` al pasar a `hidden` como intento adicional. `pagehide` puede servir para la navegación; ninguno es una señal universal de cierre.

En un laboratorio con **Chromium 158.0.8127.0**, una revisión pendiente se guardó una sola vez al enviar ambos eventos sintéticos, una escritura fallida no adelantó el indicador de guardado, y una recarga real recuperó la revisión siguiente. No se probó un proceso móvil matado por el sistema, un regreso desde la caché de navegación ni un borrador de varios megabytes.

## Primero decide cuánto texto puedes perder

Pensemos en un portal freelance con una descripción breve de una solicitud. La primera línea de defensa no debería depender de si la persona se acordó de pulsar «Guardar borrador» ni de si el navegador avisó antes de cerrar. Una acción de edición importa antes que cualquier señal de salida: guarda cambios tras una pausa razonable, intenta escribir los cambios acumulados al ocultar la página y muestra un estado que distinga escribir en memoria de persistir.

Una cola que reinicia su temporizador en cada pulsación funciona bien si la persona se detiene. Si mantiene un ritmo continuo, el retraso puede durar todo un párrafo o hasta el final de una sesión de dictado. Para acotar esa exposición, combina un debounce breve, por ejemplo 500 ms tras la última interacción, con un intervalo máximo desde la primera edición pendiente, por ejemplo dos segundos. Los valores son un punto de partida, no una garantía de puntualidad: el hilo principal puede estar ocupado y el sistema puede suspender la ejecución. Tampoco hay garantía de que quede tiempo para una nueva escritura en la última señal.

Empieza ofreciendo un presupuesto de pérdida comprensible, medido sobre el texto del dispositivo y no sobre el servidor: «mantenemos una copia local reciente» es más preciso que «nunca perderás nada». Si el borrador procede de una acción cara, como rellenar diez campos o pegar un párrafo largo, puedes persistir al confirmar ese paso además del temporizador. Así no dependes del ritmo del teclado para decidir qué vale la pena guardar.

## Qué indica cada evento y dónde escucharlo

| Señal | Se escucha en | Interpretación para un editor |
| --- | --- | --- |
| `input` | Control o raíz del editor | Cambio de contenido; actualiza la revisión en memoria y programa persistencia. |
| `visibilitychange` | `document` | Lee `document.visibilityState`; si es `hidden`, intenta guardar lo que falte. El evento no significa que el usuario haya cerrado. |
| `pagehide` | `window` | Segunda oportunidad al abandonar una entrada de navegación. Si `persisted` es verdadero, la página puede conservarse para regresar desde la caché. |
| `beforeunload` | `window` | Úsalo solo con un motivo de producto para advertir sobre cambios que siguen sin guardar; no es la ruta principal de persistencia. |
| `pageshow` | `window` | Al volver con `persisted` verdadero, la página puede conservar estado de JavaScript; revisa si tu copia local sigue vigente antes de rehidratar. |

La [especificación HTML](https://html.spec.whatwg.org/multipage/interaction.html#page-visibility) define el estado de visibilidad del documento. No es lo mismo que el foco de un campo: un modal propio o el cambio de foco entre controles no debería disparar la política de salida. Tampoco equivale a navegación: una aplicación de página única puede retirar un editor al cambiar de ruta sin que el documento se oculte. En ese caso añade un intento en el ciclo de vida del editor o en la transición del router.

La [guía del ciclo de vida de Chrome](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) explica por qué la transición a oculto es el último cambio razonablemente observable en muchos casos, no un contrato de que recibirás una llamada al estado final. Por su parte, el [evento definido por HTML para navegación](https://html.spec.whatwg.org/multipage/nav-history-apis.html#event-pagehide) no implica destruir la sesión: no borres el borrador al recibir `pagehide`. Una pareja `pagehide` y `pageshow` con `persisted` no demuestra que tu código de arranque se haya ejecutado otra vez. El [equipo de Chrome explica el comportamiento de la bfcache](https://web.dev/articles/bfcache): restaura una página con su estado, no una respuesta HTTP desde cero.

## Implementa el guardado como una revisión confirmada

Una revisión es un contador dentro de esta sesión de edición. El contenido en pantalla tiene una revisión; la última copia que se pudo escribir tiene otra. Marca el guardado **después** de la llamada que persiste, nunca antes. Los eventos pueden llegar seguidos y llamar al mismo código: si la revisión no cambió después del primer intento exitoso, el siguiente debe poder salir sin escribir de nuevo. Si el primer intento falló, conserva la revisión sucia para que el siguiente no la tome por guardada.

El siguiente ejemplo es para texto pequeño en un solo documento y una sola pestaña; omite la lectura inicial para dejar visibles los límites del guardado. En una aplicación, al arrancar lee y valida la copia antes de decidir si la ofreces para recuperar. Mantén el temporizador máximo independiente del de la pausa y deja una opción de reintento manual cuando el navegador rechace el almacenamiento.

```ts
const key = "solicitud:ejemplo:borrador:v1";
let rev = 0;
let confirmed = 0;
let value = "";
let quietTimer: ReturnType<typeof setTimeout> | undefined;
let maxTimer: ReturnType<typeof setTimeout> | undefined;

function flush() {
  clearTimeout(quietTimer);
  clearTimeout(maxTimer);
  quietTimer = maxTimer = undefined;

  if (rev === confirmed) return true;
  try {
    localStorage.setItem(key, JSON.stringify({ rev, value }));
    confirmed = rev;
    return true;
  } catch {
    // No adelantamos confirmed: el próximo intento puede recuperarse.
    return false;
  }
}

function onEdit(next: string) {
  if (next === value) return;
  value = next;
  rev++;
  clearTimeout(quietTimer);
  quietTimer = setTimeout(flush, 500);
  maxTimer ??= setTimeout(flush, 2000);
}

function onVisibility() {
  if (document.visibilityState === "hidden") flush();
}

document.addEventListener("visibilitychange", onVisibility);
window.addEventListener("pagehide", flush);
```

Conecta `onEdit` al estado canónico del formulario, no solo al elemento que recibe el último carácter. Los valores aplicados desde el código no disparan por sí mismos un evento `input`; la acción de insertar una plantilla o restaurar una versión necesita pasar por la misma política de revisiones. Si tu editor angular se desmonta al cambiar de ruta, intenta guardar y retira los listeners que montó esa instancia; otro editor no debe seguir guardando con la clave del anterior.

No conviertas el booleano de `flush` en un anuncio de durabilidad. Que la API acepte la escritura quiere decir que terminó su operación sin lanzar; no que el archivo se sincronizó al disco ni que la copia sobrevivirá a borrar el sitio, limpiar almacenamiento o abrir otro navegador. Para volver a abrir una pestaña en el mismo contexto, una copia local ayuda. Para cambiar de dispositivo, necesitas una copia confirmada por el servidor y una política de conflictos.

## Qué demostrar antes de usarlo en producción

La prueba aislada sirvió una página mínima por HTTP en loopback. El documento tenía una clave de `localStorage` inicialmente ausente y dos ediciones, «primera» y «segunda». Se usaron eventos sintéticos sobre los objetivos reales, `document` y `window`, con una variable de prueba en lugar de intentar alterar `document.visibilityState`. Una excepción deliberada con el nombre `QuotaExceededError` simuló el camino de fallo; no se llenó el almacenamiento real.

| Paso | Resultado observado |
| --- | --- |
| Primera edición sin señal de guardado | La clave seguía ausente. |
| Evento de ocultación y luego `pagehide` | Revisión 1, texto «primera», una sola escritura correcta. |
| Segunda edición y fallo inyectado | Se mantuvo la revisión 1 en almacenamiento. |
| Reintento sin fallo | Revisión 2, texto «segunda», dos escrituras correctas en total. |
| Recarga real del mismo origen | `localStorage` devolvió la revisión 2. |

Para reproducirlo, inicia un contexto de navegador limpio y sirve la página en un origen local. Conserva los dos listeners y registra el número de escrituras correctas tras cada llamada. Introduce una función que devuelva la visibilidad y simula `hidden` en ella antes de ejecutar `document.dispatchEvent(new Event("visibilitychange"))`. Despacha `new PageTransitionEvent("pagehide", { persisted: true })` en `window` e inspecciona el JSON. Inyecta el fallo únicamente para la segunda revisión y comprueba que una llamada posterior pueda guardarla. Finalmente recarga de verdad y lee la clave sin reconstruirla primero. Si la clave ya existía de un ensayo previo, el primer control no comprueba el caso que interesa.

Esta prueba cubrió el cableado de los manejadores, orden de confirmación, deduplicación y lectura tras recarga; no midió temporizadores o latencia de almacenamiento. El evento sintético con `persisted: true` tampoco mete la página en la caché de navegación. Para la comprobación real navega a una segunda URL del mismo origen, vuelve con el botón del navegador y registra `pageshow.persisted` en el documento que reaparece. Si es falso, anota que se reconstruyó; no cambies el resultado en la consola para simular éxito.

Para móviles usa una matriz aparte: Android con Chrome, Safari en iOS y la aplicación instalada si el producto tiene esa modalidad. Empieza un texto identificable, cambia de aplicación, abre varias aplicaciones, regresa y repite luego cerrando el navegador desde el conmutador. Anota qué versión se restauró, si la página fue recreada y qué señales alcanzaron a registrarse. Un cierre desde el conmutador tampoco reproduce automáticamente un descarte por presión de memoria. Si incluyes un caso de borrado de datos o navegación privada, registra el resultado como una política de ese contexto, no como fallo universal del editor.

## Cuándo cambiar de almacenamiento o mostrar un aviso

`localStorage` es síncrono: la serialización y la escritura compiten con el trabajo de la interfaz. Va bien para campos breves con frecuencia limitada. No metas adjuntos, historial de deshacer o imágenes base64 junto al texto cada vez que cambia. Para documentos grandes, mueve las escrituras continuas a IndexedDB y espera la confirmación de la transacción para indicar que se guardó. No traslades toda la escritura asíncrona al manejador final: si el sistema congela la página, es tarde para confiar en que se complete. La [especificación IndexedDB](https://w3c.github.io/IndexedDB/#transaction-construct) permite distinguir éxito de una solicitud y finalización de la transacción. Si el problema es mantener una operación pendiente de sincronización, resuélvelo en una [cola offline separada](/posts/sincronizacion-offline-pwa-outbox-indexeddb/).

La condición de conflicto también cambia con dos pestañas. Dos revisiones con número 3 no representan automáticamente la misma edición; el contador anterior solo ordena cambios de una sesión. Añade identificador de sesión, versión base y comparación antes de reemplazar un borrador de otro editor, o avisa y deja escoger qué copia conservar. Evita que la recuperación automática destruya contenido ya escrito en una pestaña que volvió del fondo. Para datos sensibles, decide primero si aceptas dejar la copia en ese dispositivo, cuándo debe caducar y qué ocurre al cerrar sesión. Un borrador local no es una forma de mantener secretos fuera del alcance de código que ya ejecuta en el mismo origen.

Reserva `beforeunload` para un aviso condicional si aún se perdería algo importante. Los navegadores limitan ese diálogo, normalmente requieren interacción previa y controlan el texto presentado; no es una confirmación personalizable. Consulta las [restricciones de beforeunload](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event). Un listener que nunca se retira puede penalizar la caché de navegación en ciertos navegadores. Cuando la revisión se confirma, retira el listener; si editas de nuevo y de verdad necesitas ese aviso, vuélvelo a montar. En una navegación interna puedes mostrar una confirmación propia, pero esa interfaz no reemplaza el guardado continuo.

La revisión de producto es concreta: prueba que el indicador nunca diga «guardado» tras una excepción, que una recarga tome la última copia válida y que el éxito de la sincronización remota nunca se deduzca de una escritura local. Si una prueba móvil pierde texto con la página oculta, reduce la ventana de persistencia mientras la persona aún edita antes de añadir otra señal de cierre.
