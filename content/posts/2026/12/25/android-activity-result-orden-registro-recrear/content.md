Una pantalla ofrece dos acciones: elegir una imagen para el perfil e importar un documento a una carpeta. Ambas abren un selector del sistema, ambas reciben una URI y las dos funcionan durante una prueba manual ordinaria. Pero si Android recrea la pantalla mientras el selector está abierto, la segunda acción puede entregar su resultado a un callback asociado a la primera, o puede llegar al callback adecuado sin que la aplicación recuerde en qué carpeta debía guardar ese documento.

Hay dos correcciones distintas. Registra los launchers de forma incondicional, siempre en el mismo orden, y conserva por separado el identificador de la operación pendiente. El registro de AndroidX sabe a qué devolución de llamada corresponde el resultado; no sabe qué borrador, fila o carpeta esperaba modificar tu aplicación.

Para examinar la diferencia se ejecutó un modelo aislado con Python 3.12.16 y 15 aserciones el 25 de diciembre de 2026. El modelo reproduce una asignación secuencial de posiciones, una restauración de contexto y un destino idempotente. No ejecuta AndroidX, no lanza un selector real y no demuestra que un fabricante concreto restaure siempre una actividad. Las reglas de Android se contrastaron con su documentación oficial; los ejemplos Kotlin y el plan de instrumentación de esta guía son propuestas de implementación y verificación.

## Por qué migrar desde onActivityResult no basta

En la API anterior, la Activity que quería recibir un resultado asignaba un entero a cada petición, lanzaba otra actividad y luego tenía que discriminar esos enteros, interpretar el código de resultado y extraer los datos del Intent. En aplicaciones grandes terminaba apareciendo un dispatcher único con varias decenas de ramas, algunas pertenecientes a pantallas que ni siquiera existían cuando regresaba el usuario.

