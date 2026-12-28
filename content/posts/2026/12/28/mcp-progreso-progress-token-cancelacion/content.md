Una herramienta MCP tarda tres minutos en indexar una carpeta. El cliente muestra un indicador que gira sin decir nada, el servidor trabaja correctamente y, cuando la persona pulsa cancelar, la interfaz desaparece, pero el proceso continúa consumiendo memoria. El problema no está necesariamente en el agente ni en el modelo de IA. Está en el contrato de ejecución de la herramienta: se mezclaron progreso, estado final, tiempo límite y cancelación.

El Model Context Protocol ofrece notificaciones de progreso correlacionadas con una petición. No son un flujo de resultados parciales y el servidor no está obligado a enviarlas. La versión del protocolo de 28 de julio de 2026 también diferencia la cancelación según el transporte. Para construir una integración que funcione con herramientas lentas, conviene tratar esas señales por separado y registrar qué ocurre de verdad después de que el cliente deje de esperar.

La guía usa una herramienta sintética de lectura e indexación de documentos sin acceso a información real. El contrato se basa en la especificación 2026-07-28; el algoritmo de recepción que aparece más adelante se comprobó con doce aserciones locales en Node.js 24.24.0. No es un SDK MCP completo ni una prueba de interoperabilidad con un servidor externo.

## Qué representa progressToken

El cliente inicia una petición normal de JSON-RPC. Si quiere recibir notificaciones de progreso, incluye un token en los metadatos de esa petición. El token puede ser una cadena o un entero y debe identificar la solicitud de forma única entre las operaciones activas. No hay necesidad de ocultar un secreto dentro de él: su función es correlacionar eventos, no autenticar al usuario.

Un detalle importante es que el identificador JSON-RPC de la petición y el token de progreso cumplen funciones diferentes. El primero correlaciona el mensaje de respuesta de JSON-RPC y, según el transporte, puede utilizarse para cancelar la operación. El segundo relaciona las notificaciones de progreso. Pueden compartir la misma representación si el diseño garantiza unicidad y no confunde sus funciones; mantenerlos etiquetados explícitamente reduce errores al procesar múltiples operaciones.

Este es el fragmento conceptual de una petición:

```json
{
  "jsonrpc": "2.0",
  "id": 17,
  "method": "tools/call",
  "params": {
    "name": "index_demo_documents",
    "arguments": {
      "folder": "synthetic-fixtures"
    },
    "_meta": {
      "progressToken": "index-A-17"
    }
  }
}
```

El ejemplo muestra únicamente el metadato de progreso para destacar el contrato. El protocolo 2026-07-28 exige, además, los metadatos de versión, información y capacidades del cliente; el SDK compatible los construye de acuerdo con la negociación. No es un ejemplo íntegro para copiar y enviar por HTTP.

El servidor, si decide informar, puede emitir:

```json
{
  "jsonrpc": "2.0",
  "method": "notifications/progress",
  "params": {
    "progressToken": "index-A-17",
    "progress": 12,
    "total": 40,
    "message": "Documentos procesados"
  }
}
```

No hay un campo `id` de respuesta en esta notificación. No corresponde responderle con otro mensaje JSON-RPC. El contador del ejemplo representa documentos completados, de un total de cuarenta. En otra herramienta podría representar páginas, bytes o etapas, siempre que la medida tenga un significado consistente dentro de la ejecución.

La especificación permite que el total no se conozca y que el progreso sea un número no entero. También requiere que los valores de progreso de un token aumenten y que las notificaciones se refieran a una operación aún activa. Una interfaz que asuma que el progreso siempre va de cero a cien está inventando un contrato que la herramienta quizá no ofrece.

## El progreso no es el resultado

Un servidor podría informar que la tarea llegó a cuarenta de cuarenta documentos y después fallar al construir el índice. O puede devolver una respuesta correcta sin emitir jamás una notificación. Por eso, una barra llena no implica éxito, y la ausencia de barra no implica un error.

Un buen cliente mantiene estados diferenciados: petición pendiente, petición en ejecución con información de progreso, cancelación solicitada, resultado recibido, error, o abandono por tiempo límite. El indicador en pantalla comunica qué sabe el cliente; la respuesta final determina el desenlace observado de la petición.

Hay situaciones en que el servidor informa de una estimación total que cambia mientras descubre documentos adicionales. Si la herramienta diseña esa estimación como variable, el porcentaje puede descender aunque el contador de elementos procesados aumente. Una interfaz puede mostrar el número procesado y el total estimado sin prometer un tiempo de finalización. Para evitar confusiones, conviene etiquetar claramente qué se ha medido y qué sigue siendo incierto.

