Dos disparadores distintos solicitan sincronizar las mismas notas: el usuario vuelve a abrir su aplicación Android y, casi al mismo tiempo, pulsa «Actualizar». Si ambos construyen un `OneTimeWorkRequest` y llaman a `enqueue()`, pueden terminar programando dos ejecuciones independientes. Si además la conexión reaparece después de una interrupción, una cola de trabajos que parecía vacía puede empezar a consumir recursos precisamente cuando el usuario vuelve a utilizar el teléfono.

La primera corrección no es introducir una bandera booleana en el ViewModel. Es asignar **un nombre estable al trabajo lógico** mediante `enqueueUniqueWork()` y elegir una política de conflicto explícita. Para una actualización que consulta el estado actual, normalmente conviene `KEEP`. Para sustituir una operación obsoleta, `REPLACE`. Para solicitudes cuyo orden y efectos separados importan, `APPEND` o `APPEND_OR_REPLACE`, según la recuperación que necesites.

Pero hay una segunda decisión independiente: cómo evitar que los datos o los efectos remotos se pierdan o se dupliquen. Una cola única no equivale a una transacción con el servidor.

Esta guía revisa los contratos públicos de AndroidX y utiliza una simulación ejecutada con Python 3.12.16 para comprobar decisiones y reproducir una carrera lógica. Los fragmentos Android son ejemplos de integración propuesta: no se ha ejecutado un emulador, un dispositivo físico ni el planificador real de WorkManager. Al final se indica cómo contrastar esos contratos con `work-testing`.

## El nombre identifica una responsabilidad, no una ejecución

WorkManager asigna un identificador a cada solicitud. Ese identificador sirve para consultar la ejecución concreta, pero generar un UUID distinto cada vez no permite reconocer si dos solicitudes representan el mismo trabajo funcional. Una etiqueta tampoco crea por sí sola una exclusión.

Imagina que la aplicación administra varios espacios de notas. Un nombre como `sync-notes` impide distinguir el espacio A del B. Si el usuario cambia de espacio, el nuevo intento podría descartarse por una sincronización pendiente que corresponde al anterior. Por el contrario, un nombre que incorpora la hora actual siempre será distinto, incluso para la misma responsabilidad.

Una opción intermedia es una clave estable por espacio y responsabilidad. Utiliza identificadores locales opacos, no nombres de usuarios, tokens ni correos. Conserva la clave en un único lugar y decide qué ocurre si cambias la arquitectura de las colas en una actualización de la aplicación.

```kotlin
fun requestNotesSync(
    context: Context,
    localSpaceId: String
): Operation {
    val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    val request = OneTimeWorkRequestBuilder<NotesSyncWorker>()
        .setInputData(workDataOf("spaceId" to localSpaceId))
        .setConstraints(constraints)
        .setBackoffCriteria(
            BackoffPolicy.EXPONENTIAL,
            30, TimeUnit.SECONDS
        )
        .addTag("notes-sync")
        .build()

    return WorkManager.getInstance(context).enqueueUniqueWork(
        "notes-sync:$localSpaceId",
        ExistingWorkPolicy.KEEP,
        request
    )
}
```

El fragmento asume las importaciones habituales de AndroidX WorkManager, `Context` de Android y `TimeUnit` de Java. Debe existir un `NotesSyncWorker` en tu aplicación. La operación que devuelve `enqueueUniqueWork` permite observar si el intento de encolado terminó; no es el resultado de la sincronización remota. Tampoco garantiza que el UUID recién construido sea el del trabajo que se ejecutará si se eligió conservar otro existente.

La restricción de conectividad permite al planificador seleccionar un momento adecuado. No prueba que tu servidor concreto responda, que exista Internet utilizable ni que la autenticación siga vigente. Esas condiciones requieren tratamiento dentro del trabajador.

## Cuatro políticas, cuatro contratos de producto

