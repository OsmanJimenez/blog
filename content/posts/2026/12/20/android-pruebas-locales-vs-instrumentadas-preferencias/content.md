Si un test de Android falla con `Method ... not mocked` al pedir un `Context`, primero decide qué quieres demostrar. Si compruebas una decisión de tu aplicación, como mostrar una ayuda cuando todavía no existe una preferencia, la prueba puede vivir en `src/test` con un doble explícito. Si necesitas saber qué devuelve el almacenamiento de Android en esa situación, la prueba tiene que usar la implementación de Android o un entorno simulado cuyo alcance aceptes. Activar valores por defecto hasta que el test pase no resuelve esa diferencia.

El caso de esta guía es una aplicación que ofrece una pista en pantalla. Debe mostrarla si la persona aún no ha decidido o si la activó. Debe ocultarla si la rechazó. Por tanto, **una clave ausente no significa `false`**. Ejecutamos las tres ramas de esa política y un control negativo en OpenJDK 21.0.13.1 mediante JShell con datos sintéticos. El módulo Gradle, el adaptador Android y su ejecución instrumentada se muestran para reproducir el siguiente paso; no se ejecutaron en un dispositivo o emulador para este artículo.

## El error te dice que estás en la capa equivocada

Los módulos Android suelen usar `app/src/test/` para pruebas locales y `app/src/androidTest/` para pruebas instrumentadas. En el primer caso, el proceso corre en la JVM del equipo de desarrollo o de CI. Android Gradle Plugin hace que puedas referenciar APIs del framework al compilar, pero la biblioteca simulable de esa configuración no ofrece por sí sola las implementaciones reales. Por defecto, llamar un método de esa biblioteca sin un doble adecuado puede producir el error `Method ... not mocked`. La [guía de Android sobre pruebas locales](https://developer.android.com/training/testing/local-tests?hl=es_419) documenta tanto el error como la opción que devuelve valores por defecto.

Es tentador interpretar el fallo como «falta instalar Android». A menudo el SDK ya está instalado y la causa es más concreta: el caso corre en el proceso equivocado para la pregunta que le planteas. El test probablemente compila. La excepción aparece al intentar usar el comportamiento de la plataforma desde un entorno que solo ofrece las firmas. Trasladar todo el archivo a `androidTest` puede desbloquearlo, pero también obliga a arrancar un dispositivo para probar decisiones que no dependen de él.

La situación inversa es más sutil. Un mock de `SharedPreferences` puede responder lo necesario para mantener el test en verde, sin detectar que producción consulta otro archivo o colapsa la ausencia en `false`. Incluso si el test verifica que se llamó `getBoolean`, esa interacción no demuestra qué verá la persona al abrir la app. Reparte el trabajo: una prueba local pregunta qué decide la política ante cada entrada y una pequeña prueba de integración pregunta si Android produce esas entradas para el adaptador.

## Dale nombre a los tres estados antes de elegir la herramienta

Piensa en una actualización que agrega la pista a una instalación existente. Ese archivo de preferencias puede contener docenas de claves, pero todavía no tener la de la pista. Que el archivo exista no indica que la persona haya elegido. Tampoco debe bastar con leer un booleano cuyo valor de respaldo sea `false`: una negativa deliberada y la ausencia de decisión requieren comportamientos distintos.

| Estado guardado | Entrada a la política | Decisión |
| --- | --- | --- |
| La clave no existe | `null` | Mostrar la pista |
| La clave existe con `true` | `true` | Mostrar la pista |
| La clave existe con `false` | `false` | Ocultar la pista |

El contrato es pequeño a propósito. El ejemplo usa `Boolean` nullable de Java para representar los tres casos, no para introducir nulls en cualquier sitio. Si la preferencia puede migrarse, corromperse o contener nuevas decisiones, una enumeración con `UNSET`, `ENABLED` y `DISABLED` hace más visibles los estados sin alterar la separación. No conviene mezclar la ausencia de clave con un fallo real de lectura: un valor de tipo incorrecto, por ejemplo, merece una decisión de migración independiente.

Hay un atajo válido si la única pregunta en todo el producto es «¿mostrar la pista ahora?»: el adaptador podría leer `getBoolean(key, true)` y devolver esa respuesta. Ese atajo pierde a propósito la distinción entre una instalación sin decisión y una aceptación explícita. Si el equipo necesita saber cuál de las dos ocurrió para decidir cuándo pedir una confirmación, conservar los tres estados es parte del contrato, no una abstracción ornamental.

## Reproduce la política sin Android

Guarda este archivo como `HintPolicy.java`. Contiene la decisión y dos piezas que se pueden separar en producción: el contrato y el pequeño verificador. El código no importa clases de Android.

```java title="HintPolicy.java"
package demo.hints;

record HintPolicy(HintPreference preference) {
    boolean showHint() {
        Boolean chosen = preference.savedChoice();
        return chosen == null || chosen;
    }
}

interface HintPreference {
    Boolean savedChoice();
}

class HintPolicyCheck {
    static void check(String label, boolean expected, boolean actual) {
        if (actual != expected) {
            throw new AssertionError(label + ": esperado " + expected + ", obtenido " + actual);
        }
        System.out.println(label + ": " + actual);
    }

    public static void main(String[] args) {
        check("sin preferencia", true, new HintPolicy(() -> null).showHint());
        check("aceptó", true, new HintPolicy(() -> true).showHint());
        check("rechazó", false, new HintPolicy(() -> false).showHint());

        try {
            check("ausencia convertida en false", true, new HintPolicy(() -> false).showHint());
            throw new IllegalStateException("El control negativo no detectó la diferencia");
        } catch (AssertionError error) {
            System.out.println("Control negativo: " + error.getMessage());
        }
    }
}
```

Desde una instalación completa de JDK 21 puedes compilar con `javac -d out HintPolicy.java` y ejecutar `java -cp out demo.hints.HintPolicyCheck`. En el entorno aislado de la prueba se evaluaron los tipos y el mismo método principal en JShell, sin la línea de paquete. La salida observada fue:

```text
sin preferencia: true
aceptó: true
rechazó: false
Control negativo: ausencia convertida en false: esperado true, obtenido false
```

El control negativo se ejecutó deliberadamente y se capturó su fallo para imprimirlo. Comprueba que esperar `true` ante una ausencia modelada indebidamente como `false` produce un error. No recrea la excepción del framework ni comprueba el adaptador. Si una prueba de esta política da el mismo resultado para `null` y `false`, perdió la capacidad de detectar el fallo que motivó la separación.

En un módulo Android real, conserva la política y la interfaz en el código de producción y reemplaza el verificador manual por métodos JUnit en `app/src/test/java/demo/hints/`. Puedes inyectar `() -> null`, `() -> true` y `() -> false` sin fragmentar el caso con un framework de mocking. Usa `./gradlew :app:testDebugUnitTest` para la variante `debug` de un módulo llamado `app`. Si tienes sabores, el nombre de la tarea incorpora la variante; no es la misma tarea para todas las configuraciones.

## La prueba instrumentada comprueba el adaptador, no toda la aplicación

Para una app existente que usa `SharedPreferences`, un adaptador debe preservar la distinción de la tabla. Sitúalo junto al contrato en `app/src/main/java/demo/hints/` y deja que el punto donde se arma la aplicación le entregue el archivo de preferencias correcto. Para este ejemplo el mapa no recibe escrituras simultáneas mientras se consulta: `contains` y `getBoolean` son dos lecturas, no una transacción. Si la misma clave se borra desde otro flujo durante una lectura, tienes otra pregunta de diseño que este test no cubre.

```java title="AndroidHintPreference.java"
package demo.hints;

import android.content.SharedPreferences;

final class AndroidHintPreference implements HintPreference {
    static final String KEY = "show_editor_hint";

    private final SharedPreferences prefs;

    AndroidHintPreference(SharedPreferences prefs) {
        this.prefs = prefs;
    }

    @Override
    public Boolean savedChoice() {
        if (!prefs.contains(KEY)) {
            return null;
        }
        return prefs.getBoolean(KEY, false);
    }
}
```

La [referencia de SharedPreferences](https://developer.android.com/reference/android/content/SharedPreferences) documenta que `getBoolean` devuelve el respaldo si falta la clave y puede lanzar `ClassCastException` si existe con un tipo incompatible. El adaptador no captura ese error para fingir que la instalación es nueva. Si una versión antigua guardaba un texto en esa clave, agrega un caso de migración explícito con un archivo de prueba que reproduzca ese estado. El plan de migración debe decidir si transforma el dato, lo descarta o conserva una clave antigua separada; la plataforma no puede tomar esa decisión por tu app.

La instrumentación propuesta usa el contexto de la aplicación bajo prueba, pero abre un archivo con nombre único. Así la prueba no lee ni borra preferencias de uso normal. Ejecuta una secuencia corta sobre el servicio real: ausente, negativa explícita y aceptación explícita. El servicio devuelve resultados del proceso en ejecución. Que esta secuencia pase no demuestra que el dato sobreviva a un cierre brusco, porque compartir una instancia o abrir el mismo nombre en ese proceso no equivale a reiniciarlo.

```java title="AndroidHintPreferenceTest.java"
package demo.hints;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.SdkSuppress;
import java.util.UUID;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
@SdkSuppress(minSdkVersion = 24)
public class AndroidHintPreferenceTest {
    @Test
    public void conservaAusenciaYEleccionExplicita() {
        Context context = ApplicationProvider.getApplicationContext();
        String name = "hint_test_" + UUID.randomUUID();
        SharedPreferences prefs = context.getSharedPreferences(name, Context.MODE_PRIVATE);
        AndroidHintPreference adapter = new AndroidHintPreference(prefs);

        try {
            assertNull(adapter.savedChoice());
            assertTrue(prefs.edit().putBoolean(AndroidHintPreference.KEY, false).commit());
            assertEquals(Boolean.FALSE, adapter.savedChoice());
            assertTrue(prefs.edit().putBoolean(AndroidHintPreference.KEY, true).commit());
            assertEquals(Boolean.TRUE, adapter.savedChoice());
        } finally {
            context.deleteSharedPreferences(name);
        }
    }
}
```

Guárdalo en `app/src/androidTest/java/demo/hints/`. Configura `androidx.test.runner.AndroidJUnitRunner` como `testInstrumentationRunner` si tu proyecto aún no lo tiene y agrega las dependencias AndroidX Test compatibles con tu módulo para el contexto, el corredor y la integración con JUnit. La [guía de compilación de pruebas instrumentadas](https://developer.android.com/training/testing/instrumented-tests?hl=es_419) muestra la configuración en Gradle. Con un solo dispositivo de prueba conectado, ejecuta `./gradlew :app:connectedDebugAndroidTest` y comprueba que el informe incluye el caso como ejecutado, no omitido. El umbral API 24 del ejemplo se debe al método de limpieza; la prueba requiere elegir una imagen compatible. El caso usa `commit()` y verifica el valor que retorna para que una escritura fallida no quede disimulada. No es una recomendación de hacer E/S síncrona en el hilo de interfaz de la app.

Una manera útil de calibrar la instrumentación es introducir un defecto temporal en una copia desechable: devuelve siempre `prefs.getBoolean(KEY, false)`, sin consultar `contains`. El caso que espera `null` debe fallar y mostrar el problema de traducción del contrato. Conserva intacto el test local: seguirá pasando porque el doble entrega las tres entradas que especificaste. Tras volver al adaptador correcto, repite la instrumentación. Este paso es un procedimiento propuesto y no un resultado de un emulador de esta guía.

## Cuándo sí merece la pena ampliar la prueba

Si el caso que realmente falla es que la pista reaparece después de cerrar y abrir la app, necesitas observar una frontera distinta. Define qué entiendes por reinicio: recrear una Activity, terminar el proceso, limpiar datos y reinstalar son eventos diferentes. No todos deberían conservar la preferencia y no todos afectan las mismas capas. Una recreación puede demostrar que la pantalla vuelve a consultar el estado, pero no que la decisión quedó en disco. Limpiar datos llevaría correctamente al estado de ausencia. Para validar persistencia entre procesos, usa dos ejecuciones controladas sobre el mismo estado, sin un paso intermedio que borre el archivo, y diseña una limpieza separada tras leerlo.

Si el fallo está en que la pista tapa el botón o no aparece en una pantalla real, la instrumentación de almacenamiento tampoco lo prueba. Una prueba de interfaz debe observar el texto accesible o el componente visible después de preparar el estado de entrada, y debe fallar cuando la app oculta o muestra el elemento incorrecto. No la conviertas en la única prueba de los tres estados. Resulta más difícil diagnosticar un fallo de disposición si además no sabes si el dato original era `null`, `true` o `false`.

## Cómo organizar la señal en integración continua

Pon las pruebas locales en la validación de cada cambio. No requieren arrancar un emulador y, sobre todo, dan un error que puedes atribuir a la política. Para empezar con instrumentación, agrega un trabajo con una sola imagen Android elegida y registra la API, la variante, el número de casos ejecutados y el nombre del artefacto probado. Si la suite existe pero el runner no encuentra los tests, el resultado no demuestra que la app pasó: revisa el reporte y comprueba que aparece el nombre de la prueba. No confundas un fallo al provisionar el dispositivo con un fallo reproducido por las aserciones. Conserva esa distinción en los estados del trabajo y en las incidencias.

Revisa qué parte necesita realmente el sistema. En el caso de la pista, una matriz de muchas versiones para el adaptador es difícil de justificar sin un requisito de compatibilidad concreto. Para [Android App Links](https://blog.osmanjimenez.dev/posts/android-app-links-abren-navegador/), en cambio, el recorrido atraviesa la verificación de un dominio y la resolución de enlaces del sistema. Ahí un test local de parsing aporta, pero no hace de sustituto de la entrega del enlace al sistema. Evalúa la matriz por riesgo: añade una API, fabricante o modo de red cuando ese eje representa un comportamiento que te importa, no solo porque la CI permite configurar más dispositivos.

Robolectric es otra opción cuando un equipo quiere ejecutar componentes de Android en el host. La prueba puede usar comportamientos modelados por el entorno simulado sin arrancar un dispositivo. Eso puede ser suficiente para verificar el enlace entre la pantalla y la política; no equivale a observar el almacenamiento, los servicios y el proveedor reales de un dispositivo. Un test de contrato pequeño en Android sigue siendo la mejor referencia cuando hay un comportamiento concreto de plataforma que se quiere demostrar. En código nuevo, considera DataStore en vez de adoptar `SharedPreferences` por este ejemplo. Cambiar la API de almacenamiento cambia los detalles del adaptador y del test de integración, no la pregunta de si la política distingue bien las entradas.

Evita `unitTests.returnDefaultValues = true` como arreglo general del error. Está diseñado para otra cosa: sustituye la excepción por resultados de respaldo para métodos sin implementar. En una suite existente puede ser parte de una transición, pero una lectura convertida en `false` o `null` puede producir un éxito por la razón equivocada. Si ya está habilitada, empieza por un test que sabrías hacer fallar: en este ejemplo, cambia el contrato del doble a una negativa explícita y exige que la prueba de ausencia la rechace. Luego comprueba el adaptador por separado. Así el resultado local sigue siendo rápido sin dejar de ser una señal útil.

En este caso la regla final es concreta: la JVM confirma qué hace tu política cuando recibe ausencia, confirmación o rechazo. Android confirma de dónde llegan esos estados. Si la pregunta es si la pista se ve o si la decisión resiste otro proceso, añade la prueba que observa ese resultado, sin reutilizar un verde de la capa anterior como evidencia.

## Fuentes y referencias

- [Android Developers: pruebas de unidades locales](https://developer.android.com/training/testing/local-tests?hl=es_419)
- [Android Developers: pruebas instrumentadas](https://developer.android.com/training/testing/instrumented-tests?hl=es_419)
- [Android Developers: referencia de SharedPreferences](https://developer.android.com/reference/android/content/SharedPreferences)
- [Android Developers: diferencia entre commit y apply](https://developer.android.com/reference/android/content/SharedPreferences.Editor)
- [Android Developers: contexto de la aplicación bajo prueba](https://developer.android.com/reference/androidx/test/core/app/ApplicationProvider)
