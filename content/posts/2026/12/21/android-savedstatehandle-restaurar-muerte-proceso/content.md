Si giras el teléfono y el texto de una búsqueda sigue ahí, solo probaste que sobrevivió a un cambio de configuración. La actividad puede haberse creado de nuevo en el mismo proceso y haber recibido el mismo `ViewModel`. En cambio, si Android elimina el proceso en segundo plano para recuperar memoria, desaparecen ese objeto, sus flujos y la caché en memoria. Si el sistema conserva la tarea y puede restaurar su estado guardado, `SavedStateHandle` permite recuperar el texto e iniciar la búsqueda desde un `ViewModel` nuevo.

Esa distinción decide qué guardar. Conserva en `SavedStateHandle` la consulta y, si hace falta, un identificador pequeño que permita reconstruir la pantalla. No guardes allí las páginas completas de resultados. Mantén los resultados en el repositorio apropiado, con caché persistente solo si el producto la necesita. Esta guía usa un catálogo ficticio y presenta un protocolo de comprobación en emulador; no se ejecutó en un dispositivo ni se midió rendimiento.

## Tres historias para una misma pantalla

Imagina que escribes «guías de Kotlin» y abres un resultado. Si cambias el tamaño de la ventana, tu pantalla debería conservar el texto y evitar una recarga provocada exclusivamente por la recreación. Si vuelves desde Recientes después de que el sistema cerró el proceso, recuperar el texto no implica que sigan disponibles los mismos resultados en memoria; el catálogo puede cambiar o no haber conexión. Y si sales de la pantalla de búsqueda y abres una nueva, el producto puede querer empezar sin filtro. Estas son reglas distintas, aunque las tres se describan como «volver a la pantalla».

| Suceso | Qué puede seguir disponible | Qué no debes dar por hecho |
| --- | --- | --- |
| Cambio de configuración con el mismo ámbito | La instancia del ViewModel | Que la actividad o sus vistas sean las mismas |
| Proceso eliminado por el sistema, con tarea y estado restaurables | Los valores pequeños guardados por el sistema | Que sobrevivan los objetos, trabajos o suscripciones del proceso |
| Pantalla eliminada de la pila o tarea descartada | Los datos persistidos por la aplicación | Que vuelva el estado temporal de esa pantalla |

