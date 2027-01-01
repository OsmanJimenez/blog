Un editor que modifica fragmentos de un vídeo de dos gigabytes necesita leer y reemplazar rangos de bytes sin reconstruir continuamente el resultado. Una aplicación que guarda cien fotografías terminadas necesita encontrarlas por proyecto, fecha o etiqueta. Ambos pueden trabajar sin servidor, pero no necesariamente deberían usar la misma API.

**OPFS (Origin Private File System) es un sistema de archivos privado del origen web que permite trabajar con archivos y, desde un worker dedicado, acceder a sus bytes de forma síncrona.** IndexedDB, por su parte, permite guardar registros estructurados y también objetos Blob o File. No existe un umbral universal a partir del cual IndexedDB deje de servir. La diferencia relevante es el patrón de acceso, el consumo de memoria, el modelo de consistencia y el destino que necesita el usuario.

## Elige según lo que haces con los bytes

Combinar dos PDF y descargar el resultado puede resolverse con un Blob temporal. Para reanudar el proceso mañana, necesitas persistirlo. Si sustituyes resultados completos, IndexedDB con Blob y metadatos puede bastar. Para modificar sólo algunos bloques, OPFS ofrece acceso por posición.

| Necesidad | Alternativa inicial | Qué debes comprobar |
| --- | --- | --- |
| Procesar un archivo durante una sesión | File o Blob en memoria lógica, con lectura por fragmentos | Tamaño decodificado y ciclo de vida |
| Guardar adjuntos completos e indexar proyectos | IndexedDB con Blob y metadatos | Transacción, cuota y paginación |
| Copiar una fuente grande por flujo y reservarla para otro día | OPFS con escritura asíncrona | Cierre, tamaño y recuperación |
| Modificar cabeceras, bloques o páginas en posiciones conocidas | OPFS con acceso síncrono en worker | Bloqueo, bytes escritos y consistencia |
| Guardar directamente en un destino que la persona puede localizar | Selector de archivos cuando exista, o descarga | Permiso, compatibilidad y resultado exportado |

Un Blob representa datos binarios inmutables; puede estar respaldado fuera del heap de JavaScript. Llamar a `arrayBuffer()` materializa su contenido completo en memoria. `slice()` o `stream()` limitan cuánto consumes a la vez, aunque su coste depende del navegador y la operación. Convertir los datos a Base64 o meterlos en localStorage añade problemas de tamaño y serialización.