Android recomienda [Activity Result API](https://developer.android.com/training/basics/intents/result) como alternativa. El contrato especifica los tipos de entrada y salida, el launcher inicia la operación y el callback recibe un valor interpretado por el contrato. La mejora importante no es solo eliminar los números elegidos manualmente, sino separar la preparación del callback de la acción que dispara el selector.

| Elemento | Responsabilidad | No resuelve por sí solo |
| --- | --- | --- |
| ActivityResultContract | Convertir una entrada en una operación y analizar el resultado | Guardar el identificador de un borrador |
| ActivityResultLauncher | Lanzar la operación registrada | Garantizar una escritura única en el repositorio |
| ActivityResultRegistry | Asociar llamadas y callbacks; manejar resultados pendientes | Mantener vivo el árbol de objetos de negocio |
| SavedStateHandle | Conservar estado pequeño necesario para reconstruir la pantalla | Asegurar una transacción persistida |
| Repositorio local | Mantener operaciones y datos duraderos | Corregir registros hechos en un orden incorrecto |

La separación permite probar varias partes del flujo sin abrir actividades externas. Sin embargo, una migración superficial que reemplaza un entero por un launcher local dentro de un listener sigue siendo frágil. Registrar y lanzar son acciones con requisitos de ciclo de vida diferentes.

## El error que solo aparece después de recrear

Imagina dos callbacks que reciben exactamente el mismo tipo de dato. El primero interpreta una URI como imagen de avatar y el segundo como adjunto. Los contratos pueden ser distintos aunque los tipos de salida coincidan. El compilador no tiene suficiente información para saber en qué flujo debería utilizarse la URI.

El siguiente fragmento es un antipatrón ilustrativo, no una implementación para copiar:

```kotlin
if (isAvatarEnabled) {
    registerForActivityResult(ActivityResultContracts.GetContent()) {
        uri -> updateAvatar(uri)
    }
}
registerForActivityResult(ActivityResultContracts.OpenDocument()) {
    uri -> importAttachment(uri)
}
```

Durante la primera creación, el registro se realiza con el avatar habilitado. La aplicación lanza el selector de documentos. Al regresar, la Activity ha sido recreada y la condición del avatar todavía no está disponible o vale falso. El registro ya no presenta la misma secuencia. Incluso si finalmente se obtiene la configuración correcta, ese cambio ha llegado después de declarar los callbacks.

La documentación oficial exige conservar el orden de las llamadas a registerForActivityResult en cada creación de la Activity o Fragment. No es suficiente que los nombres Kotlin sean iguales: esos nombres no se convierten automáticamente en identificadores duraderos para el registro.

Hay una distinción útil entre **la disponibilidad de una acción** y **la existencia de su receptor**. Una función deshabilitada por una configuración remota puede esconder su botón, pero mantener registrado el launcher no implica iniciar la acción ni otorgar permisos. También permite decidir cómo manejar un resultado pendiente que se recibió después de deshabilitar la función.

Debes buscar especialmente estos casos durante una revisión:

- Registro dentro del listener de clic, porque la pantalla ya está iniciada al ejecutarse.
- Registro condicionado a datos que pueden desaparecer con la recreación.
- Ciclos que crean launchers según el número de elementos devueltos por un servidor.
- Varias funciones auxiliares que registran launchers y se llaman en un orden variable.
- Un launcher por cada fila de una lista que se puede reordenar.

La corrección más simple es tener pocos launchers declarados explícitamente, con condiciones solo al lanzar. Cuando la acción se inicia desde una fila, el identificador de la fila es contexto de la petición, no razón para registrar otra devolución de llamada.

## Una corrección con dos launchers y estado separado

En este diseño de ejemplo, Avatar y Documento se registran como miembros. No se condicionan a permisos, al contenido del ViewModel ni a la carpeta activa. Estas decisiones siguen perteneciendo al flujo que solicita la apertura.

```kotlin
class ImportActivity : ComponentActivity() {
    private val vm by viewModels<ImportViewModel>()

    private val pickAvatar =
        registerForActivityResult(
            ActivityResultContracts.GetContent()
        ) { uri ->
            vm.onAvatarResult(uri)
        }

    private val pickDocument =
        registerForActivityResult(
            ActivityResultContracts.OpenDocument()
        ) { uri ->
            vm.onDocumentResult(uri)
        }

    fun selectAvatar() {
        pickAvatar.launch("image/*")
    }

    fun selectDocument(folderId: String) {
        if (!vm.beginDocument(folderId)) return
        try {
            pickDocument.launch(arrayOf("application/pdf"))
        } catch (e: ActivityNotFoundException) {
            vm.onDocumentLaunchFailed()
        }
    }
}
```

El código representa el adaptador de pantalla; los métodos del ViewModel y los repositorios se implementan según las reglas de negocio. Es importante que el listener de selección se invoque cuando la pantalla esté lista: registrar antes de crear la Activity no implica que se pueda llamar a launch antes de alcanzar el estado CREATED. Tampoco se debe llamar a launch automáticamente desde onCreate al detectar una operación pendiente, porque el selector original podría seguir abierto o su resultado estar en camino.

El contexto de la petición debe quedar definido **antes** del lanzamiento. Si se conserva después, incluso un resultado inmediato de un contrato o un doble clic puede encontrar estado incoherente. El ViewModel debe poder consultarlo sin depender de la vista que originó el evento.

Un diseño pequeño puede guardar los valores de esquema en la misma entrada del SavedStateHandle, para evitar que un identificador de operación se combine por accidente con una carpeta distinta. Este núcleo de ejemplo devuelve contexto y deja al llamador la política de persistencia:

```kotlin
class ImportViewModel(private val state: SavedStateHandle) : ViewModel() {
    data class Pending(val requestId: String, val folderId: String)

    private val key = "pending_document"

    fun pendingDocument(): Pending? {
        val values = state.get<ArrayList<String>>(key) ?: return null
        if (values.size != 2) return null
        return Pending(values[0], values[1])
    }

    fun beginDocument(folderId: String): Boolean {
        if (pendingDocument() != null) return false
        state[key] = arrayListOf(
            UUID.randomUUID().toString(), folderId
        )
        return true
    }

    fun clearDocument(requestId: String) {
        if (pendingDocument()?.requestId == requestId) {
            state.remove<ArrayList<String>>(key)
        }
    }

    fun onDocumentLaunchFailed() {
        pendingDocument()?.let { clearDocument(it.requestId) }
    }
}
```

El segundo fragmento muestra únicamente el almacenamiento del contexto, no los métodos de recepción ni sus dependencias. En una aplicación real, onDocumentResult lee ese contexto, trata una URI nula como cancelación y, si la URI no es nula, solicita una importación al repositorio con requestId y folderId. Solo elimina el pendiente después de confirmar el estado terminal o de guardar un estado recuperable que permita continuar. Una excepción distinta durante launch merece un tratamiento acorde con su causa, incluyendo detectar errores de integración que no conviene ocultar.

Una operación en memoria podría sobrevivir a la rotación gracias al ViewModel. Eso no significa que sobreviva al fin del proceso. El artículo anterior sobre [estado guardado y recreación del proceso](/posts/android-savedstatehandle-restaurar-muerte-proceso/) estudia esta distinción. El estado guardado se asocia a la tarea y no es una garantía ante un cierre forzado, la eliminación de la tarea o el reinicio del equipo.

### Cuando elegir otra carpeta no debería cambiar la petición

Supón que el usuario importaba un PDF en la carpeta A. Mientras estaba en el selector, una sincronización cambió los datos del catálogo y la pantalla se reconstruyó con la carpeta B seleccionada. Si el callback utiliza la selección visible en ese momento, el documento acaba en B aunque el launcher sea correcto.

La recepción debe utilizar el contexto de A. Si la carpeta ya no existe o perdió permiso de escritura, la respuesta adecuada puede ser solicitar otra carpeta o cancelar, nunca asumir silenciosamente que el destino actual es equivalente. Una URI no nula significa que hay un documento elegido, no que el negocio autoriza asociarlo a cualquier destino.

Para operaciones que importan contenido valioso, resulta razonable persistir una fila pendiente en una base local antes del lanzamiento. Usa una clave única para la importación y registra el estado de la operación; así, si se restaura una petición que ya se importó, el repositorio puede detectar que no necesita repetir el efecto. Aunque AndroidX no promete que el callback vaya a repetirse normalmente, este diseño protege frente a reintentos o restauraciones propias de la aplicación y ventanas de fallo.

Hay un costo: las operaciones abandonadas pueden quedar pendientes sin un resultado. Conviene poder mostrar ese estado, limpiar solicitudes antiguas mediante una decisión explícita y distinguir una cancelación confirmada de una solicitud sin resolución. No confíes en un temporizador arbitrario para concluir que el selector se cerró.

## La URI también tiene un ciclo de vida

El ejemplo utiliza GetContent para obtener una imagen que se pretende consumir en el flujo actual y OpenDocument para seleccionar un documento cuyo acceso podría necesitar conservarse. No se puede tratar cualquier URI como una ruta de archivo ni suponer que convierte automáticamente una autorización temporal en una permanente.

La guía oficial del [Storage Access Framework](https://developer.android.com/training/data-storage/shared/documents-files) explica cómo conservar acceso para documentos obtenidos mediante este sistema. Si el proveedor y la concesión lo permiten, la aplicación puede intentar adquirir el permiso persistente de lectura con ContentResolver.takePersistableUriPermission. Debe manejar las excepciones y tener en cuenta que mover o eliminar el archivo puede volver inaccesible su URI.

Dos alternativas razonables son:

- **Copiar al almacenamiento privado** cuando la aplicación necesita una instantánea independiente del documento. Consume espacio y tiempo, pero evita depender de que el original permanezca disponible durante todo el flujo.
- **Conservar una referencia accesible** si el usuario necesita seguir trabajando sobre el documento original. Reduce duplicados, aunque obliga a comprobar que el permiso y el documento siguen válidos.

Una importación grande debe leer en un hilo de trabajo y completar su propia persistencia de manera controlada. Guardar la URI en SavedStateHandle, enviar una tarea asíncrona y borrar el contexto antes de confirmar el destino no equivale a un proceso de importación robusto. Tampoco conviene conservar bytes, imágenes grandes ni streams abiertos en el estado guardado de una pantalla.

## Experimento reproducible: separar enrutamiento y contexto

El modelo siguiente no implementa AndroidX. Usa posiciones enteras deterministas para mostrar por qué cambiar una secuencia puede cambiar la asociación, y representa el contexto de negocio mediante un diccionario serializado. Al escribir una importación simulada utiliza un identificador de solicitud como clave.


```python title="model.py"
import json

def slots(names):
    return dict(enumerate(names))

def deliver(key, handlers, saved, imported, uri):
    kind = handlers.get(key)
    if kind is None:
        return "no-handler"
    pending = saved.get(kind)
    if pending is None:
        return "no-context"
    request_id, target = pending
    if uri is None:
        saved.pop(kind)
        return "cancelled"
    if request_id in imported:
        saved.pop(kind)
        return "duplicate"
    imported[request_id] = (target, uri)
    saved.pop(kind)
    return "imported"

before = slots(["avatar", "invoice"])
ticket = next(k for k, v in before.items() if v == "invoice")
assert ticket == 1
assert slots(["avatar", "invoice"])[ticket] == "invoice"
assert slots(["invoice", "avatar"])[ticket] == "avatar"
assert ticket not in slots(["invoice"])
explicit = {name: name for name in ["invoice", "avatar"]}
assert explicit["invoice"] == "invoice"

original = {"invoice": ["r42", "folder-A"]}
restored = json.loads(json.dumps(original))
assert restored == original and restored is not original
data = {}
assert deliver(ticket, before, {}, data, "mock://doc") == "no-context"
assert data == {}
assert deliver(ticket, before, restored, data, "mock://doc") == "imported"
assert data == {"r42": ("folder-A", "mock://doc")}
assert restored == {}
assert deliver(ticket, before, json.loads(json.dumps(original)), data, "mock://doc") == "duplicate"
assert len(data) == 1
cancel = {"invoice": ["r43", "folder-B"]}
assert deliver(ticket, before, cancel, data, None) == "cancelled"
assert cancel == {} and len(data) == 1
print("OK: 15 assertions")
```

Ejecuta el archivo con python model.py; no requiere dependencias. El resultado observado con CPython 3.12.16 fue:

```text
OK: 15 assertions
```

En el experimento, el documento entrega su resultado a la posición 1. En una secuencia estable sigue correspondiendo a invoice; al invertir la secuencia pasa a avatar y, al eliminar una entrada, ya no existe esa posición. El identificador explícito invoice permanece estable en el diccionario alternativo. Estas son propiedades del modelo, no una descripción del valor numérico real que Android asigna a una petición.

Las demás aserciones comprueban que:

| Escenario modelado | Resultado observado |
| --- | --- |
| Callback correcto, contexto ausente | No se realiza ninguna escritura |
| Contexto restaurado con requestId y carpeta A | Una importación en A |
| Repetición con la misma petición anterior | Una sola entrada, sin duplicados |
| Cancelación de otra petición | Se limpia su contexto y no aumenta el número de entradas |

La serialización de Python no valida SavedStateHandle ni simula las reglas de almacenamiento de Android. Un diccionario tampoco ofrece las garantías de una transacción SQL. La utilidad del ejemplo es detectar fallos conceptuales en la lógica de asociación antes de invertir tiempo en un test de interfaz. Una base real necesita comprobar un índice único y definir qué sucede si falla una escritura de archivo después de reservar una operación.

## Identificadores explícitos para componentes reutilizables

Hay pantallas en que no resulta natural declarar los launchers como miembros de una Activity, por ejemplo, un controlador que encapsula selección de adjuntos. Android expone [ActivityResultRegistry](https://developer.android.com/reference/androidx/activity/result/ActivityResultRegistry) directamente. Su variante de register recibe una clave propia y un LifecycleOwner.

Con este enfoque, cada instancia debe tener una clave inequívoca y estable al recrearse. Una clave fija como document-picker puede funcionar para una única instancia, pero provocar colisiones si dos controladores están activos sobre el mismo registry. Una clave aleatoria generada en cada creación tampoco sirve para recuperar esa misma asociación. Combina un propósito estable con un identificador de instancia que el flujo pueda restaurar.

Registra antes de STARTED cuando uses un LifecycleOwner. El registro se asocia al ciclo de vida y libera el vínculo correspondiente al destruirlo. Sin LifecycleOwner, la variante de registro manual exige liberar el launcher cuando ya no se necesita. Esta alternativa no exime de conservar el contexto de negocio, ni convierte al registry en una cola de importación. Si la Activity solo tiene dos launchers estables, la primera solución ofrece menos superficie de error.

## Cómo verificar Android de verdad

Para una prueba instrumentada de la lógica de recepción, Android permite introducir un ActivityResultRegistry de prueba cuyo onLaunch llame a dispatchResult en lugar de abrir una Activity externa. De esa forma es posible suministrar una URI sintética o una salida nula y comprobar el destino sin incorporar proveedores reales. La prueba debe utilizar el método de registro que recibe explícitamente ese registry.

Después conviene ejecutar un recorrido adicional en un emulador o dispositivo de pruebas, con archivos de ejemplo que no contengan datos personales.

1. Abre una pantalla con ambos selectores registrados y una carpeta A estable. Lanza el selector de documentos y elige una URI de prueba. Comprueba que no se ejecuta la recepción de avatar y que se registra exactamente una importación en A.
2. Repite con cancelación; verifica que la carpeta y la imagen quedan intactas y que ya se puede iniciar otra solicitud.
3. Repite la selección y provoca una recreación de configuración con un emulador que la soporte. Comprueba que los launchers se registran de nuevo en el mismo orden.
4. Para examinar una muerte de proceso real, sitúa una aplicación de prueba en segundo plano, comprueba si el proceso es elegible para su terminación con am kill y verifica el cambio de PID antes de regresar. El escenario debe preservar la tarea y el selector si el sistema lo permite. Una rotación o ActivityScenario.recreate() por sí sola no prueba esto; force-stop elimina condiciones de restauración y no es un sustituto equivalente.
5. Cambia o elimina la carpeta de destino mediante datos sintéticos mientras llega el resultado. Confirma que nunca se utiliza otra carpeta por defecto.
6. Inyecta un repositorio que falla entre la recepción y la confirmación. Comprueba que la operación queda recuperable y que una segunda ejecución de la misma clave no duplica el archivo.

El paso de muerte de proceso depende del estado del sistema y del proveedor de documentos. Si aquel cierra el selector o descarta la tarea, anota esa observación como un resultado diferente, no como una recepción exitosa. Ninguno de estos recorridos instrumentados se ejecutó como parte del laboratorio Python.

El criterio de aceptación no es simplemente que aparezca una imagen o un PDF en pantalla. Debe llegar al callback correcto, conservar el destino original, respetar la cancelación y recuperar los fallos de escritura sin confundirlos con un resultado ausente. Esta separación deja una migración mucho más fácil de diagnosticar: primero se valida el enrutamiento de AndroidX, después la restauración del contexto y finalmente la consistencia de la importación.