En una herramienta con varias fases, por ejemplo descubrimiento, extracción, creación de índice y verificación, no basta con reiniciar el mismo contador a cero al pasar a la siguiente fase. El token conserva su significado durante la petición. Se pueden utilizar unidades acumulativas o una función de fases que preserve el incremento. Un mensaje descriptivo de fase complementa el contador, pero no sustituye las condiciones del protocolo.

## No reiniciar indefinidamente el reloj

Imaginemos dos límites de tiempo. El primero detecta falta de actividad: si no llega resultado ni información válida durante un intervalo, el cliente deja de esperar. El segundo limita la duración total de la operación, medido desde el momento inicial, independientemente de cuánta actividad se notifique.

La especificación actual permite que una implementación reinicie su límite de espera ante progreso y recomienda mantener además un límite máximo. Esto evita que una herramienta que envíe pequeñas actualizaciones continuamente retenga recursos para siempre. La decisión es especialmente importante para agentes que llaman herramientas en serie: una llamada perpetua puede impedir las siguientes etapas de una tarea y ocupar una sesión completa.

Un ejemplo puramente ilustrativo utiliza treinta segundos de inactividad y seis minutos de duración total. No son valores recomendados por MCP para todas las aplicaciones. Una extracción local de cien archivos, una consulta breve y una importación de millones de registros necesitan presupuestos distintos. El cliente puede seleccionarlos mediante configuración por herramienta o por clase de operación.

Tampoco se debería actualizar el reloj ante mensajes desconocidos o inválidos. Aceptar cualquier tráfico como prueba de actividad permite que ruido de otra herramienta prolongue una ejecución detenida. Un evento de progreso válido hace referencia al token de una petición activa y respeta el orden de avance. Las políticas de validación pueden registrar anomalías, evitar mostrar indicadores erróneos y mantener el tiempo total.

## Un receptor de progreso limitado y comprobable

El siguiente modelo representa dos mapas: peticiones activas por identificador y tokens asignados a cada petición. Para simplificar se utiliza solamente el segundo. En una integración real, los manejadores del SDK registran los mapas antes de iniciar la llamada y los limpian al concluirla.

```js
const active = new Map();

function start(token, now) {
  if (active.has(token)) throw new Error("token ocupado");
  active.set(token, {
    startedAt: now, lastActivity: now, progress: null
  });
}

function accept(event, now) {
  const state = active.get(event.progressToken);
  if (!state || !Number.isFinite(event.progress)) return false;
  if (state.progress !== null && event.progress <= state.progress)
    return false;
  if (event.total !== undefined && !Number.isFinite(event.total))
    return false;
  state.progress = event.progress;
  state.lastActivity = now;
  return true;
}

function expired(token, now, idleLimit, maxLimit) {
  const state = active.get(token);
  if (!state) return false;
  return now - state.lastActivity >= idleLimit
    || now - state.startedAt >= maxLimit;
}

function finish(token) {
  active.delete(token);
}
```

El receptor no supone que una notificación sea la respuesta de `tools/call`. Tampoco asigna memoria a un token desconocido. La política de este ejemplo descarta un total inválido y un contador repetido. El reloj se pasa como parámetro para permitir pruebas deterministas sin dormir realmente seis minutos.

El laboratorio inició dos tokens simultáneos, rechazó duplicados y mensajes desconocidos, aceptó un avance válido, descartó repeticiones, retrocesos y un total no finito. Usó tiempos simulados para verificar expiración independiente por token, el límite absoluto tras un progreso reciente y el rechazo de notificaciones tardías después de finalizar. Las doce aserciones pasaron. Para reproducirlo, se pueden llamar las cuatro funciones del ejemplo con tiempos enteros y comprobar sus resultados sin conexiones reales.

Este algoritmo es una pieza de recepción, no un analizador JSON-RPC completo. También debe limitarse el tamaño del campo de mensaje y la frecuencia con que se actualiza la vista. Una herramienta que procesa miles de objetos por segundo podría reportar cada cincuenta objetos, cada cierto intervalo o un resumen por lotes. La especificación recomienda controles de frecuencia tanto en cliente como en servidor.

Otra cuestión práctica es evitar el contenido sensible en mensaje. No hace falta mostrar la ruta completa de cada archivo personal que el servidor analiza. Una frase como «12 documentos procesados» puede comunicar el estado sin divulgar nombres. El progreso no está pensado para introducir instrucciones nuevas al agente: sigue siendo información de ejecución de una integración, no una autorización para actuar.

## Cómo se cancela según el transporte

En la revisión 2026-07-28, el transporte stdio envía mensajes delimitados sobre los canales estándar de un subproceso. Varias operaciones comparten ese canal, por lo que cerrar el flujo podría terminar más de una. Para cancelar una solicitud concreta, el cliente envía la notificación `notifications/cancelled` con su identificador JSON-RPC.

