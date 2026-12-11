Una persona abre su PWA de notas en el metro, corrige un párrafo y toca «Guardar». Si el servidor no responde, la aplicación todavía puede confirmar algo: el cambio quedó en el dispositivo. Lo que no puede decir es que el servidor lo recibió. La diferencia parece un detalle de interfaz, pero tiene una consecuencia en el diseño: guardar la edición y dejar constancia de que hay que enviarla deben ser una sola operación local.

Este artículo usa una aplicación ficticia de notas. El objetivo no es decidir qué recursos cachear ni explicar por qué un iframe tiene otro almacenamiento. Es resolver la parte que empieza después de editar: cómo distinguir qué guardaste, qué falta enviar y qué no se puede aplicar automáticamente porque otra persona o dispositivo cambió la misma nota.

## Una outbox guarda trabajo pendiente, no copias de seguridad

Usaría dos almacenes de IndexedDB. `notes` contiene lo que debe mostrar el editor; `outbox` contiene operaciones que aún necesitan una respuesta definitiva del servidor. En el ejemplo, solo permitimos editar notas que ya tienen una versión conocida del servidor. Crear y borrar notas incorpora reglas adicionales para IDs y borrados; no conviene prometer esas funciones con un protocolo pensado solo para editar.

Una operación mínima guarda `operationId`, `noteId`, la versión base del servidor y el cuerpo que se quiere enviar. También puede guardar el número de intentos y la próxima hora de reintento. El identificador pertenece a la operación, no a cada petición de red: si la respuesta se pierde, el envío siguiente debe usar exactamente el mismo identificador y contenido.

### Guarda la nota y la intención en una sola transacción

Este fragmento ilustra la frontera de persistencia. Las dos solicitudes se encolan en la misma transacción; el editor confirma únicamente cuando la transacción completa. En una implementación con varias pestañas, la lectura de la nota previa y la validación de su revisión local también deben ocurrir en esa transacción, no depender de una copia que una pestaña abrió hace diez minutos.

```ts
function persistEdit(db: IDBDatabase, note: Note, entry: OutboxEntry) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["notes", "outbox"], "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("No se guardó la edición"));

    try {
      tx.objectStore("notes").put(note);
      tx.objectStore("outbox").add(entry);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
```

