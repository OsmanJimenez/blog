Si dos pestañas ven la misma cola pendiente, las dos pueden decidir «yo envío el próximo cambio» antes de que alguna escriba su estado. **Un Web Lock exclusivo permite que una sola pestaña del mismo ámbito ejecute ese tramo a la vez.** Adquiere el bloqueo antes de volver a leer la cola y consérvalo hasta registrar el resultado. No reemplaza una cola durable, no protege contra otro dispositivo y no garantiza que una escritura remota ocurra exactamente una vez.

Probamos `navigator.locks` en Chromium 158.0.8127.0 con dos páginas del mismo origen y perfil, sin llamadas a un servidor externo ni datos reales. B vio el bloqueo ocupado mientras A lo retuvo; B lo adquirió una vez que A terminó. Si el callback lanzaba una excepción, el bloqueo se liberaba y A podía tomarlo. Es una prueba de exclusión entre contextos, no de una PWA completa ni de recuperación ante desconexiones.

## Coordina el trabajo, no solo el indicador

Un cartel que diga «sincronizando en otra pestaña» es útil, pero no impide por sí mismo que se ejecute una segunda tarea. `BroadcastChannel` puede avisar del cambio de estado. Un indicador en `localStorage` puede sobrevivir una recarga. Ninguno transforma una secuencia de «leo que está libre y escribo que está ocupado» en una operación atómica. Dos pestañas pueden leer antes de que cualquiera escriba. El bloqueo debe proteger justo la lectura que decide cuál es el próximo trabajo.

Piensa en tres responsabilidades separadas: la **cola** conserva operaciones y sus identificadores; el **bloqueo** coordina trabajadores locales; y el **servidor** decide cómo responde al reintento de una operación ya aplicada. Si renderizas «enviando» antes de adquirir el bloqueo, no permitas que la interfaz lo interprete como evidencia de que esa pestaña empezó. Un estado como «otra pestaña ya está trabajando» puede ser más útil que acumular peticiones de sincronización por cada click.

## Coloca la frontera en el callback

Para un intento manual, `ifAvailable: true` evita encolar otro intento que tal vez no sea necesario. El callback recibe `null` si no puede adquirir el recurso en ese momento. Si prefieres esperar, pide el mismo bloqueo sin esa opción, pero evita una fila de intentos redundantes y da una forma de cancelar una espera que ya no interesa. El nombre representa el recurso protegido; usa el mismo en todos los pasos que mutan la misma cola.

~~~js
async function trySync({ listPending, send, complete }) {
  if (!navigator.locks) {
    return { state: 'coordination-unavailable' };
  }

  return navigator.locks.request(
    'catalog:outbox:v1',
    { mode: 'exclusive', ifAvailable: true },
    async lock => {
      if (!lock) return { state: 'busy' };

      // Vuelve a consultar la cola ya dentro de la sección protegida.
      const batch = await listPending({ limit: 10 });
      for (const operation of batch) {
        const result = await send(operation);
        await complete(operation.id, result);
      }
      return { state: 'finished', count: batch.length };
    }
  );
}
~~~

El ejemplo representa funciones de una aplicación. `listPending` devuelve la foto actual, `send` conserva el identificador de la operación al reintentar, y `complete` no marca éxito para un error de negocio ni escribe sobre una versión incorrecta. El callback espera todas sus promesas. Si lanzas `void send(operation)` y sales del callback, liberas el bloqueo cuando la red todavía trabaja, exactamente cuando no querías que otra pestaña comenzara. En cambio, no mantengas una transacción de IndexedDB abierta durante cada solicitud HTTP: usa transacciones cortas para leer y confirmar, con la coordinación a un nivel distinto.

Un lote acotado evita monopolizar ese recurso. Si tarda mucho por un fallo de red, pon un tiempo máximo a la E/S y deja el trabajo inconcluso en un estado que permita reintentar. La señal que cancela **la espera para conseguir el bloqueo** no debe confundirse con la que cancela el trabajo después de adquirirlo. Propaga esta última a tus operaciones de red si tu API lo permite. Un [plazo que cubra también el cuerpo de fetch](/posts/node-fetch-timeout-abortsignal/) ilustra una parte distinta de ese flujo.

## Reproduce la competencia con dos pestañas

Sirve una página vacía desde localhost o desde HTTPS; necesitas un contexto seguro. En la consola de A, crea una compuerta y conserva una promesa que confirme la adquisición. No uses el reloj ni abras B hasta que A registre que ya entró. Después haz la consulta en B.

