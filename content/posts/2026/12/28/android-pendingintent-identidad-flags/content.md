Una aplicación Android crea dos notificaciones de recordatorios, una para pagar la electricidad y otra para reservar una cita. Ambas abren la misma actividad y llevan un identificador distinto en `putExtra`. Al tocar la primera, se abre la segunda. En otra variante, cancelar una alarma elimina una diferente. Los identificadores en la base de datos eran correctos; el error estaba en cómo Android identificó el `PendingIntent`.

Para solucionarlo hay que separar la identidad de una operación diferida de los datos que transporta. Modificar solo los extras no basta necesariamente para crear otra operación. Además, `FLAG_IMMUTABLE` protege frente a modificaciones realizadas por quien invoque la operación, pero no impide que la propia aplicación creadora actualice sus datos mediante `FLAG_UPDATE_CURRENT`.

Esta guía presenta una estrategia para notificaciones locales con identificadores sintéticos, los casos en que tiene sentido usar un código de petición distinto o una URI propia y una matriz de pruebas instrumentadas. Los ejemplos siguen el contrato de Android Developers; no se ejecutaron en un dispositivo ni se atribuye un resultado de laboratorio a una aplicación real.

## Una autorización que vive más allá de una actividad

Un `Intent` describe una operación que una aplicación quiere realizar, por ejemplo abrir una actividad o enviar una difusión. Un `PendingIntent` permite entregar a otra entidad, como el sistema de notificaciones, la capacidad de realizar posteriormente esa operación en nombre de la aplicación creadora.

El sistema mantiene el token que representa esa capacidad aunque el objeto Kotlin que se utilizó para crearlo se destruya. La API permite volver a obtener un token equivalente si los parámetros de identidad coinciden y sigue activo. Por tanto, el ciclo de vida de un objeto en el proceso de la aplicación no define por sí solo la identidad ni la vigencia de la operación pendiente.

En el caso de notificaciones, el identificador que se entrega a `NotificationManager.notify` identifica la notificación dentro de su propio ámbito. El `PendingIntent` que se adjunta identifica otra cosa: la acción a ejecutar cuando alguien interactúe con ella.

Es perfectamente posible tener dos notificaciones distintas apuntando al mismo token pendiente. Eso puede ser deseable si las dos abren una pantalla general. No sirve si una debe abrir un detalle y la otra un detalle diferente.

## El ejemplo que falla aun usando FLAG_IMMUTABLE

Imaginemos dos llamadas de creación. Sus actividades destino, acciones y códigos de petición coinciden; únicamente cambian los extras.

```kotlin
fun brokenIntent(context: Context, reminderId: String): PendingIntent {
    val intent = Intent(context, ReminderActivity::class.java)
        .putExtra("reminder_id", reminderId)

    return PendingIntent.getActivity(
        context,
        0,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
}
```

El parámetro `reminderId` parece suficiente para distinguir las operaciones en el código, pero los extras no forman parte de la comparación que utiliza el sistema para encontrar operaciones equivalentes. Android documenta que se basa en los atributos de `Intent.filterEquals`, además del tipo de operación, código de petición y las demás condiciones de identidad.

En este ejemplo, las dos llamadas pueden recibir el mismo token. Si la segunda utiliza `FLAG_UPDATE_CURRENT`, los datos extra del token existente son actualizados, y la notificación más antigua puede abrir el segundo recordatorio. Cambiar `FLAG_UPDATE_CURRENT` por ninguna marca de actualización tampoco resuelve el diseño: entonces puede conservarse el contenido de una operación anterior, y el usuario seguirá teniendo dos notificaciones que no identifican destinos independientes.

El problema no se corrige haciendo mutable el objeto. La mutabilidad permite otros comportamientos durante el envío; no convierte los extras en una clave de identidad.

## Dar a cada acción una identidad propia

Una estrategia consiste en codificar una identidad estable en `Intent.data` mediante una URI interna. No es necesario que exista un servidor web ni que la aplicación registre ese esquema como enlace público. La actividad destino sigue siendo explícita.

```kotlin
fun reminderIntent(
    context: Context,
    reminderId: String
): Intent {
    val identity = Uri.Builder()
        .scheme("demo-reminders")
        .authority("details")
        .appendPath(reminderId)
        .build()

    return Intent(context, ReminderActivity::class.java).apply {
        action = "com.example.reminders.OPEN_DETAIL"
        data = identity
        putExtra("reminder_id", reminderId)
    }
}

fun openReminder(
    context: Context,
    reminderId: String
): PendingIntent =
    PendingIntent.getActivity(
        context,
        0,
        reminderIntent(context, reminderId),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
```

