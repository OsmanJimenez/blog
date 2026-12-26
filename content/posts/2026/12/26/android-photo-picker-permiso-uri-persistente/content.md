Una aplicación permite adjuntar una fotografía a un borrador, muestra su miniatura y guarda el valor de `uri.toString()` en la base de datos. Al día siguiente, el usuario abre el borrador y encuentra un recuadro vacío. El registro sigue existiendo, pero ya no se puede leer el contenido. El error puede ocurrir incluso cuando la URI es correcta: se ha conservado el identificador, no necesariamente la autorización.

En Android, si el trabajo termina durante la selección actual, el permiso temporal del Photo Picker puede ser suficiente. Si necesitas reabrir la fotografía más tarde, solicita conservar el permiso de lectura con `takePersistableUriPermission` cuando el sistema te lo haya ofrecido. Si el producto promete que un borrador puede recuperarse sin depender de la galería ni de la conexión, importa una copia privada mientras todavía puedas leer el origen.

Estas tres decisiones no son intercambiables. En esta guía se distingue el contrato documentado de Android de un laboratorio de recuperación ejecutado con CPython 3.12.16 y archivos sintéticos, descrito más adelante. Se comprobaron trece condiciones en el modelo. No se ejecutó AndroidX, ningún emulador ni un dispositivo Android, por lo que la matriz de integración es una prueba pendiente, no un resultado de compatibilidad medido.

## El identificador no es un permiso ni un archivo

Una URI con esquema `content://` representa un recurso expuesto por un proveedor de contenido. No tienes por qué conocer la ubicación física de sus bytes. Puede ser una fotografía guardada en el dispositivo o una imagen remota que el proveedor hace accesible mediante el selector. No conviertas ese valor en una ruta de archivo quitándole el prefijo: no existe una correspondencia universal entre una URI y un archivo que tu proceso pueda abrir con `File`.

