En [Markora](https://osmanjimenez.github.io/Markora/), elegir un documento de Markdown no significa abrirlo para escribir encima. El editor lee el archivo seleccionado como bytes, convierte los que admite en texto y crea un documento local. Al descargar, escribe un nuevo archivo con el texto actual del editor. Esa separación evita sobrescribir el original, pero tiene una consecuencia importante: **volver a descargar una nota no garantiza recuperar exactamente los mismos bytes que entraron**.

El análisis se basa en el código público de Markora fijado al commit `18d2292d8e0fb2ca536ff64e9053d652c5f6ad07`. Se ejecutó el importador real, con datos sintéticos, en Node.js 24.24.0 y se verificó la función de nombres del exportador. Se comprobó que la demo pública responde, pero no se ejecutó en ella un flujo completo de importación, persistencia y descarga. Tampoco se auditó el tráfico de toda la aplicación; la ausencia de subida describe los servicios de archivo revisados.

## Tres copias que cumplen funciones distintas

Pensemos en una carpeta con notas de campo: `salida.md`, `ideas.txt` y una imagen por error renombrada a `croquis.md`. Antes de abrir el editor ya hay archivos en disco; el usuario o su sistema de sincronización conservan su ruta y contenido. El segundo conjunto vive en el almacenamiento del editor. Allí cada nota puede adquirir un título, cambiar de contenido o quedar en un borrador. El tercero aparece al descargar: un archivo portátil que se lleva a otro editor, sube a Git por decisión de la persona o se comparte por el canal que ella elija.

En el código, la selección se convierte en una lista de objetos `File`. Cada archivo aceptado produce título, contenido, nombre de origen y tamaño. Al transferir el resultado al almacén, el [componente del espacio de trabajo](https://github.com/OsmanJimenez/Markora/blob/18d2292d8e0fb2ca536ff64e9053d652c5f6ad07/src/app/features/workspace/workspace-shell.component.ts#L956-L970) llama a `createImportedDocument(item.title, item.content)`: no le entrega un permiso de escritura ni una referencia de guardado a la ruta anterior. En este paso, importar es crear una nota nueva, no registrar un archivo que continuará sincronizándose con el disco.

La diferencia importa cuando una persona edita primero desde una aplicación de escritorio y luego desde una pestaña. Si ambas copias partían del mismo contenido, eso no las convierte en un documento compartido. Descargar una revisión y decidir cuál conservar es una operación distinta de editar. También importa para recuperar trabajo: un borrador que todavía no se descargó depende del almacenamiento de la aplicación, no del hecho de que exista aún el archivo inicial.

## Qué comprueba el importador y por qué lo hace en ese orden

La primera decisión es de producto: acepta `.md`, `.markdown` y `.txt` sin distinguir mayúsculas. No intenta interpretar cualquier extensión como Markdown aunque el contenido sea legible. La extensión ayuda a seleccionar entradas esperadas, pero **no certifica el contenido**: basta cambiar un nombre para que el primer filtro diga sí. El archivo `croquis.md` todavía tiene que pasar las comprobaciones de bytes.

La segunda comprobación mide el tamaño **antes** de pedir el búfer completo. El límite es `2 * 1024 * 1024`, es decir, 2.097.152 bytes o 2 MiB; los mensajes de la interfaz dicen «2 MB». Un carácter puede ocupar más de un byte. Una nota de un millón de caracteres no tiene necesariamente un millón de bytes. El servicio también verifica la longitud dentro de la función que procesa el búfer. Eso protege el mismo contrato si alguien llama a la función con bytes obtenidos por otro camino.

Luego el importador inspecciona si hay un byte NUL dentro de los primeros 4 KiB. Es una detección rápida de entradas que podrían ser binarias; no es un detector general de tipos ni un validador Unicode. Un archivo binario sin NUL en esa muestra podría pasar. Y un texto con codificación que intercala NUL, como muchas cadenas UTF-16, puede ser rechazado incluso si otro editor logra abrirlo. Es una frontera simple para un producto centrado en archivos de texto UTF-8, no una promesa de reconocer todas las codificaciones.

Por último se usa `TextDecoder('utf-8', { fatal: false })`. Esa opción permite producir texto aun cuando encuentre ciertas secuencias inválidas: el decodificador coloca el carácter de sustitución. El código también contempla quitar un BOM inicial si queda en la cadena; el decodificador UTF-8 ya puede consumir el BOM de entrada con sus opciones por defecto. Con cualquiera de esos efectos, el editor recibe una cadena para trabajar, no una copia que deba conservar cada byte del original.

## Una prueba con el servicio real, no solo con una réplica

En el laboratorio se transpilaron los servicios TypeScript del commit fijado y se ejecutaron con `File` y `TextDecoder` de Node.js. Se sustituyó únicamente el decorador de inyección de Angular; no se copió ni reemplazó la lógica de admisión. Las pruebas llamaron al importador público y a la función que prepara el nombre de la descarga. No arrancaron Angular ni un navegador.

| Archivo sintético | Resultado observado |
|---|---|
| `nota.MD` con BOM, «Café» y salto CRLF | Aceptado. El texto quedó sin BOM y conservó CRLF en el resultado del importador. |
| `binary.md` con bytes `41 00 42` | Rechazado por NUL en la muestra. |
| `justo.markdown` con 1.048.576 letras `á` | Aceptado con exactamente 2.097.152 bytes. |
| `grande.md` con una `á` más | Rechazado por tamaño. |
| `corrupto.txt` con bytes `c3 28` | Aceptado con texto `�(`, no recuperó la secuencia inválida. |
| `sin-permiso.csv` con texto legible | Rechazado por extensión. |

El lote devolvió tres aceptados y tres errores, en lugar de abortar al primer archivo rechazado. Para reproducir el contraste sin preparar seis archivos manualmente, el núcleo de la prueba es pasar objetos `File` con fragmentos de texto o arreglos de bytes al método `importFiles` en un proyecto que pueda importar el servicio:

```ts
const result = await importer.importFiles([
  new File([new Uint8Array([0xc3, 0x28])], 'corrupto.txt'),
  new File(['á'.repeat(1048576)], 'justo.markdown'),
  new File(['á'.repeat(1048577)], 'grande.md'),
]);

console.assert(result.imported[0].content === '�(');
console.assert(result.imported[1].sizeBytes === 2097152);
console.assert(result.errors[0].fileName === 'grande.md');
```

Este resultado también señala un posible refinamiento de interfaz. El servicio conserva razones por archivo, pero la rama del componente que recibe errores presenta el primero en una notificación. Antes de reintentar todo el lote, conviene revisar qué documentos ya aparecieron. Una evolución comprobable sería mostrar por separado aceptados y rechazados, marcar por qué falló cada entrada y ofrecer reintentar solo las rechazadas. En la prueba no se midieron rendimiento, consumo de memoria ni qué sucede al cerrar la pestaña en mitad de la persistencia.

## Qué sale al descargar y qué no sale

La descarga de Markdown arma un `Blob` con el texto actual y el tipo `text/markdown;charset=utf-8`. Crea una URL temporal para el contenido, monta un enlace con el atributo `download`, lo activa y programa la revocación de la URL. No escribe en el disco a través de un permiso continuo. El nombre se deriva del título, limpiando separadores, espacios y ciertos caracteres, y añadiendo `.md` si hace falta. La prueba comprobó que el título `notas: mapa/uno?` terminó como `notas-mapa-uno.md`. El navegador conserva la última palabra sobre carpeta, nombres repetidos y otras restricciones del sistema.

Ese flujo exporta **texto Markdown**, no una copia de la base del editor ni la totalidad del proyecto con metadatos y adjuntos. Tampoco se analizó aquí la ruta independiente para copiar contenido renderizado al portapapeles. Si el objetivo es migrar notas, descarga dos ejemplos representativos y ábrelos en el editor destino: uno con caracteres acentuados, otro con tablas, listas o enlaces relativos. Si un enlace depende de carpetas contiguas, mover solo el Markdown no mueve el archivo al que apunta.

El caso de los bytes inválidos muestra una pérdida que es fácil no detectar en una nota larga. Un archivo de texto decodificado con sustitución puede volver a descargarse como UTF-8 perfectamente válido, pero el carácter reemplazado ya no conserva el dato anterior. Para revisión de documentos de origen dudoso usaría un modo que rechace secuencias inválidas con `fatal: true` o que haga visible la advertencia, antes de sustituirlas. Es un cambio de producto, no un comportamiento implementado en el flujo revisado. Si lo que necesitas es conservación byte a byte, almacena el original intacto aparte o compara una suma de verificación; no uses como respaldo el resultado de convertirlo en texto editable.

## Elegir entre copia local, edición directa y respaldo

Para notas portátiles que no quieres subir al abrirlas, la copia de trabajo local tiene una ventaja clara: eliges cuándo sale otra copia y no arriesgas el original mientras experimentas. El costo es acordarte de exportar y reconocer cuál revisión es la vigente. Para mantener el archivo original alineado con cada edición, un editor con apertura y guardado directo sobre disco da una semántica más próxima a la de escritorio, pero debe resolver permisos, sobrescrituras, cambios externos y conflictos, además de compatibilidad entre navegadores si se implementa en web. Un servicio sincronizado entre equipos atiende otro problema y no se obtiene automáticamente por añadir un botón de descarga.

La [ficha pública de Orbit](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/public/registry/products/markora.json) registra Markora como una aplicación embebida con base Dexie/IndexedDB propia. Eso documenta una decisión del catálogo; no demuestra que todos los navegadores compartan borradores entre la URL directa y el marco embebido. Si dependes de esos borradores, verifica ambas entradas con un archivo desechable y guarda copias portátiles antes de borrar datos del sitio o cambiar de perfil. La [guía de diagnóstico de cuotas de IndexedDB](/posts/pwa-quota-exceeded-indexeddb/) ofrece el contexto complementario para errores de almacenamiento, no para errores de codificación o extensión.

Como comprobación final, vuelve a importar una nota descargada y compara el **texto** que esperas leer en ese segundo editor. Para verificar que no se toca el original, conserva sus bytes y su ruta antes y después; no te guíes por nombres parecidos. Esa distinción entre archivo original, estado local y copia descargada es lo que hace predecible el flujo de Markora.