La URI distingue dos operaciones incluso usando el código de petición cero, mientras que la actividad destino limita la entrega al componente previsto. El constructor de URI se encarga de añadir el identificador como segmento, evitando concatenaciones que interpreten caracteres especiales con otro significado.

El ejemplo incluye el identificador también en extras para una transición desde una implementación anterior. No conviene aceptar dos fuentes independientes si pueden discrepar. La actividad puede utilizar el segmento de la URI como fuente canónica y verificar coherencia con el extra, o abandonar el extra después de la migración. Digamos que una notificación de recordatorio no debe guardar una copia completa del título, importe y detalles del elemento: abrirlo por identificador permite recuperar la información vigente de la base local y gestionar su eliminación.

Los identificadores colocados en URI no deberían ser datos altamente sensibles. El valor puede aparecer en registros de diagnóstico, informes de errores o mecanismos de navegación. Utiliza claves internas sin información personal incorporada y revisa que el registro de intents no arrastre sus datos innecesariamente.

Otra estrategia consiste en asignar un `requestCode` distinto por recordatorio. Si los identificadores ya son enteros únicos y estables dentro del intervalo permitido, puede resultar muy simple. Lo que debe evitarse es convertir una cadena a un hash y suponer que no existen colisiones. Un entero calculado a partir de un hash reduce el universo de claves y no proporciona una garantía de unicidad. Una tabla de correspondencia persistente puede resolverlo, pero añade una responsabilidad de mantenimiento.

Las dos estrategias se pueden combinar cuando hay varias acciones sobre el mismo objeto. La acción de abrir el detalle y la acción de marcar como hecho no deberían compartir un token por comodidad. Pueden usar operaciones distintas, destinos explícitos separados y acciones bien identificadas.

## Cuándo se debe actualizar o cancelar un token

Las marcas controlan la recuperación de tokens existentes y otras propiedades de la operación. No son sustitutos para una identidad bien definida.

| Marca | Uso apropiado en este ejemplo |
|---|---|
| `FLAG_UPDATE_CURRENT` | Mantener el mismo token de un recordatorio y actualizar sus extras |
| `FLAG_CANCEL_CURRENT` | Invalidar el token previo y obtener otro para la misma identidad |
| `FLAG_NO_CREATE` | Buscar un token existente sin crear uno por error |
| `FLAG_ONE_SHOT` | Invalidar la capacidad después de que sea utilizada una vez |
| `FLAG_IMMUTABLE` | Impedir que el invocador altere el significado de la operación al enviarla |
| `FLAG_MUTABLE` | Permitir modificaciones cuando una función del sistema las requiere |

Un aspecto importante de `FLAG_CANCEL_CURRENT` es que deja inválida la capacidad anterior. Si otra entidad sigue conservando un token antiguo, ya no podrá utilizarlo de la forma esperada. En notificaciones activas, eso obliga a sustituir también la referencia en la notificación cuando se desea que continúe funcionando. No es una marca universalmente más segura que actualizar: depende de la vigencia que se quiera conceder a los tokens anteriores.

Para cancelar una alarma, la aplicación debe reconstruir exactamente la identidad utilizada al programarla. Si usa una URI, tiene que regenerarla con el mismo esquema, autoridad, ruta y acción; también con el mismo tipo de operación y código de petición. Si una versión antigua utilizaba otra identidad, la migración necesita conocer ambas hasta retirar los tokens antiguos.

```kotlin
fun findExistingReminder(
    context: Context,
    reminderId: String
): PendingIntent? =
    PendingIntent.getActivity(
        context, 0,
        reminderIntent(context, reminderId),
        PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    )
```

El ejemplo es para una actividad; una alarma configurada con `getBroadcast` se recupera con `getBroadcast`. La documentación también advierte que propiedades de instancia como `FLAG_ONE_SHOT` y `FLAG_IMMUTABLE` se toman en cuenta al identificarla, por lo que se deben mantener al recuperarla. No basta con copiar solo la URI.

Si se elimina un recordatorio, cancelar su notificación visible evita una interacción obsoleta. Si hay una alarma programada, se debe cancelar mediante su gestor correspondiente y el token exacto. Si dos elementos compartían accidentalmente la misma identidad, una cancelación puede producir un resultado inesperado. La reparación empieza por corregir esa equivalencia; no por añadir múltiples llamadas a los gestores hasta que algo desaparezca.