La documentación de [Photo Picker](https://developer.android.com/training/data-storage/shared/photo-picker?hl=es) describe una interfaz del sistema que concede acceso al contenido elegido. De forma predeterminada, ese acceso dura hasta que la aplicación se detiene o se reinicia el dispositivo. Si guardas el texto de la URI, el texto sobrevivirá a cualquiera de esos eventos; la concesión temporal puede no hacerlo.

La distinción práctica tiene tres dimensiones:

- **Identidad:** el registro contiene la referencia que devolvió el selector.
- **Autorización:** el sistema permite que la aplicación lea ese recurso en ese momento.
- **Disponibilidad:** el proveedor puede entregar los bytes que solicitas.

Un error en la última dimensión no se corrige solicitando otra vez un permiso si el problema real es que la conexión está caída. Tampoco arregla una concesión caducada guardar una segunda copia del mismo texto en otro lugar de la base de datos.

En un editor de imágenes, una miniatura previamente almacenada puede ocultar esta separación. El usuario ve su fotografía en la lista, pero el motor de exportación necesita abrir el original para conservar la resolución. Una restauración correcta debe comprobar el contenido que necesita la operación final, no inferir disponibilidad a partir de la vista previa.

## Elegir la política antes de abrir el selector

Supongamos una aplicación de notas que permite adjuntar imágenes a documentos locales. Tiene un modo de vista previa, un directorio de imágenes de referencia y borradores que pueden exportarse sin conexión. Los tres flujos utilizan el mismo selector del sistema, pero ofrecen promesas distintas.

| Operación | Política apropiada | Qué puede fallar |
| --- | --- | --- |
| Ver una foto recién seleccionada | URI temporal | La sesión puede terminar antes de continuar |
| Volver a una fotografía ajena | URI con permiso persistente | El proveedor puede no entregar el recurso |
| Editar un borrador recuperable offline | Copia privada | Espacio insuficiente, lectura o escritura interrumpida |
| Publicar un archivo independiente de la app | Exportación a almacenamiento compartido | Destino inaccesible o escritura incompleta |

Para la segunda operación conservar la URI evita crear otra copia de una imagen grande. Para la tercera, en cambio, depender del propietario original no da una garantía razonable: una fotografía puede desaparecer de la biblioteca o estar disponible únicamente mediante la red. Importarla aumenta el espacio utilizado y exige definir cuándo se elimina, pero separa la disponibilidad del borrador de la vida del objeto externo.

También conviene explicar esa diferencia en la interfaz. Una acción «vincular imagen» puede depender de que el recurso original permanezca accesible; una acción «importar imagen» debería confirmar cuándo terminan de copiarse los datos. Si el usuario selecciona diez fotografías, no muestres diez adjuntos listos antes de saber cuáles terminaron de copiarse.

## Conservar el permiso de lectura

El contrato `PickVisualMedia` de AndroidX permite recibir una URI de una foto o un vídeo sin diseñar una galería propia. La guía oficial propone integrar una versión de AndroidX Activity compatible con Photo Picker, y utilizar el contrato para que la biblioteca gestione la selección del sistema y sus alternativas de compatibilidad.

Este fragmento muestra el punto de entrada para una fotografía:

```kotlin
private val choosePhoto = registerForActivityResult(
    ActivityResultContracts.PickVisualMedia()
) { uri ->
    if (uri != null) {
        viewModel.onPhotoSelected(uri)
    }
}

fun chooseImage() {
    choosePhoto.launch(
        PickVisualMediaRequest(
            ActivityResultContracts.PickVisualMedia.ImageOnly
        )
    )
}
```

El lanzador se registra durante la preparación de la Activity o Fragment, no dentro de una operación de fondo. Si necesitas recuperar el contexto cuando se recrea esa pantalla, la guía de [Activity Result y orden de registro](/posts/android-activity-result-orden-registro-recrear/) desarrolla ese problema. Aquí nos concentramos en lo que sucede después de recibir la URI.

La capa que administra los adjuntos puede intentar conservar la concesión de lectura. Recibe un `ContentResolver` de la aplicación y no necesita retener una referencia a la Activity:

```kotlin
fun persistRead(resolver: ContentResolver, uri: Uri): Boolean {
    return try {
        resolver.takePersistableUriPermission(
            uri, Intent.FLAG_GRANT_READ_URI_PERMISSION
        )
        resolver.persistedUriPermissions.any {
            it.uri == uri && it.isReadPermission
        }
    } catch (ex: SecurityException) {
        false
    }
}
```

La llamada no crea permisos de la nada. [ContentResolver](https://developer.android.com/reference/android/content/ContentResolver) únicamente permite conservar concesiones que se ofrecieron como persistibles. El argumento de la operación expresa lectura o escritura; aquí solicitamos exclusivamente lectura. No pases una combinación de flags imaginando que puedes convertir el acceso de solo lectura del Photo Picker en autorización de escritura.

Si devuelve falso, tenemos un resultado de negocio que manejar. La selección podría seguir siendo legible durante el flujo actual: si el usuario había elegido importar, podemos intentar la copia de inmediato. Si pretendía vincular la foto sin duplicarla, necesitamos informarle de que no podemos garantizar la reapertura.

Si devuelve verdadero, tampoco debemos afirmar que la imagen está disponible indefinidamente. La lista de permisos persistentes sirve para diagnosticar autorización, no comprueba bytes, disponibilidad del proveedor ni formatos multimedia. Antes de exportar, usa una nueva apertura del recurso y trata los errores de acceso.

Android documenta asimismo un límite de cinco mil concesiones de contenido multimedia simultáneas para Photo Picker, con sustitución de las más antiguas al superar la capacidad. No diseñes un catálogo permanente suponiendo que puedes conservar cualquier número de referencias. Para comprender qué ocurre cuando se elimina un documento externo, consulta también la documentación de [acceso a documentos compartidos](https://developer.android.com/training/data-storage/shared/documents-files).

Cuando un vínculo deja de ser necesario, puedes liberar el permiso persistente mediante `releasePersistableUriPermission` con el flag de lectura. Hazlo cuando no haya otros borradores ni trabajos que utilicen la misma concesión. Una aplicación con varias referencias al mismo archivo necesita coordinación; eliminar una fila no implica que las demás hayan dejado de necesitar acceso.

## Importar los bytes sin depender de la galería

El almacenamiento interno de archivos de la aplicación, accesible mediante `filesDir`, es adecuado para adjuntos que forman parte del borrador. Tiene un propósito diferente a la caché, que el sistema puede limpiar cuando necesita espacio. La documentación de [almacenamiento de la app](https://developer.android.com/training/data-storage/app-specific) permite leer y escribir en ese directorio sin solicitar permisos generales de almacenamiento.

El siguiente ejemplo es una función de infraestructura ilustrativa para Android. Debe invocarse fuera del hilo principal. La aplicación impone un límite de bytes propio y genera nombres internos independientes del nombre sugerido por el proveedor. Escribe primero en un archivo temporal del mismo directorio y no expone el archivo como adjunto hasta terminar.

```kotlin
fun importPhoto(
    context: Context,
    uri: Uri,
    maxBytes: Long
): File {
    require(maxBytes > 0)
    val dir = File(context.filesDir, "attachments")
    check(dir.isDirectory || dir.mkdirs())

    val key = UUID.randomUUID().toString()
    val partial = File(dir, "$key.part")
    val completed = File(dir, "$key.bin")

    try {
        val source = context.contentResolver.openInputStream(uri)
            ?: throw IOException("No se pudo abrir la URI")
        source.use { input ->
            partial.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val count = input.read(buffer)
                    if (count == -1) break
                    if (count.toLong() > maxBytes - total) {
                        throw IOException("Archivo demasiado grande")
                    }
                    output.write(buffer, 0, count)
                    total += count.toLong()
                }
            }
        }
        if (!partial.renameTo(completed)) {
            throw IOException("No se pudo finalizar la copia")
        }
        return completed
    } finally {
        partial.delete()
    }
}
```

La función conserva los bytes recibidos, no convierte la imagen a un formato nuevo. La extensión interna no expresa un MIME; el decodificador deberá interpretar y validar el contenido. En producción falta incorporar cancelación cooperativa, comprobación del formato y límites de dimensiones, reserva o cuota de almacenamiento, cifrado si las necesidades del producto lo requieren, y una política de recuperación después de terminar abruptamente el proceso. Un tamaño de buffer de 64 KiB es una elección ilustrativa, no un óptimo medido.

La operación de renombrar tampoco garantiza una transacción entre el archivo y la base de datos. Si Android termina el proceso entre el renombrado y el registro del adjunto, puede quedar un archivo final sin propietario. Si la base indica que el elemento está listo antes de cerrar la copia, se puede producir el fallo inverso. Para gestionar ambas situaciones usa una fase en la base de datos, completa el archivo y después actualiza esa fase; al iniciar, reconcilia operaciones pendientes y archivos no referenciados sin eliminar los que estén siendo utilizados.

No almacenes los bytes en una variable de actividad y esperes recuperarlos después de una terminación. Tampoco envíes una URI temporal a un trabajador diferido sin evaluar su duración. [WorkManager y trabajo único](/posts/android-workmanager-trabajo-unico-keep-replace-append/) explica cómo impedir duplicación de trabajos; eso soluciona la planificación, pero no aporta permisos de lectura al archivo.

## El laboratorio: reproducir decisiones, no Android

Para comprobar la lógica de recuperación sin descargar una galería ni solicitar permisos reales se ejecutó el siguiente modelo en CPython 3.12.16. El proveedor sintético representa una URI que contiene bytes de prueba, una concesión temporal y una persistente. Un reinicio simulado limpia la primera, y una eliminación simulada retira los bytes del proveedor. La copia privada se escribe realmente en un directorio temporal del entorno de pruebas.

El código es reproducible sin dependencias:


```python title="lab.py"
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory

@dataclass
class ProviderModel:
    media: dict = field(default_factory=lambda: {"u": b"demo-photo"})
    temporary: set = field(default_factory=set)
    persistent: set = field(default_factory=set)
    offered: set = field(default_factory=set)
    online: bool = True

    def select(self, uri, persistable=True):
        self.temporary.add(uri)
        if persistable:
            self.offered.add(uri)

    def take(self, uri):
        if uri not in self.offered or uri not in self.temporary:
            raise PermissionError(uri)
        self.persistent.add(uri)

    def restart(self):
        self.temporary.clear()
        self.offered.clear()

    def open(self, uri):
        if uri not in self.temporary | self.persistent:
            raise PermissionError(uri)
        if not self.online:
            raise OSError("offline")
        return self.media[uri]

    def release(self, uri):
        self.persistent.discard(uri)

def resolve(provider, uri, local):
    if local is not None and local.is_file():
        return "ready", local.read_bytes()
    try:
        return "ready", provider.open(uri)
    except (PermissionError, KeyError):
        return "needs_selection", None
    except OSError:
        return "retry_later", None

p = ProviderModel()
p.select("u")
assert resolve(p, "u", None) == ("ready", b"demo-photo")
p.restart()
assert resolve(p, "u", None)[0] == "needs_selection"
p.select("u", persistable=False)
try:
    p.take("u")
except PermissionError:
    assert not p.persistent
else:
    raise AssertionError("invalid grant accepted")
p.select("u")
p.take("u")
assert "u" in p.persistent
p.restart()
assert resolve(p, "u", None)[0] == "ready"
p.online = False
assert resolve(p, "u", None)[0] == "retry_later"
p.online = True
with TemporaryDirectory() as folder:
    local = Path(folder) / "original.bin"
    local.write_bytes(p.open("u"))
    assert local.read_bytes() == b"demo-photo"
    del p.media["u"]
    assert "u" in p.persistent
    assert resolve(p, "u", None)[0] == "needs_selection"
    assert resolve(p, "u", local) == ("ready", b"demo-photo")
    p.release("u")
    assert not p.persistent
    assert resolve(p, "u", local)[0] == "ready"
    local.unlink()
    assert resolve(p, "u", local)[0] == "needs_selection"
print("13 assertions passed")
```

Se ejecuta con `python lab.py`. Las trece aserciones finalizaron correctamente. La prueba comprueba el estado anterior y posterior de la referencia temporal, el rechazo de una concesión no ofrecida, la reapertura de la referencia persistida tras el reinicio simulado, el tratamiento de una indisponibilidad transitoria, el mantenimiento de la copia privada al eliminar el original, y la liberación de permisos.

| Escenario del modelo | Resultado comprobado |
| --- | --- |
| Guardar URI temporal, reiniciar | `needs_selection` |
| Concesión no ofrecida como persistible | Rechazo sin permiso persistente |
| Conservar permiso, reiniciar | `ready` |
| Medio persistido, proveedor offline | `retry_later` |
| Original eliminado, concesión persistente aún registrada | `needs_selection` |
| Original eliminado, copia privada disponible | `ready` con los bytes originales |
| Copia eliminada y concesión liberada | `needs_selection` |

Esta implementación simplifica deliberadamente el proveedor. La respuesta `KeyError` representa una ausencia definitiva en el modelo; Android no utiliza esa excepción para describir proveedores de contenido. Un fallo de lectura real puede ser ambiguo, por ejemplo si el documento no está disponible durante la conexión. No conviene convertir automáticamente cualquier `FileNotFoundException` en un borrado permanente. La capacidad de distinguir errores depende del proveedor y de lo que observamos al reintentar.

La prueba tampoco simula el límite de concesiones, la selección de imágenes remotas, la cancelación de la corrutina ni el cierre inesperado mientras se escribe un archivo. Sirve como prueba de una política de estados, no de las APIs Android del ejemplo ni de rendimiento. El objetivo es que un fallo de autorización no borre el borrador completo y que el usuario tenga una opción de recuperación proporcionada al problema.

## Compatibilidad: selector nativo, alternativa y permisos parciales

Consulta la referencia de [PickVisualMedia](https://developer.android.com/reference/androidx/activity/result/contract/ActivityResultContracts.PickVisualMedia) para conocer la selección de la implementación disponible. La biblioteca puede recurrir a `ACTION_OPEN_DOCUMENT` cuando no dispone de un selector adecuado. Si integras una galería propia mediante permisos de almacenamiento, esa es otra arquitectura que debes probar aparte.

En particular, no confundas la concesión sobre una URI devuelta por Photo Picker con el permiso de acceso parcial de Android 14. El segundo se aplica a aplicaciones que necesitan consultar la biblioteca multimedia mediante los mecanismos de acceso correspondientes; [la guía de Android 14](https://developer.android.com/about/versions/14/changes/partial-photo-video-access) detalla cómo adaptar una galería propia y gestionar la reselección. El primero permite adjuntar explícitamente los elementos seleccionados por el usuario.

Solicitar permiso para toda la biblioteca por defecto no evita que el recurso concreto desaparezca de ella. Si solo necesitas adjuntar la foto elegida, aumentar el alcance de tus permisos introduce un coste de privacidad y no responde a la necesidad de recuperación offline.

Para probar una aplicación Android real, prepara un borrador con una fotografía local y otro con un medio de un proveedor remoto, si tu entorno dispone de él. Ejecuta en una instalación de pruebas esta matriz:

1. Selecciona un elemento, sal del flujo y comprueba que no se almacena nada si el usuario cancela.
2. Para la política temporal, guarda solo la URI, termina el proceso de prueba y vuelve a abrir el borrador. Registra si puedes abrir el recurso; no des por sentado que terminar una pantalla equivale a perder todo permiso.
3. Para la política persistente, comprueba la concesión y la lectura, reinicia el dispositivo de prueba y vuelve a abrir tras desbloquearlo. Comprueba los bytes mediante una lectura real.
4. Importa una copia, elimina únicamente el contenido sintético de prueba en el proveedor y comprueba que el archivo interno conserva los bytes. En el flujo por referencia, ofrece reseleccionar en lugar de perder el documento.
5. Fuerza una interrupción durante una copia y comprueba que no aparece como adjunto una copia parcial. Mide el límite de espacio con datos sintéticos y una cuota artificial de la app.
6. Ejecuta la misma lógica en un dispositivo con el selector disponible y en otro con la alternativa de documentos. Anota Android, versión de AndroidX, proveedor y resultado.

Toda esta matriz está propuesta para integración; los pasos no se ejecutaron en un dispositivo. Conviene añadir pruebas cuando varias notas comparten la misma URI, porque liberar prematuramente la concesión de una afecta al resto de referencias. Evita registrar URIs completas y nombres de fotos reales en telemetría: a menudo basta con la política elegida, la etapa de procesamiento y la categoría de error.

## Qué prometer al recuperar un borrador

Para una vista previa inmediata basta con un recurso legible durante la operación actual. Si el usuario desea conservar un enlace a un original que administra fuera de la aplicación, intenta obtener el permiso persistente y vuelve a validar la apertura cuando sea necesario. Si el borrador necesita bytes autónomos, reserva espacio e importa una copia antes de confirmar que el material está preparado.

La copia privada no es equivalente a una exportación: su permanencia está vinculada a la instalación y los datos de la aplicación. Si el usuario quiere llevarse el trabajo a otra aplicación o conservarlo al desinstalar, ofrécele una exportación explícita a un destino adecuado. En una interfaz que explique esa diferencia, perder acceso al original es un incidente recuperable, no la desaparición silenciosa del trabajo realizado.