Si falla el segundo paso, tampoco queda una nota nueva sin forma de enviarla. El caso contrario es igual de malo: una operación pendiente que actualiza el servidor aunque el editor nunca la haya guardado localmente. La [especificación de IndexedDB](https://w3c.github.io/IndexedDB/#transaction-lifetime) define el compromiso atómico de la transacción. Que una solicitud individual dispare `success` no significa que toda la transacción haya terminado. Y guardar en el navegador no equivale a una copia de seguridad: si se eliminan los datos del sitio, las ediciones aún no sincronizadas pueden perderse.

No haría un `fetch` dentro de esa transacción. El envío puede tardar segundos, o no volver. Persistir la edición, enviarla y registrar la respuesta son tres pasos, con transacciones locales cortas en el primero y el tercero. Después de persistir, la interfaz puede decir «Guardado en este dispositivo · 1 cambio pendiente». Antes, solo «Guardando…» o «No se pudo guardar», según el resultado.

## Qué hace «Sincronizar ahora»

El botón toma una operación pendiente, guarda el hecho de que ya no se puede modificar su contenido, intenta enviarla y clasifica la respuesta. La aplicación puede conservar escrituras ordenadas por nota sin bloquear toda la cola: un conflicto en la nota A no debe impedir que se envíe una corrección independiente en la nota B. Para una primera versión mantendría un solo sincronizador por origen cuando sea viable, incluyendo otras pestañas que abran la misma aplicación. Coordinar clientes reduce duplicados, pero no reemplaza que el servidor reconozca una operación repetida.

En el ejemplo enviamos `PUT /notes/42` con `If-Match: "v7"` y un identificador de operación acordado con la API, como `X-Operation-Id`. No basta con inventar una cabecera y esperar que el servidor la entienda. El contrato debe fijar su alcance, por ejemplo usuario autenticado y operación, cómo se verifica que el contenido del reenvío coincida y cuánto tiempo se conserva el resultado registrado. La retención debe cubrir el período durante el cual la aplicación admite reenviar la misma operación; pasado ese plazo, conviene consultar el estado o pedir conciliación, no reenviar a ciegas.

Imagina esta secuencia:

1. El servidor recibe `op-42`, verifica la versión `"v7"`, guarda el párrafo y registra el resultado `"v8"`.
2. La red se corta antes de que el cliente lea la respuesta. La interfaz conserva la edición local pendiente; no sabe si falló la escritura o solo falló la confirmación.
3. El cliente recupera conexión y reenvía el mismo `op-42`. El servidor reconoce que ya aplicó esa operación y devuelve la confirmación registrada. No modifica el documento de nuevo.

Para dar esa garantía, la API debe guardar el cambio y el registro de la operación de forma atómica. Un identificador reutilizado con otro contenido es un error de contrato, no un reintento válido. La comprobación de deduplicación de una operación propia ya aplicada precede a volver a evaluar el `If-Match` original. Si se comprueba primero la versión `"v7"`, este caso se parecería falsamente a un conflicto. El [RFC 9110, sección 13.1.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1), describe la precondición y contempla un éxito cuando se determina que la modificación ya ocurrió; el registro de intentos es una decisión del diseño de esta API, no una prestación automática de HTTP.

## El conflicto real: dos personas cambiaron el mismo párrafo

Un verdadero conflicto ocurre cuando `op-42` nunca se aplicó pero otra operación movió la nota de `"v7"` a `"v8"`. La comparación de `If-Match` usa un ETag fuerte. Si la versión ya no coincide y el servidor no reconoce esta operación como aplicada, devuelve `412 Precondition Failed`. No mandaría otra vez el mismo contenido con un ETag fresco: eso convertiría la protección contra escrituras perdidas en una sobrescritura silenciosa.

La app conserva el texto local, pide la versión actual al servidor y muestra ambas. Si guarda la versión base del texto, no solo el ETag, puede presentar una comparación de tres versiones:

- **Base:** «La reunión será el martes».
- **Local:** «La reunión será el martes a las 10».
- **Servidor:** «La reunión pasa al miércoles».

Ninguna hora del reloj decide qué frase debía quedar. El usuario puede escoger el texto remoto, preparar una combinación o abrir ambas versiones y corregir el párrafo. Si elige «La reunión será el miércoles a las 10», esa decisión se envía como una **operación nueva**, con otro ID y la versión que se le mostró del servidor. Si el documento vuelve a cambiar antes de enviar, la nueva precondición debe fallar de nuevo, no saltarse la revisión.

Hay una variante menos visible: mientras un envío está en curso, la persona sigue escribiendo. Una respuesta exitosa para la revisión local 14 no puede reemplazar el texto de la revisión 15. Al procesarla, guardaría la versión confirmada y retiraría solo la operación confirmada, en una misma transacción local. La edición posterior sigue pendiente. Si esa edición se basa directamente en el contenido confirmado y la respuesta no introdujo cambios, se puede preparar su envío sobre la nueva versión. Si el servidor normalizó, mezcló o modificó el contenido, no asignaría el nuevo ETag por reflejo: primero comprobaría que la edición pendiente se pueda aplicar sobre lo que devolvió.

Si el usuario edita cinco veces antes del **primer** envío y la API recibe el texto completo, se pueden compactar esas ediciones en una sola operación conservando la base original. En cuanto el cliente empieza un envío, el cuerpo y el identificador dejan de ser editables. Compáctalos antes; después, registra otra operación. Así no necesitas averiguar qué versión de un mismo identificador alcanzó el servidor.

## Cuándo reintentar, y qué mostrar mientras tanto

Una caída de red, un `429` o ciertos `5xx` pueden justificar reintentos con espera creciente y una pequeña variación aleatoria. Si la API devuelve un `Retry-After` aplicable, respétalo; hacer clic repetidamente no debe disparar más peticiones en paralelo. Un `401` debe pausar el envío hasta que se restablezca la sesión, sin borrar el trabajo. Un error de validación no debería entrar en el mismo bucle que un corte de conexión: muestra qué debe corregirse y conserva el texto. Un `412` se trata como una decisión de edición, no como una señal de red inestable.

El botón sirve para que la persona sepa cuándo empieza a enviar. No condicionaría la escritura local a un indicador de conectividad, ni declararía éxito porque el navegador volvió a detectar red. Si el producto luego quiere automatizar intentos, la [propuesta de Background Sync del WICG](https://wicg.github.io/background-sync/spec/) describe eventos de un service worker para reanudar trabajo. Eso puede ser otro punto de entrada al mismo sincronizador, no la fuente de verdad sobre lo que falta enviar. Una sincronización manual puede limitarse deliberadamente a cuando hay una pestaña abierta y una sesión lista.

En pantalla usaría cuatro mensajes: «Guardado en este dispositivo», «Enviando», «Sincronizado» y «Hay un conflicto por revisar». Tras un fallo temporal mostraría «Sigue pendiente» y, si hay reintento programado, cuándo podrá volver a intentarse. «Sincronizado» solo corresponde cuando **la última revisión local** ya está confirmada, no cuando terminó cualquier petición.

## Pruebas que distinguen una cola de una demo

Antes de dar esta arquitectura por lista, probaría estas situaciones. Son casos propuestos para el ejemplo, no resultados de un benchmark ni de una implementación ejecutada.

| Simula                                                     | Verifica                                                                               |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Falla al insertar en `outbox`                              | No queda escrita la nueva nota y el editor no muestra «Guardado».                      |
| Cierra y reabre después de guardar sin red                 | Reaparecen el texto y su operación pendiente.                                          |
| El servidor confirma internamente y se pierde la respuesta | El siguiente intento reutiliza el identificador y no vuelve a aplicar el cambio.       |
| Edita la misma nota desde dos dispositivos                 | El segundo cambio no borra el primero; la persona puede revisar ambas versiones.       |
| Escribe mientras está llegando una respuesta               | La confirmación anterior no reemplaza ni marca como sincronizado el texto nuevo.       |
| Dispara «Sincronizar» desde dos pestañas                   | La cola no pierde trabajo y un envío duplicado no duplica la escritura en el servidor. |

Empezaría por la prueba de **respuesta perdida después de aplicar el cambio**. Una demo en modo avión suele cubrir solo «el servidor no recibió nada». El caso difícil es cuando el servidor sí recibió la edición y el cliente no puede saberlo. Si lo resuelves sin perder el borrador, sin duplicar la escritura y sin confundirlo con un conflicto, ya tienes el núcleo de un editor offline-first que puede confiar en su botón de sincronización.

Si todavía estás definiendo las tablas y el versionado local, empieza por la [guía de arquitectura offline-first con IndexedDB](/posts/indexeddb-arquitectura-offline-first-sin-internet/). Este protocolo resuelve el paso siguiente: cómo repetir entregas sin perder ni duplicar una edición.