El [resumen oficial de estado de IU](https://developer.android.com/topic/libraries/architecture/saving-states?hl=es) separa precisamente estas duraciones: memoria del ViewModel para el ámbito vivo, estado guardado para reconstrucción y almacenamiento persistente para datos que deben sobrevivir al descarte de la tarea. Una preferencia como «usar resultados compactos siempre» pertenece a persistencia. La consulta del buscador de esta pantalla, en cambio, solo necesita volver cuando se restaura esa pantalla. Guardarla como preferencia global podría hacer que reaparezca al abrir otra instancia en un contexto distinto.

## Guarda una receta, no la pantalla renderizada

Define un contrato pequeño. En este ejemplo `query` es el texto de edición, incluidos los espacios si el usuario todavía está escribiendo. La búsqueda puede usar una versión normalizada sin cambiar el valor mostrado. Si hay dos filtros más, guarda códigos estables; no dependas de la posición que ocupen en una lista traducida. Al restaurar un filtro que ya no existe, usa una opción válida y conserva el texto de consulta. Que el estado haya sido restaurado no garantiza que los datos sigan vigentes.

En un proyecto Android con Jetpack Lifecycle, el núcleo del ejemplo es este. Es código de integración, no un proyecto completo: requiere que el proveedor real del ViewModel obtenga el handle del propietario de ese estado y que la pantalla recoja el flujo según su ciclo de vida.

```kotlin
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import kotlinx.coroutines.flow.StateFlow

class CatalogSearchViewModel(
    private val state: SavedStateHandle
) : ViewModel() {
    val query: StateFlow<String> = state.getStateFlow(QUERY, "")

    fun editQuery(text: String) {
        state[QUERY] = text
    }

    private companion object {
        const val QUERY = "catalog.search.query"
    }
}
```

La pantalla dibuja `query` y envía cambios a `editQuery`. El siguiente paso, omitido a propósito, define cómo combinar el flujo con el repositorio: por ejemplo, observar cambios de texto, derivar la consulta normalizada y solicitar resultados cuando corresponda. Si la consulta es vacía, enseña un estado inicial claro; si un valor fue restaurado, deja que el mismo flujo de búsqueda lo procese. No envíes además un evento exclusivo de «restaurar» si eso dispara una segunda petición en paralelo. Si los resultados dependen de un filtro adicional, construye una única clave de búsqueda a partir de ambos valores antes de aplicar el control de duplicados.

El [módulo de estado guardado de Jetpack](https://developer.android.com/topic/libraries/architecture/viewmodel/viewmodel-savedstate?hl=es) documenta el origen del handle y los tipos admitidos. No instancies un `SavedStateHandle()` suelto en el código de producción para sustituir al que entrega el propietario: obtendrías un mapa útil para el proceso actual, no una conexión improvisada al mecanismo de restauración. En una prueba unitaria sí puedes construir un handle con datos iniciales para comprobar cómo reacciona el modelo a un mapa que contiene `query`. Eso solo prueba la lógica con una entrada conocida, no que Android haya guardado y restaurado ese mapa.

## Qué sucede entre escribir y guardar

Asignar en el handle cambia el estado que ve el modelo; no escribe en disco una transacción duradera por cada pulsación. El tiempo importa: la documentación advierte que un cambio hecho mientras la actividad ya está detenida no queda guardado si no vuelve a pasar por inicio y detención. Por eso no uses el handle como destino de una operación que debe sobrevivir a un cierre desde cualquier situación. Si un borrador no puede perderse al quitar la tarea o después de un reinicio, necesita persistencia explícita y una estrategia para saber cuándo se confirmó la escritura.

El presupuesto de tamaño también cambia la decisión. El sistema guarda estado de distintas partes de la actividad; un mapa válido de tipos admitidos no es un cheque en blanco para meter imágenes, listas completas u objetos grandes. El [contrato de Bundle](https://developer.android.com/reference/android/os/Bundle) ayuda a entender la representación. Si restaurar implica leer datos pesados, muestra primero un estado de carga y recupera las filas del repositorio. Persistir un identificador de selección es más barato que persistir todo lo que la pantalla seleccionada estaba mostrando. Si el identificador ya no resuelve a un elemento, conserva el contexto disponible y ofrece volver a la lista; no fuerces una navegación a una ficha inválida.

## Comprueba dos recreaciones, con controles distintos

Para verificar la integración hace falta una app de prueba real. Configura una variante de depuración con un catálogo determinista y una marca pequeña de identidad de proceso y de instancia del ViewModel, visible en un registro local. No registres textos de búsqueda reales; aquí bastan dos cadenas sintéticas, por ejemplo «girasoles» y «planetas». Prueba con una actividad cuyo ciclo de vida no esté alterado por ajustes de desarrollo. Estas instrucciones son una prueba propuesta: las observaciones indicadas son criterios de éxito, no resultados medidos.

**Primero, el control de configuración.** Abre la búsqueda, escribe «girasoles» y registra el PID y la marca de instancia. Gira el emulador o provoca un cambio de configuración que no esté declarado como manejado directamente por la actividad. Confirma que la actividad nueva está en el mismo proceso y que la instancia del ViewModel conserva su identidad. El texto debería seguir disponible. Si la actividad nunca se recreó, el caso no demuestra que el modelo sobreviva a esa recreación. Si el PID cambió, tampoco es el control previsto. `ActivityScenario.recreate()`, documentado en la [referencia de AndroidX Test](https://developer.android.com/reference/androidx/test/core/app/ActivityScenario), sirve para un control automatizado de recreación; no simula por sí mismo el reinicio del proceso.

**Después, el caso con cambio de proceso.** Abre la búsqueda, escribe «planetas» y pulsa Inicio para llevar la actividad a segundo plano sin cerrar su tarea. Espera a que la app registre la detención de la actividad. En un emulador de pruebas, usa ADB sobre tu paquete de depuración. Sustituye el identificador del ejemplo por el de esa app y ejecútalo únicamente sobre el emulador y la aplicación de prueba:

```sh
adb shell pidof com.example.catalog
adb shell am kill com.example.catalog
adb shell pidof com.example.catalog
```

La segunda lectura de PID no debería encontrar ese proceso; si sigue ahí, la prueba no produjo la condición buscada. `am kill` actúa sobre procesos que el sistema puede matar, así que no asumas que la orden funciona con cualquier actividad en primer plano o servicio activo. El comportamiento de la herramienta figura en la [documentación de ADB](https://developer.android.com/tools/adb?hl=es). No sustituyas el paso por `force-stop`, limpiar datos o retirar la tarea: cambian la condición que intentas comprobar.

Vuelve desde Recientes a la misma tarea; no abras una ruta distinta con un enlace que pueda crear otra pantalla con otros argumentos. Comprueba que el proceso y el ViewModel son nuevos, que la consulta de «planetas» aparece y que los resultados se reconstruyen a partir de ella. Si el repositorio usa datos deliberadamente distintos en esa segunda ejecución, el texto puede seguir intacto mientras cambia la lista. Esa es una forma de separar restaurar la entrada de restaurar un resultado calculado. Si en el regreso se muestra otra actividad, registra esa observación como un problema de preparación o navegación: no es evidencia suficiente de que falle el handle.

**Prueba que el ensayo pueda detectar una regresión.** En una variante temporal sustituye el handle de la consulta por un flujo inicializado en memoria. En el control de configuración debería conservarse la consulta al mantenerse el modelo; en el caso con proceso nuevo debería perderse. Si las dos variantes conservan la misma cadena, comprueba que el texto no esté siendo restaurado por la vista, por argumentos de navegación o por otra cache persistente. Para aislar el modelo, registra su consulta inicial antes de que la pantalla le reenvíe eventos. La comparación útil no es solo «el filtro se ve», sino «el modelo nuevo parte del filtro anterior y sabe reconstruir los resultados».

### Cuando los datos no vuelven como esperabas

Si la cadena queda vacía, revisa primero si hubo realmente cambio de proceso y si se volvió a la misma tarea y al mismo ámbito de navegación. Después confirma que el ViewModel se obtiene de un propietario con estado guardado. En pantallas anidadas, tomar el modelo de la actividad cuando la ruta requiere un ámbito propio puede hacer que dos búsquedas interfieran entre sí. En cambio, obtenerlo de un propietario demasiado breve provoca que se descarte antes de lo esperado. Fija un dueño de estado según la duración que necesita esa búsqueda y usa el mismo criterio tanto al abrir como al restaurar.

Si vuelve el texto pero no la lista, separa el estado observado del trabajo que deriva de él. Un modelo que solo ejecuta la búsqueda al pulsar un botón físico no va a dispararla al nacer con una consulta restaurada. Puedes cargar al recoger el primer valor válido o mostrar que el filtro está listo y esperar acción, según el contrato de la pantalla. Una consulta recuperada no debería repetir operaciones que escriben o confirman algo: la restauración recompone una vista, no recrea la intención de enviar una orden. Añade una prueba para un resultado eliminado y otra sin conexión; el control de proceso no cuenta como prueba de ambos estados.

Por último, prueba que salir del flujo se comporta como se diseñó. Quita la tarea de Recientes y haz un arranque nuevo: en este ejemplo la consulta temporal no debe reaparecer por un almacenamiento global accidental. En una app que ofrece historial explícito, la sugerencia persistida puede seguir visible, pero es un estado diferente del campo restaurado de una búsqueda anterior. Evita que ambos mecanismos escriban en el mismo campo sin una precedencia clara. En la siguiente revisión pide tres evidencias: la instancia conservada durante la recreación, una instancia nueva al volver después del proceso muerto y un arranque que respeta la duración acordada. La primera por sí sola no demuestra las otras dos.

## Fuentes y referencias

- [Android: guardar estados de IU](https://developer.android.com/topic/libraries/architecture/saving-states?hl=es)
- [Jetpack: estado guardado para ViewModel](https://developer.android.com/topic/libraries/architecture/viewmodel/viewmodel-savedstate?hl=es)
- [Android: Bundle](https://developer.android.com/reference/android/os/Bundle)
- [AndroidX Test: ActivityScenario](https://developer.android.com/reference/androidx/test/core/app/ActivityScenario)
- [Android Debug Bridge](https://developer.android.com/tools/adb?hl=es)
