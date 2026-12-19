Si un exportador falla al escribir y el destino también falla al cerrarse, no tienes por qué elegir a ciegas cuál de los dos errores conservar. En Go, `errors.Join` permite que el llamador siga detectando ambos con `errors.Is` y `errors.As`. El punto delicado no es llamar a la función: es no sobrescribir el primer error, no cerrar dos veces el mismo recurso y no confundir un árbol de errores con una cadena simple.

El caso de esta guía es un exportador pequeño al que se le entrega un destino. Este se responsabiliza tanto de escribir como de cerrarlo. En un laboratorio con Go 1.26.12 ejecutamos cuatro combinaciones de fallos, incluida la que pierde información con un `defer dst.Close()` sin comprobación. Usamos un destino falso para controlar exactamente dónde se produce cada fallo. El programa no intenta simular un sistema de archivos lleno, medir rendimiento o demostrar persistencia en disco.

## Decide quién es responsable de cerrar

Un archivo, un escritor comprimido o un recurso de red pueden requerir un cierre explícito. No todos tienen el mismo contrato. Si el llamador entrega un destino que va a seguir utilizando, el exportador no debería apropiarse de su cierre. Podría aceptar solo un `io.Writer` y documentar que quien lo abre conserva la responsabilidad. Si entrega un destino dedicado, puedes elegir que `save` lo cierre incluso si falla la escritura. El ejemplo hace esto último.

La decisión importa antes de hablar de errores. Si dos capas creen que deben cerrar, cada una podría registrar o retornar un fallo del mismo recurso. Si ninguna se hace cargo, ni siquiera tendrás una oportunidad consistente de observarlo. Haz visible el contrato en la firma o la documentación y prueba un cierre por invocación. Una interfaz con `Write` y `Close` expresa capacidad, no propiedad: la propiedad sigue siendo una decisión de la API.

Tampoco des por hecho que cerrar equivale a confirmar una operación. Un escritor con búfer puede fallar al vaciarlo; un sistema de archivos tiene garantías y pasos separados para durabilidad; un servicio remoto puede tener una operación propia para finalizar. No atribuyas esas garantías al hecho de que `Close` devolvió `nil`. El objetivo aquí es más acotado: que la respuesta no pierda la señal de un fallo que ya ocurrió.

## Por qué un defer simple pierde información

Con `defer dst.Close()`, la llamada se realiza, pero su valor de retorno no se incorpora al resultado de la función. Si la escritura terminó bien y falla el cierre, el llamador podría recibir `nil`. Añadir un `defer func() { err = dst.Close() }()` tampoco resuelve el problema: una asignación incondicional puede reemplazar un error de escritura por `nil` o por un fallo de cierre.

Un patrón útil es un retorno nombrado y un cierre diferido que solo modifica el resultado cuando observa un fallo. La especificación de Go permite que una función diferida cambie los resultados nombrados después de que la instrucción `return` les asigne su valor y antes de devolver el control. No se necesita devolver dos valores de error ni cambiar todos los llamadores. Si el código de limpieza crece mucho, considera un ayudante explícito, sin perder la ventaja de que el cierre ocurra también en una salida temprana.

No uses una variable local que accidentalmente sea otra cosa que el resultado nombrado. En el ejemplo, `writeErr` y `closeErr` representan los dos eventos; `err` es el resultado que se va a devolver. Ese detalle ayuda a leer el flujo sin tener que inferir a qué `err` se refiere cada bloque.

## Un laboratorio con los cuatro casos

Guarda el siguiente archivo como `join.go` y ejecuta `go run join.go`. El falso destino cuenta cuántas veces se ejecuta `Close`. Si la escritura funciona, devuelve todos los bytes aceptados; si no, devuelve cero con un error. No crea archivos ni requiere dependencias externas.

