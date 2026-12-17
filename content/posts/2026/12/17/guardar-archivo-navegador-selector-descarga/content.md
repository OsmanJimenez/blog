Un editor web puede abrir un archivo, dejarte trabajar durante una hora y perder tu confianza con un mensaje de dos palabras: «Cambios guardados». Si el navegador solo inició una descarga, no sabes si conservó el archivo original, si creó una copia ni si la descarga llegó a terminar. Si cerraste el selector sin escoger un destino, el editor tampoco debería decidir por ti que querías descargar una copia.

Para una herramienta local, separa tres cosas: guardar un borrador dentro de la aplicación, escribir en un archivo elegido y solicitar la descarga de una copia. El borrador protege la edición. El selector, donde está disponible, entrega un identificador para escribir en el destino autorizado. La descarga mantiene una salida compatible, pero no demuestra que el archivo original se actualizó. Estas diferencias deben verse tanto en el código como en los botones y mensajes.

## Qué puede prometer cada acción

| Acción | Resultado que la página conoce | Mensaje apropiado |
| --- | --- | --- |
| Guardar mediante un identificador con permiso | La escritura y el cierre de la operación han terminado | «Guardado en el archivo» |
| Elegir un destino nuevo | El selector devolvió un identificador; todavía falta escribir | «Guardando…» mientras dura la escritura |
| Cerrar el selector con cancelación | No hay un destino nuevo utilizable | Conserva el documento, sin iniciar otra acción |
| Descargar copia | La página solicitó una descarga, no conoce su finalización | «Descarga solicitada. El archivo original no cambió» |
| Persistir borrador local | La revisión quedó en el almacenamiento de esa aplicación | «Borrador recuperable en este navegador» |

Una interfaz puede llamar «Guardar» al primer botón mientras existe un destino y «Guardar como…» si falta. Si el selector no se encuentra disponible, muestra «Descargar copia» desde el inicio. La diferencia no exige un diálogo extra en cada guardado: basta con que la etiqueta y el resultado describan la misma operación. Para la descarga, el nombre que sugiere el atributo `download` no concede acceso al destino elegido por el navegador. Si la persona mueve el archivo luego, la página no puede seguirlo.

