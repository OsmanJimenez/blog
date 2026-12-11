Abres tu editor en una pestaña y ves todos tus borradores. Abres exactamente la misma URL dentro de un portal mediante un iframe y la lista aparece vacía. Antes de cambiar Dexie, subir la versión de la base o restaurar datos, comprueba qué contexto está leyendo el navegador. La base original puede seguir intacta.

## Qué cambia al pasar de una pestaña a un iframe

IndexedDB guarda datos en el navegador. En una pestaña normal, la URL de la app determina su origen: protocolo, host y puerto. Un cambio de host o de puerto basta para que la nueva URL no vea la base anterior. Un cambio de ruta, por sí solo, no crea otro origen.

En Chrome, un iframe de un sitio distinto añade otra separación. El navegador puede distinguir el almacenamiento de la misma app según el sitio que aparece en la barra de direcciones. Por eso puedes conservar una base al abrir la app directamente y ver otra al embeberla. El nombre de la base, sus tablas y hasta el código pueden ser idénticos.

| Cambio                                                              | Qué comprobar primero                                                                     |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Cambiaste de `localhost:4200` a `localhost:4300`                    | Son orígenes distintos. Compara la URL exacta, incluido el puerto.                        |
| Cambiaste de `/editor` a `/editor/notas`                            | Es el mismo origen. Revisa el nombre de la base, el espacio seleccionado o los filtros.   |
| La misma URL funciona sola, pero no dentro de un sitio distinto     | Comprueba si Chrome separa el almacenamiento entre esos contextos.                        |
| El iframe no abre o el navegador da un error al acceder a IndexedDB | Resuelve primero el bloqueo o el error. No es lo mismo que una base accesible pero vacía. |

No confundas **origen distinto** con **sitio distinto**. Por ejemplo, `hub.example.com` y `editor.example.com` son orígenes diferentes pero, bajo HTTPS, normalmente pertenecen al mismo sitio. En cambio, `editor.otro-dominio.com` no pertenece al sitio de ese hub. Usa la URL final: una redirección hacia otro dominio puede cambiar la comparación.

## Cómo comprobarlo sin tocar tus documentos

1. En un perfil normal de Chrome, abre el editor directamente y crea un borrador desechable. Ponle un nombre fácil de reconocer, como `prueba-directa-iframe`. Recarga y comprueba que siga ahí.
2. En ese mismo perfil, abre el portal y entra al editor embebido. Verifica que cargó la misma URL final y selecciona el mismo espacio. Busca el borrador.
3. Si no aparece, crea un segundo borrador desechable desde el iframe, por ejemplo `prueba-embebida-iframe`. Recarga el portal y verifica que siga ahí.
4. Vuelve a abrir el editor directamente. Si el borrador directo sigue visible pero el del iframe no aparece, y cada uno sobrevive a su propia recarga, tienes evidencia de dos contextos con almacenamiento separado. No demuestra una pérdida de datos.

Si ninguno sobrevive a su propia recarga, la prueba no confirma particionado. Revisa errores de escritura, modo privado, selección de perfil y si el entorno embebido restringe el acceso a almacenamiento. Si un borrador aparece en la interfaz pero no en el otro contexto, también descarta una diferencia de filtros o de cuenta.

En Chrome puedes usar **DevTools → Application → IndexedDB** como comprobación adicional. Mira el contexto de la página o del marco antes de interpretar lo que ves. No empieces por **Clear site data**: borrarías precisamente la evidencia que necesitas y puedes eliminar documentos locales que no tienen respaldo.

## Cuándo cambiar el diseño y cuándo no

### Abrir fuera del iframe cuando la app es dueña de sus datos

Si el portal sirve para descubrir herramientas y el editor ya guarda tus borradores, la solución más sencilla suele ser **Abrir en pestaña**. Conservas el almacenamiento directo y no necesitas añadir un servicio de sincronización para arreglar un problema de navegación. Si mantienes el iframe, avisa cerca del botón de edición que la vista embebida puede tener datos independientes.

Orbit ofrece un caso útil para esta decisión: su [entrada de Trazena en el catálogo](https://github.com/OsmanJimenez/Orbit/blob/main/public/registry/products/trazena.json) tiene en cuenta el almacenamiento del navegador en el modo embebido. Eso documenta una restricción de diseño; no demuestra que todos los productos del catálogo se comporten igual.

### Transferir un archivo cuando solo necesitas encadenar dos herramientas

Si el usuario prevé editar un Markdown en una app y pasarlo a otra, quizá baste con **Exportar** e **Importar**. Haz explícito si se está creando una copia y conserva el identificador de origen solo si tienes reglas claras para evitar duplicados. También conviene informar qué campos no viajan con el archivo: etiquetas, historial de versiones o adjuntos, por ejemplo.

Si integras ambas apps y puedes modificar las dos, un intercambio explícito por `postMessage` puede ahorrar el paso manual. No hace que las apps compartan IndexedDB. Define los tipos de mensaje que aceptas, verifica el origen y la ventana emisora, usa un destino exacto y valida el contenido antes de guardarlo. No envíes una base completa cuando solo hace falta una nota.

### Compartir almacenamiento solo si comparten realmente un origen

Servir dos apps bajo rutas del mismo origen permite diseñar un almacenamiento común, pero no comparte bases automáticamente: deben acordar nombre, esquema, versiones y responsabilidades. Es una decisión de arquitectura, no un truco para recuperar datos de otro dominio. Tampoco conviene reunir aplicaciones que necesitan aislamiento solo para eliminar un clic en el portal.

## Regla de decisión

Si tu requisito es **abrir la herramienta**, enlázala. Si es **mover un documento**, diseña una transferencia explícita. Si es **mantener el mismo estado en dos lugares**, define quién guarda la versión original, cómo se sincroniza y qué ocurre ante conflictos. Cada requisito tiene un coste distinto; ninguno se resuelve de forma fiable cambiando el nombre de una base o reinstalando el service worker.

Antes de cerrar el diagnóstico, repite la prueba con el navegador y la modalidad que realmente usa tu público. Una pestaña, un iframe y una PWA instalada no son sustitutos de esa comprobación.