```go title="join.go"
package main

import (
	"errors"
	"fmt"
)

var errWrite = errors.New("escritura fallida")

type CloseError struct{ Resource string }

func (e *CloseError) Error() string { return "cierre fallido de " + e.Resource }

type WriteCloser interface {
	Write([]byte) (int, error)
	Close() error
}

func save(dst WriteCloser, data []byte) (err error) {
	defer func() {
		if closeErr := dst.Close(); closeErr != nil {
			err = errors.Join(err, fmt.Errorf("cerrar destino: %w", closeErr))
		}
	}()
	if _, writeErr := dst.Write(data); writeErr != nil {
		return fmt.Errorf("guardar datos: %w", writeErr)
	}
	return nil
}

type fake struct {
	write, close error
	calls        int
}

func (f *fake) Write(p []byte) (int, error) {
	if f.write != nil {
		return 0, f.write
	}
	return len(p), nil
}
func (f *fake) Close() error { f.calls++; return f.close }

func main() {
	closeErr := &CloseError{Resource: "archivo"}
	for _, c := range []struct {
		name                 string
		write, close         error
		wantWrite, wantClose bool
	}{
		{"éxito", nil, nil, false, false},
		{"solo escritura", errWrite, nil, true, false},
		{"solo cierre", nil, closeErr, false, true},
		{"ambos", errWrite, closeErr, true, true},
	} {
		f := &fake{write: c.write, close: c.close}
		err := save(f, []byte("dato"))
		var out *CloseError
		w, cl := errors.Is(err, errWrite), errors.As(err, &out)
		if w != c.wantWrite || cl != c.wantClose ||
			(cl && out.Resource != "archivo") || f.calls != 1 ||
			((err != nil) != (c.wantWrite || c.wantClose)) {
			panic(c.name)
		}
		fmt.Printf("%s: error=%t escritura=%t cierre=%t Close=%d\n", c.name, err != nil, w, cl, f.calls)
	}

	joined := errors.Join(errWrite, closeErr)
	multi, ok := joined.(interface{ Unwrap() []error })
	if !ok || len(multi.Unwrap()) != 2 || errors.Unwrap(joined) != nil {
		panic("forma del árbol")
	}
	fmt.Printf("árbol: hijos=%d UnwrapSimpleNil=%t\n", len(multi.Unwrap()), errors.Unwrap(joined) == nil)
	var first *CloseError
	alsoClose := &CloseError{Resource: "índice"}
	if !errors.As(errors.Join(closeErr, alsoClose), &first) || first != closeErr {
		panic("primer resultado")
	}
	fmt.Println("primer cierre:", first.Resource)
}
```

La salida observada fue:

```text
éxito: error=false escritura=false cierre=false Close=1
solo escritura: error=true escritura=true cierre=false Close=1
solo cierre: error=true escritura=false cierre=true Close=1
ambos: error=true escritura=true cierre=true Close=1
árbol: hijos=2 UnwrapSimpleNil=true
primer cierre: archivo
```

En la prueba, el llamador no analiza mensajes. El caso de escritura se identifica con un error centinela y `errors.Is`, aunque se haya envuelto con contexto. El error de cierre tiene un tipo con un campo, y el llamador lo obtiene con `errors.As`. Si fallan los dos, el valor de retorno conserva la inspección de ambos. Si solo falla uno, la aplicación no muestra una segunda causa inventada. En las cuatro variantes se invoca el cierre una vez.

El código no comprueba escrituras parciales con éxito porque el ejemplo usa el contrato de `io.Writer`: un escritor debe devolver un error distinto de `nil` si no acepta todos los bytes. Si debes integrar una implementación que no cumple ese contrato, agrega su caso de prueba explícito; no confundas ese problema con la combinación de errores. También distingue un resultado nombrado de un resultado exitoso: antes del cierre, `return nil` solo afirma que la escritura pasó; la respuesta que finalmente recibe el llamador todavía puede cambiar.

## Leer el árbol sin confundirlo con una cadena

`errors.Join` acepta valores `nil` y los descarta. Si no queda ningún error, devuelve `nil`. Si queda uno, no dependas de que el resultado sea idéntico al argumento: usa `errors.Is` para comprobar la identidad lógica. El texto suele incluir mensajes separados por saltos de línea. Sirve para diagnóstico humano, no es una estructura para tomar decisiones ni para guardar como un protocolo.

La búsqueda de `errors.Is` y `errors.As` recorre el árbol. En particular, `errors.As` devuelve la primera coincidencia compatible. En la última prueba se pasan dos `CloseError`, uno para un archivo y otro para un índice. El resultado es el primero. Si necesitas presentar todos los fallos de cierre, una llamada a `As` no puede darte ambos. Para un conjunto de resultados por recurso, considera devolver un tipo de dominio que exponga la lista de forma explícita, o recorre el árbol únicamente si tu consumidor debe inspeccionar todos sus componentes.