## Mutabilidad y versiones de Android

Android 12, API 31, exige especificar la mutabilidad para las aplicaciones que apuntan a esa versión o superior. La opción predeterminada razonable para abrir una pantalla de detalle es `FLAG_IMMUTABLE`. Usar una actividad explícita y datos definidos por la aplicación creadora reduce la superficie de cambios no deseados.

Hay funcionalidades en las que el sistema necesita completar datos en el momento del envío, como determinados mecanismos de respuesta directa de notificaciones con `RemoteInput`. Esas operaciones pueden necesitar una marca mutable y deben revisarse con el contrato de su propia API. La solución no consiste en pasar mutabilidad a todos los tokens del proyecto para satisfacer un error de compilación, desarrollo o ejecución.

A partir de Android 14, API 34, las aplicaciones que apuntan a esa versión o superior encuentran restricciones adicionales al crear un `PendingIntent` mutable con un intent implícito. En vez de utilizar excepciones que acepten ese caso inseguro, diseña un destino explícito siempre que la función lo permita. La identidad de una operación concedida a otro proceso es una decisión de seguridad.

Ni el token inmutable ni un componente explícito reemplazan la autorización de la acción de negocio dentro de la actividad o del receptor. El destino debe obtener el recordatorio por un identificador válido, confirmar que sigue existiendo y aplicar sus propias reglas. Una acción de borrado, por ejemplo, debe tolerar que se envíe tarde o que el recordatorio ya no exista; la misma acción repetida no debería modificar otro objeto accidentalmente.

La idea es semejante a la separación entre navegación y resultado persistido tratada en [restauración tras muerte del proceso con SavedStateHandle](/posts/android-savedstatehandle-restaurar-muerte-proceso/): el hecho de tener una ruta o un identificador no implica que los datos todavía existan o que la acción esté autorizada.

## Probar la identidad antes de confiar en las notificaciones

Una prueba instrumentada puede comparar dos intentos distintos sin depender de la apariencia de la barra de notificaciones. Este fragmento ilustra las comprobaciones que corresponde ejecutar con el contexto de una aplicación de prueba.

```kotlin
@Test
fun distinctRemindersDoNotShareAToken() {
    val context = InstrumentationRegistry
        .getInstrumentation().targetContext

    val first = openReminder(context, "electricidad")
    val second = openReminder(context, "cita")
    val firstAgain = openReminder(context, "electricidad")

    assertNotEquals(first, second)
    assertEquals(first, firstAgain)

    first.cancel()
    second.cancel()
}
```

La expectativa es que la operación por identificador sea distinta si cambia la URI, y equivalente si se conserva la misma identidad. Las cancelaciones del ejemplo limpian los tokens de prueba. Es importante utilizar claves sintéticas distintas de las de una aplicación con datos reales.

Después de esa prueba, hace falta verificar el recorrido completo con una aplicación de prueba. Publica ambas notificaciones, toca cada una, actualiza solo la primera, repite la comprobación y elimina la segunda. Prueba el estado de la aplicación sin actividad visible y después de que el sistema haya destruido su proceso. El dispositivo o emulador debe estar configurado para permitir las notificaciones relevantes; si el permiso las bloquea, esa observación no demuestra que el token funcione o falle.

Una prueba local de una función que construye la URI puede descubrir colisiones de concatenación o errores de codificación, pero no sustituye la comprobación de identidad realizada por Android. La diferencia entre ambos niveles de verificación está explicada en [pruebas locales e instrumentadas en Android](/posts/android-pruebas-locales-vs-instrumentadas-preferencias/).

## Un criterio para revisar una migración

Cuando se migra una aplicación de recordatorios o alarmas, lista cada sitio donde crea tokens pendientes y comprueba qué operación necesita distinguir. Decide una función central de identidad, conserva la propiedad de mutabilidad apropiada y define la retirada de las identidades antiguas. No cambies la marca de actualización y la estrategia de identidad a ciegas en todos los casos; algunas notificaciones previas pueden estar apuntando deliberadamente a una pantalla compartida.

La prueba decisiva es comprobar que un mismo objeto lógico queda asociado a la misma capacidad cuando se pretende actualizarlo, y que objetos diferentes no coinciden cuando deben coexistir. Si ambas condiciones se cumplen, los datos extra pueden cambiar sin dirigir al usuario a otro recordatorio. Esa es la propiedad que importa, mucho más que tener un código de petición aparentemente distinto o añadir una marca de seguridad al azar.
