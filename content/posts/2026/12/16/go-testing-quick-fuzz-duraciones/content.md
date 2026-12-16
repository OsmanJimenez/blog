Un servicio guarda en texto el intervalo de una tarea. Una importación recibe `90s`; al abrir la configuración otra vez aparece `1m30s`. La cadena cambió, pero el comportamiento no. Si la prueba exige que el texto inicial sobreviva intacto, rechaza una conversión válida. Si compara solo segundos enteros, puede pasar aunque un intervalo de 1,001 microsegundos pierda su último nanosegundo. Antes de escoger entre `testing/quick` y el fuzzing de Go, conviene decidir qué dato tiene que sobrevivir realmente.

Para una configuración que promete precisión de nanosegundos, la propiedad útil es **`ParseDuration(d.String()) == d` para cada duración válida**, no una igualdad de cadenas. Una tabla fija las unidades y bordes que conocemos; `quick.Check` ensaya la misma propiedad con valores del dominio generados durante `go test`; `testing.F` permite buscar más variaciones con cobertura cuando se activa explícitamente. La tabla y la propiedad no compiten: una define ejemplos que el producto promete y la otra busca contradicciones a una regla más general.

## Define primero dos contratos diferentes

Una duración no es una fecha ni un plazo de calendario. En [la documentación de time.Duration](https://pkg.go.dev/time#Duration) el valor representa nanosegundos en un entero de 64 bits con signo. La API [time.ParseDuration](https://pkg.go.dev/time#ParseDuration) interpreta una secuencia de números con unidades como horas, minutos o microsegundos. Go acepta, por ejemplo, dos escrituras equivalentes para noventa segundos. Una interfaz puede exigir otras reglas: un intervalo de producción podría tener mínimo de un segundo y máximo de seis horas, y rechazar negativos. Eso corresponde a la validación del producto, no a la operación que convierte unidades.

Aquí hay dos invariantes con consecuencias distintas:

- La ida y vuelta **desde un valor** debe conservar los nanosegundos. El formateador puede elegir cualquier representación que el lector entienda.
- Una ida y vuelta **desde un texto** puede producir una representación distinta. Si el servicio debe retener la entrada original por razones de auditoría o de interfaz, almacena el texto original además del valor. No le exijas a `Duration.String()` que recupere decisiones que ya descartaste.

No basta comparar `Seconds()`: es una vista de punto flotante y no es un sustituto del entero original. Tampoco conviene normalizar la entrada a segundos antes del test, porque así la propia prueba eliminaría la información que intenta verificar. El contrato de ejemplo usa la representación más precisa que el tipo ofrece, de extremo a extremo.

## Un módulo de ejemplo sin dependencias externas

En una carpeta vacía, ejecuta `go mod init ejemplo.local/intervalo`. Guarda esto como `intervalo_test.go`. El caso está aislado: no dispara trabajos, no revisa una aplicación ajena y no mide tiempos de espera reales.

```go title="intervalo_test.go"
package intervalo

import (
	"math"
	"math/rand"
	"testing"
	"testing/quick"
	"time"
)

func comprobar(t *testing.T, n int64) {
	t.Helper()
	d := time.Duration(n)
	s := d.String()
	got, err := time.ParseDuration(s)
	if err != nil || got != d {
		t.Fatalf("ns=%d, texto=%q, vuelta=%d, error=%v", n, s, got, err)
	}
}

func TestIntervalo(t *testing.T) {
	for _, n := range []int64{0, 1, -1, 1001, -1001, math.MinInt64, math.MaxInt64} {
		comprobar(t, n)
	}
	casos := []struct {
		texto string
		esperado time.Duration
	}{
		{"90s", 90 * time.Second},
		{"1m30s", 90 * time.Second},
		{"1us", time.Microsecond},
		{"1µs", time.Microsecond},
		{"-1.5ms", -1500 * time.Microsecond},
	}
	for _, c := range casos {
		got, err := time.ParseDuration(c.texto)
		if err != nil || got != c.esperado {
			t.Errorf("%q: resultado=%v, error=%v, esperado=%v", c.texto, got, err, c.esperado)
		}
	}
}

func TestIntervaloQuick(t *testing.T) {
	config := &quick.Config{MaxCount: 500, Rand: rand.New(rand.NewSource(42))}
	if err := quick.Check(func(n int64) bool {
		d := time.Duration(n)
		got, err := time.ParseDuration(d.String())
		return err == nil && got == d
	}, config); err != nil {
		t.Fatal(err)
	}
}

func FuzzIntervalo(f *testing.F) {
	for _, n := range []int64{0, 1, -1001, int64(time.Second), math.MinInt64, math.MaxInt64} {
		f.Add(n)
	}
	f.Fuzz(comprobar)
}
```

El primer bloque incluye cero, duraciones negativas, un nanosegundo, dos cantidades no divisibles en microsegundos enteros y los dos extremos representables. En ese código, `1001` significa 1001 nanosegundos, no 1001 microsegundos. Las constantes mínimas y máximas valen por sí mismas: no conviene depender de que un muestreo general termine escogiendo casualmente uno de los extremos. En la segunda tabla se verifica una referencia externa al redondeo textual: `90s` y `1m30s` se comparan con noventa segundos calculados mediante una constante, no con el resultado del mismo parser sobre otra cadena.

Para probar que la aserción tiene fuerza, sustituye temporalmente `d.String()` dentro de `comprobar` por `d.Truncate(time.Microsecond).String()`. Como control didáctico deben fallar los casos submicrosegundo, incluso en modo normal, porque la truncación ya perdió precisión antes de parsear. Restablece la línea antes de seguir. Si la prueba de regresión permanece verde tras una pérdida deliberada de precisión, revisa la aserción antes de añadir más entradas.

## Qué aporta testing/quick en un PR

[testing/quick](https://pkg.go.dev/testing/quick) toma una función que devuelve un booleano. El paquete genera argumentos que pueda construir y señala una entrada si la propiedad devuelve falso. En el ejemplo el dominio es fácil de expresar: cualquier `int64` puede convertirse a `time.Duration`. Un presupuesto de quinientos casos significa que el test pide hasta quinientos intentos, no que pruebe quinientas ramas ni que haya cubierto todos los valores. La semilla fija estabiliza el muestreo del ejercicio; no sustituye guardar como caso explícito una entrada que ya falló. La selección concreta tampoco es un contrato que debas conservar entre versiones de Go.

Si solo admite intervalos positivos y acotados, un generador de enteros arbitrarios dejaría muchos descartes o ninguna oportunidad de probar el borde que importa. Para ese producto, genera directamente valores dentro del rango, agrega por separado `min-1`, `min`, `max` y `max+1` cuando se puedan representar y prueba el resultado esperado de la validación. Evita una función que devuelve `true` en casi todos los descartes: el resultado parece bueno pero es difícil saber cuántos casos útiles atravesaron el código. El paquete `testing/quick` está congelado y no incorpora nuevas funciones; no es necesario desmontar un test estable, pero no asumiría que ofrece la misma exploración que el fuzzing integrado.

Ejecutamos el archivo con Go 1.26.12 en Linux: pasaron las tablas, la comprobación con 500 intentos y las seis semillas. La exploración de tres segundos con un trabajador también pasó sin contraejemplos; no demuestra que la propiedad valga para todos los `int64`. El control con truncamiento falló deliberadamente: `ns=1` se convirtió en `0s` y volvió como cero. No es un benchmark ni una prueba de producción.


## Cuándo vale la pena ejecutar el fuzzer

Con `go test -v` se ejecutan los ejemplos, la comprobación por muestreo y las semillas del objetivo `FuzzIntervalo`. Eso último es distinto de iniciar una exploración activa. Para probarla en este módulo, ejecuta `go test -run='^$' -fuzz='^FuzzIntervalo$' -fuzztime=3s -parallel=1`. La expresión de `-run` deja fuera los demás tests normales durante esta segunda ejecución, mientras `-fuzz` selecciona el objetivo exacto. El objetivo sigue procesando su corpus inicial. Tres segundos son un presupuesto de demostración y un solo trabajador reduce el uso de recursos; ninguno de los dos parámetros garantiza hallar un contraejemplo. El proceso completo puede tomar más que el presupuesto de exploración si antes necesita compilar o preparar el corpus.

El [manual de fuzzing de Go](https://go.dev/doc/security/fuzz/) y la [documentación de testing](https://pkg.go.dev/testing) distinguen estos modos. En plataformas compatibles, el motor usa retroalimentación de cobertura para retener entradas que descubren recorridos nuevos y generar variaciones. Eso no lo convierte en un generador que entienda cuándo una duración es significativa para tu equipo. Si todas las llamadas recorren el mismo camino, más iteraciones aportan poco frente a una buena tabla. En cambio, al probar un serializador propio con caminos distintos para cero, signos y escalas, semillas que alcanzan esos caminos tienen un propósito concreto.

Cuando aparece un contraejemplo en fuzzing activo, Go normalmente guarda el caso para que pueda reproducirse en una pasada posterior; el [tutorial oficial](https://go.dev/doc/tutorial/fuzz) muestra el patrón de repetir un caso guardado en el corpus sin volver a iniciar la exploración. Conviene revisar qué condición violó el ejemplo. Si señala un error del contrato de prueba, corrige ese contrato y registra por qué. Si señala pérdida de precisión, conserva la entrada en un formato mantenible y verifica que falle antes del arreglo y pase después. Conserva la entrada que causa el fallo, no un promedio de ejecuciones que no permita repetirlo. Una semilla solo sirve como regresión cuando el test ejecuta una aserción que distingue el comportamiento bueno del malo.

En un repositorio real no usaría únicamente el texto que produce el mismo formateador como especificación. Dos implementaciones pueden coincidir entre sí y equivocarse de unidad: si tu escritor multiplica siempre por mil y tu lector lo deshace, el circuito pasa, pero otro consumidor interpreta el dato mal. La tabla con expectativas calculadas desde constantes independientes detecta ese tipo de error donde es relevante. Lo mismo sucede con la política del producto: si no permites cero para una tarea periódica, una prueba de ida y vuelta sobre cero puede seguir siendo apropiada para la capa de conversión, mientras otro test exige que la capa de configuración lo rechace.

## Cuatro decisiones de implementación que cambian qué se prueba

Primero, distingue la persistencia de la edición. Si en el archivo guardas `1500ms` pero el inspector muestra «1,5 segundos», escribe pruebas separadas para leer el archivo y para presentar el valor. No pases por la traducción regional al reconstruir una configuración que otro proceso debe poder leer. Vale la pena comprobar por separado que el valor llegó a su destino: un test del parser no garantiza que la tarea haya recibido ese intervalo en lugar del valor por defecto.

Segundo, conserva un oráculo que no dependa del mismo código. Una configuración obliga a interpretar `1m30s` como noventa segundos. Una tabla que llama dos veces a la misma función no detecta que la implementación haya reinterpretado minutos como segundos en ambos ejemplos. La expectativa con una cantidad de segundos conocida corta esa dependencia. Para compatibilidad entre servicios, añade un archivo sintético de la versión anterior y valida el valor resultante en la nueva; no regeneres el archivo con la implementación que estás intentando verificar.

Tercero, no uses la exploración como sustituto de aislamiento. El objetivo del ejemplo es independiente del reloj y no usa archivos ni red. Hacer que cada iteración espere un temporizador convertiría el experimento en una prueba de planificación del sistema, difícil de repetir y lenta. Si la integración merece verificación, controla el reloj de esa prueba y comprueba por separado cuándo se programa una próxima ejecución. Si el requisito verdadero habla de «mañana a las nueve», no traduzcas esa regla a veinticuatro horas por comodidad: fecha local y duración son contratos distintos.

Cuarto, separa la cantidad encontrada de la cobertura que te interesa. Contar ejecuciones no indica cuántos formatos con significado diferente se evaluaron. Una corrida breve que pasa por cero, signo y subsegundos puede dar mejor información que una corrida más larga sobre valores casi idénticos. En la revisión del PR registra el objetivo, la versión de Go, el comando y las clases de casos cubiertas por la tabla. Si no hay contraejemplos, dilo así; no lo conviertas en un porcentaje de formatos correctos.

## Qué elegir para tu repositorio

Si estás corrigiendo un caso conocido, empieza por un test de tabla con la entrada concreta y el resultado observado. Si tienes un contrato tipado con muchas combinaciones y quieres retroalimentación rápida en cada PR, usa una propiedad con un número de intentos acotado, ya sea `testing/quick` o un generador propio que modele los límites relevantes. Si tienes varias rutas que vale la pena explorar y una aserción sólida, registra un objetivo `Fuzz...` y añade exploración activa con un presupuesto revisable fuera del camino más corto de cada PR. En los tres casos ayuda que la prueba normal ejecute las regresiones guardadas: no dependes de que el generador redescubra un fallo para saber si volvió.

La prueba más útil no es la que odia que cambie el texto ni la que enumera más combinaciones. Es la que dice claramente cuándo deben conservarse los nanosegundos y distingue esa obligación de las decisiones sobre presentación, granularidad y política de configuración.