El [patrón de guardado de web.dev](https://web.dev/articles/files/save-a-file?hl=es-419) muestra ambas capacidades. Para un editor de documentos, conviene que la caída a descarga sea explícita. Si el flujo avanzado falla por falta de un gesto, por permisos o por un error al cerrar, una descarga automática disfraza un fallo de guardado. Además le quita sentido a la decisión de cancelar.

## Pide el destino mientras el gesto está vigente

El [borrador de File System Access de WICG](https://wicg.github.io/file-system-access/) y la [guía de Chrome](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access?hl=es-419) describen el selector como una función que requiere activación transitoria del usuario. Conecta la llamada al clic real. No esperes primero a una conversión pesada, una consulta remota o una respuesta de un trabajador si eso puede agotar la activación. La estructura más simple devuelve la promesa del selector de inmediato y serializa el contenido después de que el usuario elija el destino. Si ya tienes el texto en memoria, también puedes capturar una versión liviana sin esperar antes de pedir la ubicación.

No confundas detección con autorización. Comprobar que existe `window.showSaveFilePicker` evita mostrar un botón engañoso en algunos navegadores, pero no garantiza que abra desde cualquier ventana ni que el destino se pueda escribir. La función debe ejecutarse donde esté permitida y en un contexto seguro. El editor embebido también puede tener restricciones distintas de las de su propia pestaña. Para ese escenario, ofrece abrir el editor en su sitio o descargar una copia; no le sugieras a la persona desactivar protecciones del navegador.

Para guardar de nuevo en un archivo conocido, consulta el permiso de lectura y escritura y, cuando proceda, solicítalo durante otra acción de usuario. No confundas un identificador con permiso permanente. Si lo guardas en IndexedDB para recordar un documento reciente, vuelve a comprobar el permiso al reabrir. Si ya no está concedido, conserva el borrador y pide una acción clara para recuperar acceso o elegir un destino nuevo. No pidas permisos de directorio si la operación solo necesita un archivo.

## Del selector al cierre: divide el flujo en dos fases

Este adaptador recibe dos funciones: una obtiene el identificador y la otra genera el cuerpo que se va a escribir. Separarlas permite comprobar la lógica sin abrir un diálogo real. En la integración, llama a `guardarComo(() => window.showSaveFilePicker({ suggestedName: "borrador.txt" }), () => new Blob([texto]))` desde el manejador del clic. Para este ejemplo, la aplicación debe capturar `texto` y la revisión que representa antes de empezar. No uses una variable mutable que pueda cambiar mientras el selector está abierto.

```js title="guardar.mjs"
export async function guardarComo(elegir, cuerpo) {
  let destino;
  try {
    destino = await elegir();
  } catch (error) {
    if (error?.name === "AbortError") return { estado: "sin-destino" };
    return { estado: "error", fase: "selector", error };
  }

  let flujo;
  try {
    const datos = await cuerpo();
    flujo = await destino.createWritable();
    await flujo.write(datos);
    await flujo.close();
    return { estado: "guardado", destino };
  } catch (error) {
    if (flujo) {
      try { await flujo.abort(); } catch { /* conserva el error original */ }
    }
    return { estado: "error", fase: "escritura", error };
  }
}
```

La distinción importante está en dónde se produjo `AbortError`. Si llega del selector, sabes que no obtuviste destino; no hace falta atribuirle una intención que no puedes observar. El borrador de WICG también contempla situaciones en las que el navegador no permite el destino seleccionado. En cambio, si el flujo rechaza durante escritura o cierre, ya hubo un destino y no existe confirmación de la operación. Incluso si el nombre del error se parece al de cancelación, conserva el aviso y la posibilidad de recuperar el documento. Para un rechazo normal del selector no muestres una alarma técnica; para errores de permisos, contexto, escritura o cierre, indica el siguiente paso que la persona sí puede tomar.

El [estándar File System de WHATWG](https://fs.spec.whatwg.org/) define el flujo de escritura y su cierre. En este patrón no te basta con que `write()` se resuelva: espera a `close()` antes de anunciar el guardado. El intento de abortar después de un error es una limpieza de mejor esfuerzo, no una garantía de reversión universal. Por la misma razón, evita prometer que un archivo elegido no puede quedar creado si la serialización posterior falla: lo que tu aplicación conoce con certeza es que esa revisión no recibió una confirmación de escritura.

## Conserva la revisión, no un booleano

Supón que la revisión 12 está guardada y que la revisión 13 inicia una escritura. La persona sigue editando y llega a la revisión 14 antes de que termine el cierre. En ese momento la revisión 13 sí quedó escrita, pero no la 14. Si el manejador termina con `hayCambios = false`, la edición de la revisión 14 parece a salvo cuando no lo está. Guarda por separado la revisión visible, la última revisión confirmada para ese archivo y, si existe, la última persistida como borrador. La variación de una de ellas no cambia automáticamente las otras.

Esa separación también sirve al cambiar de destino. Si la acción «Guardar como…» falla, conserva el identificador anterior y el borrador. Solo reemplaza la referencia activa después de confirmar la escritura en el destino nuevo. Si disparas dos guardados de un mismo archivo, evita que ambos flujos queden abiertos y que un cierre tardío reemplace una edición más reciente. Puedes desactivar temporalmente el botón o serializar las peticiones por documento, pero conserva el texto que se edita mientras tanto. Si el botón se desactiva, vuelve a habilitarlo también tras cancelación o error.

Un borrador automático guardado en IndexedDB cumple una función distinta. Es útil tras un cierre accidental, pero depende del origen, el perfil, la disponibilidad de almacenamiento y la política de borrado del navegador. No lo vendas como respaldo permanente ni como copia del archivo original. Registra un identificador del documento y la revisión en una misma transacción; muestra «Borrador recuperable» solo si esa transacción se confirma. Si no hay espacio, mantén la edición en memoria, avisa que no tendrá recuperación tras recargar y deja disponible la exportación. Antes de eliminar un borrador al confirmar un guardado, comprueba que no contiene cambios más recientes.

También conviene prestar atención a las escrituras de otro programa. Si la aplicación detecta que el archivo local cambió desde que abrió el documento, ofrece recargar o guardar una copia antes de reutilizar el destino. Comparar fecha y tamaño puede avisar de cambios evidentes, pero no es bloqueo exclusivo ni control perfecto de concurrencia. Si ambos editores pueden tocar el mismo documento y el contenido importa, diseña una forma visible de resolver la divergencia en lugar de elegir silenciosamente el último que guarda.

## Descarga como alternativa visible

Para texto pequeño, genera un `Blob`, crea una URL de objeto, coloca un enlace visible con `download` y deja que la persona lo active. La página puede ofrecer ese enlace después de un error, pero no hacer clic por ella. Revoca la URL cuando el enlace se retire o se reemplace y ya no pueda usarse. No la revoques antes de que el navegador tenga oportunidad de iniciar la descarga. Para archivos muy grandes, no extrapoles este ejemplo: la guía sobre [exportar CSV de gran tamaño](https://blog.osmanjimenez.dev/posts/exportar-csv-grandes-javascript-blob-streaming/) cubre cuándo el coste de ensamblar un único blob merece otro diseño.

El flujo de exportación tampoco necesita fingir que detecta el resultado de la descarga. Si quieres facilitar la recuperación, informa de la revisión que se entregó al navegador y conserva una acción para generar otra copia, sin marcar como actualizado un destino que la aplicación no conoce. Si los documentos usan una extensión o un formato específico, conserva su codificación al volver a abrir y no elijas el tipo solo por el nombre. Para texto, puedes comprobar una muestra con acentos, saltos de línea y caracteres no latinos para evitar que un resultado correcto de permisos esconda una exportación ilegible.

## Prueba el contrato y deja lo nativo para la matriz manual

El caso más fácil de olvidar es el cierre fallido después de una escritura que parecía correcta. Simula ese orden con un destino falso: registra `createWritable`, `write`, `close` y `abort`. Verifica que el resultado es error de escritura y no un guardado ni una solicitud de descarga. También prueba el éxito, la ausencia de destino, la falta de activación y un fallo al generar el cuerpo. En la interfaz, agrega un caso donde la última revisión visible cambie entre `write` y `close`, y comprueba que el documento sigue pendiente. Probar el retorno de la función sin comprobar qué ocurre con el borrador dejaría por fuera la parte más importante.

En Node.js 24.24.0 ejecutamos cinco casos con dobles: éxito, cancelación del selector, error de activación, rechazo en el cierre y error al preparar el cuerpo. El cierre rechazado produjo la secuencia `open → write → close → abort` y conservó el error de escritura; el fallo de preparación no abrió el flujo. Se comprobó el adaptador, no un selector nativo ni un backend del sistema de archivos.

Los dobles no demuestran que el navegador abra el selector ni que el sistema operativo acepte el destino. En un perfil y una carpeta de prueba, abre y guarda únicamente archivos descartables: primero un destino nuevo, luego una sobrescritura autorizada, un intento cancelado y un nuevo acceso después de recargar la página. Finalmente abre el editor en un entorno donde el selector no esté disponible y prueba que la etiqueta de copia es clara. Reabre en un visor independiente el archivo producido y verifica su contenido. No ensayes fallos de disco o permisos sobre archivos reales del usuario.

Si tienes poco tiempo para implementar el primer flujo, mantén «Descargar copia» y un borrador recuperable en vez de simular un guardado en el lugar. Cuando agregues el selector, podrás mejorar la experiencia sin cambiar esa garantía: ninguna cancelación ni fallo de escritura debe destruir lo que la persona todavía tiene abierto.