~~~js
// Pestaña A: todos los fragmentos deben usar la misma URL de origen.
const gate = Promise.withResolvers();
window.releaseSync = gate.resolve;
window.taskA = navigator.locks.request('catalog:outbox:v1', async lock => {
  console.log('Adquirido', lock.name);
  await gate.promise;
  return 'A terminó';
});
~~~

~~~js
// Pestaña B, después de "Adquirido".
await navigator.locks.request(
  'catalog:outbox:v1', { ifAvailable: true },
  lock => lock ? 'libre' : 'ocupado'
);
~~~

Llama a `window.releaseSync()` en A y comprueba `await window.taskA`. Al repetir B, ahora debe decir «libre». La prueba ejecutada usó una segunda compuerta para sincronizar la adquisición sin depender de la consola, y comprobó también la salida con error del callback. Un test adicional para tu producto sería cerrar A durante una solicitud que ya salió de la máquina: la siguiente pestaña debe poder adquirir el bloqueo y decidir qué hacer con esa operación; no afirmes que el cierre deshizo la petición. Para ese caso, la garantía debe salir del diseño durable de la [cola outbox local](/posts/sincronizacion-offline-pwa-outbox-indexeddb/), no del lock.

## Prueba que la cola se relee al tomar el turno

Una prueba útil con un servidor sintético devuelve un contador por identificador de operación. Crea dos operaciones, inicia A y bloquea el primer envío con una compuerta. Inicia B entonces, no en un intervalo arbitrario. En modo no bloqueante B debe decir «ocupado», sin incrementar el contador. Libera la compuerta, confirma ambas operaciones, ejecuta B de nuevo y verifica que lea la cola vacía. Si en cambio guardó una copia de la lista antes de adquirir el bloqueo, puede enviar operaciones terminadas sin que se solapen los callbacks. Esa es una regresión de lectura obsoleta, no del lock.

En una variante donde B espera, dejar que la cola sea leída antes de solicitar turno produce el mismo problema: ninguna ejecución simultánea, pero trabajo duplicado en serie. Cubre los dos resultados posibles del clic manual en la interfaz. Si B vio «ocupado», puede escuchar un mensaje de actualización, volver a leer el estado cuando le interese o permitir otro intento. No necesita iniciar un bucle inmediato de solicitudes hasta que la anterior salga; eso resta batería y no aporta fiabilidad.

Mantén el nombre estable durante la transición entre versiones. Si la nueva pestaña pide `catalog:outbox:v2` y la antigua todavía escribe la **misma** cola con `v1`, las dos podrán adquirir sus locks. O versiona de manera coordinada los recursos que son independientes, o conserva el nombre que protege el recurso compartido y expresa la migración por otro medio. Prueba ese cruce si tu service worker puede servir versiones distintas a pestañas abiertas durante una actualización.

## Decide qué pasa cuando no comparten efectivamente el recurso

Entre perfiles distintos, dispositivos distintos o entornos con almacenamiento particionado, no asumas que el nombre crea un bloqueo global. En un iframe, comprueba su ámbito real, sobre todo si el mismo editor funciona unas veces dentro de un portal y otras como sitio independiente. Incluso cuando dos contextos sí pueden tomarse el mismo bloqueo, solo se coordinan los actores que respetan ese protocolo. Una pestaña antigua que hace envíos sin consultar el bloqueo puede seguir compitiendo. Si el cambio del protocolo exige convivir con una versión previa, despliega también la protección de la operación en el servidor.

Si falta soporte, no finjas que el fallback tiene las mismas garantías. Puedes quitar la sincronización automática y mantener una acción manual que preserve los identificadores, o implementar una reserva durable con expiración si necesitas recuperación y puedes verificar sus carreras. `BroadcastChannel` sirve para señalar el estado, no como sustituto del mecanismo de exclusión. Un worker compartido puede simplificar algunas arquitecturas, pero añade una frontera de comunicación y no cambia qué cosas están coordinadas fuera del navegador.

Antes de aceptar el cambio, mide envíos, no solo locks. Con una cola de dos operaciones, inicia intentos simultáneos desde dos pestañas, verifica cuántos envíos observó el servidor y qué quedó guardado después de un fallo a mitad. Repite desde dos perfiles si esa situación es posible en tu producto. Si para la misma operación ves un solo envío local, pero el servicio todavía puede recibirla dos veces tras una interrupción, has resuelto un problema útil y tienes identificado el siguiente. No los resumiría con la etiqueta «exactly once».
