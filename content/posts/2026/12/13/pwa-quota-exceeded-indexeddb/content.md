Una PWA puede abrir sin conexión y al mismo tiempo no tener espacio para confirmar un nuevo borrador. La instalación, el service worker y `StorageManager.estimate()` no garantizan que una escritura posterior vaya a funcionar. La defensa más útil consta de tres pasos: espera la confirmación de la transacción de IndexedDB, separa los datos irremplazables de los que puedes reconstruir y ofrece una salida explícita cuando guardar ya no es posible.

Imagina un editor local de notas con adjuntos opcionales y miniaturas precalculadas. La grabación original y el texto que el usuario acaba de escribir son distintos de una miniatura que se puede regenerar. Si todo vive bajo una única política «borrar lo más antiguo», una nota escrita el mes pasado puede desaparecer para preservar una caché del día anterior. El error de cuota revela una mala decisión de producto, no solo un número pequeño.

## Usa la estimación para avisar, no para aprobar

`navigator.storage.estimate()` devuelve una aproximación al uso y al límite estimado para el almacenamiento que ve el sitio. Sirve para anticipar que una importación grande tiene poco margen o para mostrar una lectura de diagnóstico. No es una promesa de bytes libres: el navegador puede redondear, aplicar políticas propias o compartir el presupuesto con Cache Storage, IndexedDB y OPFS. Otra pestaña puede escribir entre la lectura de la estimación y tu operación.

```js
async function storageSnapshot() {
  if (!navigator.storage?.estimate) return { supported: false };
  const { usage, quota } = await navigator.storage.estimate();
  const valid = Number.isFinite(usage) && Number.isFinite(quota);
  return valid
    ? { supported: true, usage, quota, headroom: Math.max(0, quota - usage) }
    : { supported: true, usage, quota };
}
```

No conviertas la ausencia de datos en «tienes cero espacio», ni muestres el margen como capacidad reservada para esa nota. Si el archivo ya es grande, verifica primero su tamaño contra una política propia del producto antes de decodificarlo en memoria. Un `File` comprimido que ocupa poco en disco puede explotar en píxeles o muestras de audio; esa presión de memoria es otra clase de fallo. Si lo que vas a guardar es una versión materializada del archivo, su peso final puede diferir del peso de entrada.