El caso de `errors.Unwrap` es una trampa distinta. La función reconoce la forma de un único hijo, `Unwrap() error`, no la forma múltiple `Unwrap() []error`. Por eso el laboratorio muestra dos hijos y a la vez `errors.Unwrap(joined) == nil`. Migrar un bucle que llama a `Unwrap` repetidamente a un árbol sin cambiar la inspección puede dar la impresión de que la causa desapareció. Para buscar un tipo o un centinela, utiliza `As` o `Is` antes de escribir un recorrido manual. Si debes mostrar múltiples causas, recorre el tipo con ambas variantes y define qué nivel es relevante en la salida. Una aplicación puede querer la etiqueta «cerrar destino» más que el detalle de una ruta local.

## Devuelve dos causas sin duplicar alertas

Un árbol no obliga a generar dos alertas. Una sola exportación falló, aunque tenga dos causas. Si necesitas métricas, registra un resultado de operación y, por separado, clasifica las etapas que fallaron. Asegúrate de que los recuentos por etapa estén documentados: su suma puede superar el número de operaciones fallidas. Para registros estructurados, agrega el identificador de la operación y extrae un indicador de escritura y otro de cierre, en lugar de cortar las líneas de `Error()`.

También es posible que el llamador necesite distinguir con qué fallo actuar primero. Enviar ambos no decide una política de reintento. Un error de escritura puede dejar contenido parcial, y un error de cierre no demuestra que los bytes se perdieran por completo. Repetir sin un destino temporal, una operación idempotente o una verificación de estado puede generar duplicados. El exportador de aquí no intenta resolver la recuperación; ofrece señales para que la capa que conoce el contrato del destino la decida.

Si tu API promete solo el primer error, preservar ese contrato puede ser más importante que exponer toda la estructura. En ese caso, maneja el segundo fallo explícitamente en una capa que pueda registrarlo y no lo sustituyas silenciosamente. Es una alternativa si la compatibilidad del retorno es decisiva, no una invitación a registrar dos veces todos los errores. A veces puedes evolucionar consumidores internos de comparaciones con `==` a `errors.Is` primero y publicar luego la nueva composición.

Un retorno estructurado tiene sentido si los nombres de las etapas, los recursos y el estado parcial forman parte de lo que el llamador necesita mostrar o recuperar. Es más explícito, pero obliga a introducir un contrato que quizá sea excesivo para un comando pequeño. `Join` funciona bien cuando ya existe un canal `error` y quieres conservar su capacidad de inspección. Una sentencia de retorno temprana sigue siendo razonable si no hay ninguna limpieza con posibilidad de fallo.

En una API que devuelve un informe junto al error, distingue qué pasa con ese informe cuando falla el cierre. Devolver el número de bytes que aceptó el escritor como si fueran bytes confirmados puede llevar a reconstruir un archivo incompleto al reintentar. Puedes devolver un contador de diagnóstico con nombre explícito, pero no usarlo como confirmación de éxito. Esta distinción también ayuda en un comando: separa el mensaje para la persona que lo ejecuta del código de salida que consumirá la automatización. Ambos deberían indicar fallo cuando el cierre forma parte del contrato.

## Qué pondría en una prueba real

Primero, conserva las cuatro combinaciones del laboratorio: éxito total, fallo al escribir, fallo al cerrar y fallo en ambos. Prueba las causas mediante el contrato de tipo o identidad, no con el texto completo. Si el cierre debe ocurrir exactamente una vez, verifica el contador en cada caso y no solo en la ruta feliz. Asegúrate de que quitar la línea que combina los errores hace fallar al menos una prueba; así sabes que la suite no está verificando únicamente el primer problema.

Después, agrega controles para condiciones que tu implementación de verdad admita: escritura parcial con error, un escritor envuelto en otra capa o varias etapas de limpieza. Al cerrar un escritor con búfer y luego su recurso subyacente, el orden importa, y puede ser apropiado envolver cada fallo con el nombre de la etapa antes de combinarlos. La garantía de orden debe venir del diseño y de la prueba, no de buscar el primer texto de `Error()`. Si el recurso también se comparte entre goroutines, prueba esa propiedad bajo su contrato específico; este falso destino es deliberadamente secuencial.

La prueba corta te permite elegir sin ocultar datos: si la capa tiene a cargo escribir y cerrar, propaga ambos fallos cuando existan; si solo escribe, deja el cierre al propietario; si el cliente necesita una lista accionable de resultados por etapa, modela esa lista en vez de desmontar cadenas.

## Fuentes

- [Go: paquete errors y árboles de envoltura](https://pkg.go.dev/errors)
- [Go 1.20: envoltura de varios errores](https://go.dev/doc/go1.20)
- [Especificación de Go: sentencias defer](https://go.dev/ref/spec#Defer_statements)
- [Go: contrato de io.Writer](https://pkg.go.dev/io#Writer)