```json
{
  "jsonrpc": "2.0",
  "method": "notifications/cancelled",
  "params": {
    "requestId": 17,
    "reason": "Cancelación solicitada"
  }
}
```

Ese `requestId` no es `index-A-17`. En Streamable HTTP bajo la revisión moderna, en cambio, cerrar el flujo SSE correspondiente a la respuesta constituye la señal de cancelación de esa petición. No se necesita enviar la notificación adicional. El servidor debe tratar esa desconexión como cancelación. Es importante no mezclar instrucciones para revisiones antiguas con las de la actual: en una integración que negocie otra revisión, hay que consultar el contrato de esa revisión.

Hay además una excepción al uso habitual de la notificación: la revisión moderna permite al servidor enviarla para terminar una petición de escucha de suscripciones concreta, no para cancelar arbitrariamente herramientas iniciadas por el cliente. Esto refuerza la necesidad de utilizar la abstracción del SDK correspondiente en lugar de construir un protocolo genérico de cancelación por intuición.

Cuando el usuario pulsa cancelar, la interfaz puede quitar la barra y mostrar que ha solicitado detenerse. El cliente deja de esperar y libera sus estructuras locales. El servidor puede haber finalizado justo antes, recibir la solicitud tarde o encontrarse en una operación que no permite detener de inmediato. La aplicación debe tolerar esos casos; recibir un mensaje atrasado de respuesta no debería reactivar una vista que ya se cerró.

## Qué debe hacer el servidor

Una implementación robusta comprueba la señal de cancelación en los puntos donde tiene sentido. Para indexar documentos, puede comprobarla antes de abrir cada archivo, antes de iniciar una tarea pesada y antes de instalar el resultado final. Si llama a una API que recibe `AbortSignal`, es preferible propagar la señal. Si reserva recursos, debe liberarlos aunque la ejecución se interrumpa.

Una cancelación no revoca automáticamente un cambio ya confirmado. Si una herramienta escribe resultados progresivamente, detener el procesamiento después de doce documentos puede dejar doce resultados válidos en almacenamiento. Si el requisito dice que el lote debe ser visible completo o nada, se construye el índice en un destino temporal y se publica mediante una operación de confirmación adecuada al almacenamiento empleado.

Por eso, los trabajos largos que tienen efectos duraderos necesitan una política distinta de las lecturas puras. Una repetición después de perder la respuesta podría duplicar los efectos de un trabajo que realmente terminó. La [evaluación de reintentos de agentes y efectos duplicados](/posts/evaluar-reintentos-agentes-ia-efectos-duplicados/) desarrolla esa diferencia. Cancelar una llamada no justifica reintentar una acción de escritura sin reconciliar su resultado.

Si la actividad debe sobrevivir a una desconexión de forma deliberada, la herramienta puede necesitar un modelo de trabajo durable consultable por identificador. La extensión de tareas de MCP aborda trabajos diferidos y tiene su propio protocolo. No conviene simularla con una barra de progreso que se actualiza eternamente. El trabajo durable exige persistencia, acceso controlado a su estado, reglas de retención y un resultado que pueda recuperarse.

## Matriz de comprobación para una integración

| Escenario sintético | Observación esperada |
|---|---|
| No se envía token | La herramienta puede finalizar normalmente |
| Dos peticiones activas | Cada notificación actualiza solo su petición |
| Progreso repetido o regresivo | Se registra la anomalía y no se actualiza el estado |
| Total desconocido | Se muestra una unidad o estado sin porcentaje falso |
| Progreso constante durante demasiado tiempo | Se aplica el límite total |
| Cancelación antes del siguiente archivo | El servidor detiene trabajo y libera recursos |
| Resultado tardío | El cliente no restaura la petición cancelada |
| Nueva solicitud tras desconexión | Se decide si se consulta el resultado previo o se reintenta |

Es una matriz propuesta para probar un cliente y servidor integrados. Para una prueba real de transporte se necesita levantar ambos extremos con la revisión negociada, observar el flujo SSE o mensajes stdio, y comprobar los efectos persistidos cuando corresponda. Una prueba de una función local no verifica ninguna de esas observaciones externas.

Un buen resultado no es que todas las barras lleguen a cien. Es que el cliente pueda explicar por qué está esperando, qué límite se está aplicando y qué resultado confirmó. El servidor, por su parte, debe poder detener trabajo innecesario y gestionar correctamente los casos en que una petición deja de tener un consumidor. Esas responsabilidades tienen que definirse antes de conectar la herramienta a un agente que pueda invocarla repetidamente.