La [referencia de ExistingWorkPolicy](https://developer.android.com/reference/androidx/work/ExistingWorkPolicy) describe qué ocurre cuando intentamos programar trabajo con un nombre ya conocido. La decisión más importante es si las solicitudes son intercambiables o representan operaciones diferentes que deben conservarse.

| Política | Si hay una ejecución pendiente o activa | Intención habitual |
| --- | --- | --- |
| KEEP | Conserva el trabajo existente | Solicitudes equivalentes de lectura o sincronización |
| REPLACE | Cancela y sustituye | Recalcular una vista previa descartable |
| APPEND | Añade dependencias al final de la cadena | Acciones que no se deben saltar |
| APPEND_OR_REPLACE | Encadena, o inicia sin heredar requisitos fallidos/cancelados según el estado existente | Operaciones sucesivas con recuperación de una cadena rota |

La tabla simplifica una cadena lineal; WorkManager admite secuencias ramificadas. Con `APPEND` una solicitud puede depender de varias hojas, no necesariamente de una única ejecución. Los estados fallidos y cancelados requieren especial atención.

### KEEP: la repetición de la señal no representa trabajo nuevo

Es adecuado cuando dos disparadores comunican esencialmente lo mismo: «hay que revisar el estado». Una actualización de un catálogo local cuyo trabajador consulta la versión más reciente puede reunir múltiples pulsaciones sin repetir la misma operación de planificador.

En cambio, si el `inputData` incluye el texto de una nota en vez de su identificador, aparece un problema: mientras esté pendiente el trabajador para la versión A, la solicitud B puede no añadirse. KEEP no mezcla los argumentos de ambas solicitudes. Tampoco convierte una instantánea antigua en la nueva.

Por eso se recomienda guardar previamente los datos relevantes en almacenamiento duradero y pasar al trabajador una referencia estable. La solicitud de sincronización se vuelve una indicación de que hay actividad pendiente, no el único lugar donde existe la modificación.

### REPLACE: la intención anterior puede quedar obsoleta

Un editor de fotografías podría obtener primero una vista previa pequeña con valores antiguos y después una vista previa con valores nuevos. Si solo interesa el último cálculo, sustituir resulta sensato. Conviene trabajar con archivos temporales separados y publicar el resultado solo cuando corresponda a la revisión solicitada.

No trasladaría esa estrategia directamente a «subir cada modificación». Cancelar una ejecución local no puede deshacer una petición que el servidor aceptó. Incluso si el trabajador coopera con la cancelación en Kotlin, el servicio externo puede haber aplicado ya el cambio. Si hay que repetir la solicitud, otra capa debe reconocer si se está repitiendo la misma operación.

Tampoco es una solución universal para pulsaciones frecuentes: una sustitución en cada evento puede interrumpir trabajos una y otra vez. Limita los disparadores desde la interfaz y decide si realmente se necesita abortar el cálculo anterior.

### APPEND: importa que todas las acciones lleguen al final

Supón que un flujo convierte imágenes en un historial de pasos donde cada resultado depende del anterior. Es razonable crear una secuencia que conserve el orden de los pasos. APPEND extiende la secuencia con trabajo que queda sujeto al resultado de los requisitos previos.

Aquí «después» no significa exclusivamente «después de que termine». Un requisito previo fallido o cancelado puede propagar su estado a trabajo dependiente en lugar de permitir que continúe.

Esta dependencia es útil si el paso B solo tiene sentido cuando A preparó un archivo válido. Es perjudicial si A y B son dos peticiones independientes que simplemente compartían un turno de ejecución. Conservar el orden no debería convertir cualquier error anterior en una prohibición permanente de realizar otras acciones.

### APPEND_OR_REPLACE: recuperarse de una cadena ya rota

Esta política permite descartar requisitos previos fallidos o cancelados al incorporar trabajo nuevo cuando corresponde. Si el trabajo anterior está activo y el nuevo se encadena a él, no es una garantía de que el anterior vaya a terminar bien después de encolar el siguiente. Diseña también el manejo de fallos que ocurren más tarde.

No la trataría como una alternativa general a reintentar. `Result.retry()` expresa que una ejecución concreta necesita intentarse de nuevo con la política de espera configurada. Encadenar otra solicitud representa una decisión distinta y puede duplicar trabajo si ambas representan el mismo cambio.

## Laboratorio: una cola única puede conservar solicitudes y perder señales

El siguiente ejercicio comprueba un modelo deliberadamente reducido de una cadena con una sola hoja. Sus doce casos no son una implementación de AndroidX: modelan los resultados funcionales esperados según los contratos documentados. Sirven para revisar las reglas de negocio con rapidez sin requerir un SDK Android.

```python
def action(policy, previous):
    if previous is None:
        return 'new'
    if policy == 'KEEP':
        return 'keep' if previous in ('pending', 'running') else 'new'
    if policy == 'REPLACE':
        return 'cancel-and-new' if previous in ('pending', 'running') else 'new'
    if policy == 'APPEND':
        return {
            'pending': 'after', 'running': 'after',
            'failed': 'failed', 'cancelled': 'cancelled',
            'succeeded': 'ready'
        }[previous]
    if policy == 'APPEND_OR_REPLACE':
        return 'after' if previous in ('pending', 'running') else 'ready'
    raise ValueError(policy)

cases = [
    ('KEEP', None, 'new'),
    ('KEEP', 'pending', 'keep'),
    ('KEEP', 'running', 'keep'),
    ('KEEP', 'failed', 'new'),
    ('REPLACE', 'running', 'cancel-and-new'),
    ('REPLACE', 'succeeded', 'new'),
    ('APPEND', 'running', 'after'),
    ('APPEND', 'failed', 'failed'),
    ('APPEND', 'cancelled', 'cancelled'),
    ('APPEND', 'succeeded', 'ready'),
    ('APPEND_OR_REPLACE', 'failed', 'ready'),
    ('APPEND_OR_REPLACE', 'running', 'after'),
]

for p, state, expected in cases:
    assert action(p, state) == expected
print(f'{len(cases)} synthetic decisions matched')
```

Guarda este fragmento como `policy.py` y ejecuta `python policy.py`. La salida observada en CPython 3.12.16 fue `12 synthetic decisions matched`. No se midieron latencias, consumo energético ni ejecución Android. Las etiquetas de salida son decisiones del modelo, no constantes de WorkManager.

La diferencia concreta entre conservar una solicitud y preservar el trabajo pendiente aparece al añadir esta secuencia al mismo archivo:

```python
pending = ['A']
snapshot = pending.copy()
pending.append('B')

assert action('KEEP', 'running') == 'keep'

for x in snapshot:
    pending.remove(x)

assert pending == ['B']
print('KEEP snapshot race: pending B after A completes')
```

La salida observada confirma que B permanece en la cola de datos. No se ha perdido el registro de B, pero sí podemos haber perdido la señal que debía llevar a procesarlo: la nueva petición de trabajo fue absorbida por KEEP cuando A todavía estaba ejecutándose.

Incluso una implementación que lee la cola varias veces debe considerar una llegada nueva entre su última lectura y la finalización. Es un problema de diseño de protocolo, no una limitación exclusiva de Android. La solución depende del contrato de frescura: una reconciliación posterior persistente puede ser suficiente para notas, mientras que una operación urgente necesita una garantía de entrega distinta.

## Guardar los efectos y conservar un mecanismo de reconciliación

En una aplicación de notas, una secuencia razonable sería guardar cada modificación local y su estado pendiente en la misma transacción de base de datos. Después solicita sincronización con KEEP. El trabajador lee lotes limitados, verifica que corresponden al espacio correcto, envía la operación y marca como confirmada la revisión exacta que aceptó el servidor.

El identificador de la modificación debe conservarse cuando se reintenta después de una interrupción. Una clave de idempotencia, si la API la admite, ayuda a distinguir la misma modificación de otra modificación posterior. Si el servicio no proporciona un contrato equivalente, no atribuyas esa propiedad a WorkManager.

Cuando termina un lote y detecta más cambios, el trabajador puede seguir drenando una cantidad limitada de modificaciones o señalizar un trabajo de continuación. Evita bucles indefinidos que mantengan a un dispositivo activo mientras llegan datos continuamente. Conserva también alguna reconciliación independiente del último disparador: por ejemplo, una consulta al entrar en el espacio y un trabajo periódico para revisar pendientes según la tolerancia del producto al retraso.

Esta separación se parece a la explicación de [sincronización offline con una outbox e IndexedDB](/posts/sincronizacion-offline-pwa-outbox-indexeddb/), pero aquí el planificador es nativo. La outbox es un registro de efectos pendientes; WorkManager ofrece planificación persistente de trabajo. No tienen por qué ser la misma entidad.

Un diseño que agrega B a la cola antes de llamar a WorkManager conserva incluso el caso donde el proceso termina entre ambas acciones. Un proceso posterior puede descubrir B. En cambio, si el único registro de la modificación era el argumento de la solicitud descartada, quizá no haya nada que recuperar.

## No confundas trabajo único periódico con trabajo único puntual

Si tienes una reconciliación periódica, registra su propio nombre con `enqueueUniquePeriodicWork` y una política de tipo `ExistingPeriodicWorkPolicy`. No reutilices el enum de las solicitudes puntuales; se trata de un contrato diferente. Existe además UPDATE para modificar un trabajo periódico existente según sus reglas de actualización, sin modelar el cambio simplemente como cancelar y crear otro.

El intervalo periódico tiene un mínimo admitido de quince minutos y no garantiza una hora exacta de ejecución. La batería, la conectividad y otras restricciones intervienen en la planificación. Utilizar una sincronización periódica como reconciliación significa aceptar una ventana de retraso, no prometer un temporizador exacto.

Dos nombres distintos pueden permitir dos trabajadores simultáneos. Si se combina una revisión periódica con solicitudes inmediatas, una arquitectura posible es que la primera solo solicite el trabajo puntual con el mismo nombre estable. Otra es que ambos compartan un mecanismo duradero para reclamar modificaciones, de manera que una sola ejecución tenga el derecho de procesar una revisión. Evalúa también qué ocurre si un proceso falla con ese derecho adquirido; una bandera permanente podría impedir recuperar los cambios.

## Comprueba tu implementación real sin depender del reloj del teléfono

La biblioteca [work-testing](https://developer.android.com/develop/background-work/background-tasks/testing/persistent/integration-testing?hl=es-419) permite inicializar una instancia de WorkManager para pruebas y utilizar un TestDriver para satisfacer restricciones o retrasos de manera controlada. Agrega la dependencia de prueba con una versión compatible con la de tu runtime. En vez de esperar minutos, crea fixtures donde puedes mantener una solicitud pendiente mientras intentas programar otra.

Un recorrido de pruebas propuesto:

1. Crea una solicitud con retraso inicial y nombre fijo. Encola otra con KEEP y el mismo nombre; espera a que termine la operación de encolado. Consulta el trabajo único y verifica que la solicitud original sigue siendo la pendiente.
2. Repite con REPLACE. Comprueba el identificador nuevo y que la solicitud previa no sigue siendo candidata activa. No supongas que todos sus registros históricos se conservan.
3. Para APPEND, registra un trabajador previo y otro dependiente. Satisface primero las restricciones del anterior y confirma mediante estados y un registro sintético que el segundo respeta la dependencia.
4. Prepara un trabajador que falla deliberadamente y contrasta APPEND con APPEND_OR_REPLACE sobre una cadena fallida existente.
5. Controla mediante una barrera dentro de tu repositorio de notas la aparición de B después de capturar A. Verifica que una reconciliación posterior llegue a procesar B sin enviar la misma revisión dos veces.
6. Haz pruebas adicionales en dispositivo o emulador de la aplicación real para restricciones, cambios de conexión y recuperación tras interrupciones. No confundas el planificador de pruebas con una medida del comportamiento bajo Doze o políticas del fabricante.

No uses únicamente el número de UUID devueltos por la consulta para decidir si hubo duplicación: las secuencias pueden contener trabajos finalizados y pendientes. Examina estados, identificadores, resultados y especialmente los efectos sobre los datos. Observa el número de intentos y las claves opacas de revisión, sin escribir el contenido privado de las notas ni credenciales en logs.

La elección final puede expresarse así: si el disparador pide evaluar el estado más reciente, usa KEEP y revisa cómo recuperas una señal absorbida; si una intención sustituye a la anterior sin que esta deba completar sus efectos, considera REPLACE; si necesitas conservar dependencias, encadena explícitamente y define qué hacer ante fallos. En los tres casos, protege el dato y la semántica de reintento independientemente del planificador.