IndexedDB admite Blob, File y otros valores serializables; la [especificación de IndexedDB](https://w3c.github.io/IndexedDB/) permite combinarlos con índices y transacciones. No confundas su modelo de datos con la implementación física del navegador: un valor grande puede tener un tratamiento interno especial sin que sea visible para tu código. La [guía de arquitectura offline-first con IndexedDB](https://blog.osmanjimenez.dev/posts/indexeddb-arquitectura-offline-first-sin-internet/) desarrolla cuándo conviene separar colecciones y registros. En OPFS, esa parte sigue siendo útil para buscar sin recorrer todos los archivos.

## OPFS no es la carpeta Descargas ni un permiso de disco completo

Los selectores `showOpenFilePicker()` y `showDirectoryPicker()`, cuando están disponibles, permiten elegir archivos o carpetas visibles. Requieren autorización del usuario y condiciones como una activación transitoria; un handle conservado en IndexedDB no asegura que el permiso siga vigente al reabrirlo.

En OPFS, `navigator.storage.getDirectory()` devuelve la raíz del espacio privado para el origen. El usuario no tiene que escoger una carpeta para cada operación dentro de ese espacio y tampoco debe esperar encontrar los mismos nombres como archivos ordinarios en el explorador de su sistema. Su representación física es un detalle de la implementación. El [File System Standard de WHATWG](https://fs.spec.whatwg.org/) define las interfaces subyacentes y la [documentación de Chrome sobre File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access/) explica la diferencia entre acceso privado y selección de destinos visibles.

Disponibilidad de OPFS y de los selectores no son equivalentes. La primera suele estar más extendida que la segunda. Comprueba capacidad y resultado en vez de inferirlos del nombre del navegador:

```js title="capacidades.js"
async function openLocalWorkspace() {
  if (!isSecureContext || !navigator.storage?.getDirectory) {
    return { kind: 'unsupported' };
  }

  try {
    const root = await navigator.storage.getDirectory();
    return { kind: 'opfs', root };
  } catch (error) {
    return { kind: 'unavailable', error };
  }
}
```

Es importante diferenciar una API ausente de otra que existe, pero no puede abrir su espacio de trabajo. Si hay una biblioteca previa en OPFS, cambiar silenciosamente a una base vacía de IndexedDB ante un fallo podría dar la impresión de pérdida de datos. Ofrece reintentar, abrir una copia o entrar en modo temporal de manera explícita. Haz una prueba de escritura con un archivo desechable antes de depender de este mecanismo, sin sobrescribir ningún documento existente.

## Copiar un archivo completo sin reservar un ArrayBuffer gigante

Para una importación que se escribe secuencialmente, no necesitas un worker síncrono desde el primer día. En un contexto compatible, puedes conectar el flujo del File a un destino OPFS. El ejemplo recibe la clave nueva de un candidato que el llamador ha registrado previamente como pendiente (un UUID generado para esa operación).

```js title="staging.js"
async function stageFile(source, id) {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(id, { create: true });
  const writer = await handle.createWritable();

  // pipeTo cierra el destino si termina correctamente.
  await source.stream().pipeTo(writer);

  const staged = await handle.getFile();
  if (staged.size !== source.size) {
    throw new Error('Importación incompleta');
  }
  return { id, size: staged.size };
}
```

El flujo evita pedir todo el archivo como un único buffer, no garantiza cero memoria adicional. Un cierre fallido tampoco autoriza publicar la versión: deja el candidato pendiente hasta que el procedimiento de recuperación lo compruebe o elimine.

Para un escritor asíncrono es posible solicitar que conserve los datos existentes y posicionarse dentro del archivo, pero debes entender su modelo de cierre. El estándar permite que las modificaciones efectuadas a través del stream se reflejen en el archivo cuando se cierra con éxito. No asumas que un cambio de ocho bytes costará siempre ocho bytes de almacenamiento temporal. Es precisamente una razón para probar el patrón de acceso antes de elegir la interfaz.

## Cuándo usar el acceso síncrono en un worker

Si un motor WebAssembly escribe páginas de una base local, OPFS dispone de `FileSystemSyncAccessHandle` para acceder al archivo por posiciones. El handle se obtiene de forma asíncrona, pero sus métodos de lectura, escritura, truncado, tamaño, flush y cierre son síncronos dentro de un **Dedicated Web Worker**. No se trata de ejecutar I/O síncrono en el hilo de renderizado.

Este fragmento muestra una escritura por bloques que comprueba el número de bytes aceptados. La función que dirige la tarea debe mantener un único escritor para ese archivo y gestionar la recuperación de la versión candidata.

```js title="workspace-worker.js"
function writeAll(handle, bytes, at) {
  let written = 0;
  while (written < bytes.length) {
    const n = handle.write(bytes.subarray(written), {
      at: at + written
    });
    if (n <= 0) throw new Error('Escritura sin avance');
    written += n;
  }
}

async function patchCandidate(id, at, bytes) {
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle(id);

  if (typeof file.createSyncAccessHandle !== 'function') {
    throw new Error('Acceso síncrono no disponible');
  }

  const handle = await file.createSyncAccessHandle();
  try {
    writeAll(handle, bytes, at);
    handle.flush();
    return handle.getSize();
  } finally {
    handle.close();
  }
}
```

El offset es explícito en cada escritura. No dependes de una posición implícita que otro comando haya avanzado. Si estás creando desde cero y quieres eliminar el contenido anterior, usa `truncate(0)` sobre el candidato; no lo hagas si estás parchando una versión existente. Al leer, comprueba el valor retornado por `read()`: el final del archivo puede producir una lectura más corta que el buffer solicitado.

El modo de acceso de escritura normal adquiere un bloqueo exclusivo. Otra instancia que intente abrir el mismo archivo para escritura mientras ese handle sigue abierto puede recibir `NoModificationAllowedError`. Cierra en `finally` incluso si falla una escritura. Una cola de comandos en un solo worker facilita ordenar las modificaciones y liberar el bloqueo; un manejador `onmessage` asíncrono por sí solo no excluye que coincidan dos operaciones mientras esperan una promesa.

`flush()` sirve para solicitar que los cambios queden reflejados en el archivo. No crea una transacción conjunta con IndexedDB ni promete resistencia ante cualquier corte de energía, fallo del sistema de archivos o eliminación del almacenamiento del sitio. La [referencia del handle síncrono](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemSyncAccessHandle) describe sus operaciones y su ciclo de vida.

## Conserva un catálogo y publica generaciones completas

Asigna a cada proyecto un identificador estable y a cada generación uno nuevo. IndexedDB guarda propietario lógico, estado, tamaño, tipo, versión del formato e integridad; OPFS guarda los bytes. Evita duplicar archivos completos entre ambos sistemas sin una razón de recuperación.

El problema es que una transacción de IndexedDB no puede incluir una escritura OPFS como si fuera otra operación de su object store. Introduce entonces un protocolo recuperable, no una promesa de atomicidad inexistente:

1. Crea una fila de candidato `pending` en IndexedDB con clave OPFS nueva y tamaño esperado. Conserva el puntero a la versión activa.
2. Escribe la generación candidata mediante flujo o worker. Espera el cierre exitoso y verifica longitud; si necesitas detectar corrupción o sustitución, verifica también checksum.
3. Dentro de una transacción IndexedDB corta, marca el candidato como `ready` y actualiza el puntero activo. Considera confirmado el cambio sólo tras `complete`, no tras el evento de éxito de un `put`.
4. Conserva la generación anterior cuando el producto requiera recuperación. Elimina versiones obsoletas mediante una limpieza separada que vuelva a verificar que no siguen referenciadas.

Si la pestaña se cierra entre el paso dos y tres, aparecen candidatos pendientes con datos completos o incompletos. En el próximo inicio compara el manifiesto, abre el archivo y valida su longitud y contenido. Sólo promociona un candidato completo si puedes demostrar que corresponde a esa operación; si no, conserva la versión anterior. Si un archivo activo no existe, no marques el proyecto como vacío: informa de que necesita recuperación.

Pueden quedar archivos sin fila. Reconcílialos sólo con tus claves de staging y política de retención. Coordina pestañas mediante un escritor propietario y una comprobación de revisión transaccional. Una transacción IndexedDB puede quedar inactiva y cerrarse mientras esperas una copia larga externa.

La misma distinción entre archivo temporal y objeto persistente aparece en el [traspaso de archivos entre herramientas de Fluxen](https://blog.osmanjimenez.dev/posts/fluxen-transferir-archivos-entre-herramientas/): cambiar de herramienta sin descargar una salida no implica que ésta quede guardada entre arranques.

## Laboratorio: 32 MiB, un parche y un reinicio del navegador

El 1 de enero de 2027 se ejecutó un laboratorio en Chromium headless **158.0.8127.0**, Linux x86-64, Node.js **24.24.0** y Playwright Core **1.66.0**. Se creó un perfil descartable y un servidor HTTP loopback considerado contexto seguro. No hubo datos de usuario ni servidor de almacenamiento remoto.

La fixture sintética tenía 33.554.445 bytes (32 MiB más 13 bytes). Para reproducir la entrada, el byte en la posición `i` se define como `((i * 31) ^ (i >>> 7) ^ 0xA5) & 255`. El worker escribió en 33 bloques de hasta 1 MiB y sustituyó 17 bytes a partir del offset 1.048.568 (ocho bytes antes del límite del primer bloque). El byte número `j` del parche era `(0xD0 + j * 3) & 255`. Node calculó independientemente el SHA-256 esperado por bloques. El navegador comprobó el SHA-256 del File resultante y de un Blob conservado en IndexedDB.

| Comprobación real | Resultado |
| --- | --- |
| OPFS disponible en ventana; handle síncrono | Disponible en worker, no en Window |
| Segundo handle de escritura mientras el primero está abierto | NoModificationAllowedError |
| Leer después de cerrar el handle | InvalidStateError |
| Abrir nombre inexistente sin crear | NotFoundError |
| Abortar una escritura asíncrona sobre contenido previo | Se conservó el contenido confirmado |
| Reiniciar navegador con mismo perfil y origen | Tamaño correcto, parche de 17 bytes y lectura final de 13 bytes |
| OPFS e IndexedDB Blob tras reinicio | Ambos conservaron el hash esperado |
| Entrar con otro host loopback, mismo puerto | No encontró el archivo del primer origen |

SHA-256 resultante en ambos:

```text
e06760039d5153e68a352bdf33d0e45e82f0531572ae33ecc52d8ac32c037b6a
```

Se simularon además dos interrupciones. Primero, un candidato de 128 bytes con tamaño esperado de 1.024 se dejó pendiente, se cerró el navegador y se volvió a abrir. La reconciliación detectó la diferencia, eliminó exclusivamente el candidato incompleto y conservó la versión activa. Segundo, en otro perfil descartable se utilizó [Chrome DevTools Protocol para imponer una cuota de prueba](https://chromedevtools.github.io/devtools-protocol/tot/Storage/#method-overrideQuotaForOrigin) de 2 MiB e intentar escribir 4 MiB. El método `write()` del stream rechazó con `QuotaExceededError`; tras abortar y limpiar el staging, la versión previa seguía legible. Fueron 12 comprobaciones del ensayo principal y tres de la cuota controlada.

No se llenó el disco, no se indujo expulsión ni se midió velocidad: se comprobó integridad y errores en esa versión. El hash del navegador utilizó `crypto.subtle.digest()` sobre la fixture acotada; esa API no acepta entrada en streaming. Para verificar gigabytes con memoria limitada, usa una implementación incremental revisada o un esquema de hashes por bloques cuya semántica esté documentada. No compares el hash de un manifiesto de hashes con el SHA-256 de todo el archivo como si fueran iguales.

## Cuota, persistencia y salida de emergencia

OPFS no es un mecanismo para esquivar las restricciones del navegador. Puede compartir el presupuesto del origen con IndexedDB y Cache Storage, según la política del navegador. `storage.estimate()` informa aproximadamente de uso y cuota, no reserva ese espacio. En el laboratorio, la estimación varió entre mediciones y `persisted()` fue false aunque ambos archivos sobrevivieron al reinicio. Eso no demuestra que sobrevivan a una limpieza automática.

Solicita almacenamiento persistente mediante `navigator.storage.persist()` cuando la persona empiece a confiar en proyectos locales importantes; comprueba el booleano retornado. El [Storage Standard](https://storage.spec.whatwg.org/) distingue entre almacenamiento de mejor esfuerzo y persistente. El segundo protege frente a políticas de expulsión del navegador, pero no impide que el usuario borre los datos, que se pierda el perfil del navegador o que el disco falle. Tampoco transforma una estimación en espacio reservado. En navegación privada, hay que tratar los datos como potencialmente efímeros.

Ante `QuotaExceededError`, evita borrar a ciegas la versión activa. Detén nuevas importaciones, conserva la anterior y permite eliminar cachés reconstruibles, exportar trabajos o ajustar la política de retención con consentimiento. El análisis de [cómo manejar QuotaExceededError en IndexedDB](https://blog.osmanjimenez.dev/posts/pwa-quota-exceeded-indexeddb/) desarrolla estas decisiones para aplicaciones con transacciones.

Privado significa aislado para el origen que puede acceder a los recursos, no cifrado por tu aplicación ni invulnerable a JavaScript malicioso del mismo origen. Una vulnerabilidad XSS o dependencia comprometida podría leer archivos a los que accede la página. Reduce scripts externos, aplica políticas de seguridad de contenido, valida las entradas y revisa qué datos necesitas conservar. Cambiar de subdominio o esquema puede cambiar el ámbito de almacenamiento, y algunos contextos embebidos aplican particionamiento adicional. Por ello, no presupongas que un editor incrustado ve la biblioteca de la aplicación independiente.

Exporta los originales mediante selector compatible o descarga. Otra fila del mismo origen no es un respaldo independiente: ambas pueden desaparecer juntas. Para documentos completos, empieza con IndexedDB y Blob; para archivos de trabajo y escrituras parciales, evalúa OPFS. Combínalos con generaciones recuperables y una salida que la persona pueda llevarse.