Pedir `navigator.storage.persist()` es otra herramienta. Conviene cuando el usuario empieza a depender de una biblioteca o un editor que guarda datos exclusivamente en el origen. Comprueba `persisted()` primero, explica qué se está pidiendo y trata un `false` como un resultado normal. La persistencia trata la protección frente a cierta limpieza automática, no extiende por contrato la cuota, no borra otras apps del dispositivo y no exime de respaldar datos importantes. El usuario aún puede eliminar el almacenamiento del sitio. El [estándar de almacenamiento de WHATWG](https://storage.spec.whatwg.org/) distingue cuota estimada y modos de almacenamiento.

## El evento que permite decir «guardado»

Un `put` exitoso solo significa que esa solicitud tuvo éxito dentro de la transacción. Otro `put` o la confirmación final todavía pueden fallar. Si comprendes esa diferencia, puedes evitar una interfaz que quite el indicador «pendiente» y luego descubra que todo el guardado fue revertido. Una prueba útil combina una actualización pequeña y otra grande en la misma transacción y comprueba que, si la segunda hace abortar el lote, la primera no quedó persistida.

```js
function saveNoteWithAttachment(db, note, attachment) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['notes', 'attachments'], 'readwrite');
    let requestError;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(
      requestError ?? tx.error ?? new DOMException('Lote abortado', 'AbortError'),
    );

    try {
      const writes = [tx.objectStore('notes').put(note)];
      if (attachment) {
        writes.push(tx.objectStore('attachments').put(attachment));
      }
      for (const request of writes) {
        request.addEventListener('error', () => {
          requestError ??= request.error;
        });
      }
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
```

Los dos almacenes del ejemplo usan claves propias de cada registro y el adjunto referencia la nota. No esperes una petición de red ni una operación de interfaz dentro de esta transacción: prepara el contenido antes de abrirla. Su trabajo es confirmar esas dos escrituras, no decidir si se autoriza una limpieza. Si la interfaz permite guardar el texto sin el adjunto, esa acción debe ser otra transacción con un estado explícito de adjunto sin guardar. No dejes una referencia que apunte a un objeto que nunca se confirmó.

Al capturar un fallo, conserva la edición en el estado de la página; no vuelvas a renderizarla desde la base como si nada. Si el nombre de error es `QuotaExceededError`, ofrece liberar datos regenerables o exportar la edición. Si el fallo llega como `AbortError` sin más detalle, no inventes el motivo: muestra que no se guardó, conserva la edición y permite descargarla. `DataCloneError`, base cerrada o almacén inexistente también merecen sus propios diagnósticos. Tratar todos los errores como cuota puede llevar a borrar cientos de miniaturas sin ayudar a nadie.

## No limpies pensando en antigüedad antes de pensar en propiedad

Separa tres clases. La primera, irremplazable: borradores que no tienen respaldo, adjuntos seleccionados por el usuario y ediciones sin confirmar. La segunda, reproducible localmente: miniaturas que puedes volver a fabricar desde archivos que sí conservas. La tercera, descargable: catálogos públicos o assets que puedes obtener de nuevo, pero que quizá se necesitan offline. Borrar cualquiera de las dos últimas tiene una consecuencia distinta para un usuario sin red. Un caché de fuentes no tiene la misma prioridad que el catálogo que se preparó para una salida.

Registra qué entradas son regenerables en un catálogo interno. Empieza con la opción menos destructiva: limpiar solo resultados regenerables antiguos y poner un techo a la miniatura que estás por crear. Si la limpieza es parte de una política automática conocida, haz una sola recuperación por escritura con error de cuota y vuelve a intentar. No repitas indefinidamente y no respondas a una notificación de almacenamiento eliminando toda la base. En un editor con varias pestañas, conserva explícitamente los recursos que otra pestaña está usando, o imprímeles un coste de recreación explícito y permite regenerarlos sin perder la sesión.

Si ya tuviste que informar al usuario, di qué está a salvo y qué no: «La última versión guardada sigue disponible. Los cambios que tienes en pantalla todavía no se guardaron». Ofrece un archivo de respaldo que incluya al menos el texto editable y, si es técnicamente viable, los elementos originales. Si descargas solo el texto, dilo antes. Un aviso que ofrece «descargar todo» y no añade el adjunto pierde una parte de la única copia aunque haya funcionado la descarga.

## Una prueba de laboratorio sin llenar tu disco

En Chromium con DevTools Protocol puedes usar un perfil aislado y un origen local para reducir su cuota con `Storage.overrideQuotaForOrigin`. En una ejecución editorial con Chromium 158.0.8127.0, Playwright y una cuota sobrescrita de 1 MiB, se verificó una primera transacción pequeña que queda registrada, una segunda que escribía otra fila y un blob sintético de 4 MiB, y una lectura independiente posterior. La segunda devolvió `QuotaExceededError`; la lectura de claves devolvió solo la primera nota. El experimento no midió los límites normales del navegador ni probó exportación. Quita la cuota de laboratorio al terminar. No apliques esto al perfil en el que tienes datos reales.

Para repetir la parte de navegador, crea los almacenes `notes` y `attachments` con `keyPath: 'id'` en `onupgradeneeded`, sirve tu fixture propio en localhost y usa una sesión CDP de la página en Playwright. El siguiente fragmento configura la cuota, no la persistencia. En el fixture, expón un método de prueba que use la función de guardado del artículo y devuelva las claves que lee en una nueva transacción. Ese método es solo para el laboratorio.

```js
const origin = new URL(page.url()).origin;
const cdp = await page.context().newCDPSession(page);
try {
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin, quotaSize: 1024 * 1024,
  });
  // En el fixture propio: guardar nota A y después nota B con un blob
  // de new Uint8Array(4 * 1024 * 1024); observar el error y leer claves.
} finally {
  await cdp.send('Storage.overrideQuotaForOrigin', { origin });
}
```

Mantén separados el origen de prueba y el del sitio de producción. Si la escritura grande no falla, inspecciona qué origen configuraste, en qué navegación corre el script y qué se guardó realmente. Un blob almacenado como referencia de objeto sin bytes no reproduce ese camino. También es razonable inducir un aborto en un test unitario para cubrir el mensaje de error; ese test no sustituye el comportamiento del motor de almacenamiento real.

Complementa esa prueba con tres variantes. En un fixture controlado, devuelve desde la política de persistencia `false` y comprueba que guardar sigue habilitado. Simula un error no relacionado con cuota y comprueba que no se elimina nada. Por último, exporta los cambios pendientes y reimpórtalos en un perfil desechable. El resultado que importa en esa última prueba no es que aparezca un botón de descarga, sino que el contenido que el usuario editó pueda reconstruirse en otro contexto.

El control de CDP no demuestra la política de iOS, el comportamiento en modo privado ni la retención tras semanas de inactividad. Es una prueba de recuperación de la aplicación bajo una condición inducida. Para medir condiciones reales, usa perfiles desechables por plataforma, trabaja con copias de prueba y registra origen, modo de ejecución, estado de persistencia y qué operaciones se intentaron. Evita publicar porcentajes atribuidos a todos los navegadores: el [material de Chrome sobre almacenamiento web](https://web.dev/articles/storage-for-the-web?hl=es) ilustra por qué cada entorno requiere comprobación.

Para decidir si vale la pena pedir persistencia, piensa cuándo aparecería la primera sorpresa. Si el usuario solo entra a consultar un artículo o a ver una demostración, pedirla pronto añade fricción sin guardar nada crucial. En un editor que abre documentos privados y no tiene servidor, el momento adecuado puede ser cuando se activa el guardado local o se marca una biblioteca para usar offline. La explicación debe decir que el navegador conserva una copia local y que conviene exportar los originales importantes, incluso si aprueba la persistencia.

Un producto que calcula indiscriminadamente el margen en cada pulsación crea otra fuente de ruido. Una estimación antes de importar, otro muestreo al volver a la pantalla de almacenamiento y el resultado real del guardado suelen ser más observables. Si registras fallos en una aplicación con telemetría, un contador por clase de error y tamaños agrupados permite detectar presión sin recoger nombres de archivos, contenido ni identificadores de notas. Si la aplicación es estrictamente local, el mismo diagnóstico se puede mostrar en pantalla, con una opción para que el usuario decida qué compartir.

Una cuota inducida también permite observar el estado de la interfaz: el botón no debe quedar bloqueado después del error y ofrecer reintentar no debería borrar la nota pendiente.

## Cuándo cambiar de ruta

Si el producto solo maneja notas pequeñas, un tope local y un exportador de respaldo pueden ser suficientes. Si acepta archivos muy pesados, IndexedDB puede seguir siendo el índice de nombres y metadatos mientras dejas los archivos grandes fuera de la representación estructurada, con una entrada que indique dónde obtenerlos. OPFS puede mejorar el patrón de acceso a bytes, pero no es una escapatoria mágica de la administración de cuota. Un flujo que permite elegir el archivo cada vez evita duplicar una copia local, a cambio de no prometer acceso offline sin intervención.

La [guía de arquitectura offline con IndexedDB](/posts/indexeddb-arquitectura-offline-first-sin-internet/) trata cómo organizar el estado local. Aquí el paso siguiente es declarar cuándo la interfaz puede decir «guardado». La regla más fiable: solo después de confirmar la transacción; si falla, no sacrifiques irremplazables ni dejes al usuario sin una forma de sacar su trabajo.
