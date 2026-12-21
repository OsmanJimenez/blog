Si una API devuelve `429` con `Retry-After: 120`, esos **120 son segundos**, no milisegundos ni una marca Unix. Si devuelve una fecha HTTP, la espera se obtiene comparándola con la hora de recepción. En ambos casos, el intervalo que indica el servidor es un mínimo para los reintentos automáticos, no una orden para prolongar una petición más allá de su plazo. Si la espera no cabe, termina el intento interactivo o difiere el trabajo.

Probamos esa decisión con **18 casos sintéticos en CPython 3.12.16**, sin red, sin dormir el proceso y con un reloj fijado. La prueba cubre el cálculo de la espera y del presupuesto para 429 y 503, no el comportamiento de un servidor real, navegador o intermediario. La implementación compacta reconoce enteros y la forma moderna de fecha HTTP; para integrar orígenes heterogéneos conviene una biblioteca que admita también las dos formas históricas exigidas por HTTP.

## 429 y 503 no dicen lo mismo

Un `429 Too Many Requests` indica que el cliente superó un límite de solicitudes en un intervalo, según [RFC 6585, §4](https://www.rfc-editor.org/rfc/rfc6585.html#section-4). El estándar no fija cómo se identifica al cliente ni cómo se cuentan las solicitudes. Dos operaciones del mismo proceso pueden compartir cuota, y dos cuentas del mismo servicio pueden tener cuotas independientes. Consulta el contrato del proveedor antes de decidir qué solicitudes nuevas se deben pausar. El encabezado es opcional, así que no puedes hacer depender todo el comportamiento de su presencia.

Un `503 Service Unavailable` indica que el servidor no está en condiciones de atender la solicitud, por ejemplo durante mantenimiento o sobrecarga temporal. Según [RFC 9110, §15.6.4](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4), puede acompañarse de un `Retry-After`. Que el plazo haya vencido no significa que el servicio se haya recuperado: en el siguiente intento todavía puede responder 503, lo que consume otro intento y obliga a reevaluar la ventana. No reutilices para siempre el valor de la primera respuesta.

El encabezado también tiene un uso documentado para redirecciones, pero la política de este ejemplo solo reintenta 429 y 503. Si un intermediario devuelve una respuesta que no estaba contemplada, no la conviertas silenciosamente en un intento genérico. Un 401 no se soluciona esperando y volver a enviar una petición inválida tampoco resuelve un 400.

## Parseo: primero los dígitos, luego la fecha

En [RFC 9110, §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3), la espera relativa es una secuencia de dígitos decimales no negativos. Casos como `1.5`, `-1` y `1, 10` no son esa forma. No decidas con un parseo que acepte prefijos: leer `1.5` como un segundo acorta una indicación que ni siquiera es válida, y leer `1, 10` como uno oculta que llegaron valores combinados. Una fecha válida sí contiene una coma; dividir a ciegas por ella rompe precisamente el formato alternativo.

Una fecha moderna se escribe como `Mon, 21 Dec 2026 07:00:04 GMT`. Si recibiste los encabezados a las 07:00:00.500 UTC, el intervalo es de 3500 ms. Una fecha pasada produce cero como mínimo del servidor, **no** como instrucción de enviar en bucle: todavía aplica la espera local. El [formato HTTP-date de RFC 9110, §5.6.7](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.6.7) distingue lo que deben emitir los servidores de lo que deben aceptar los receptores. En consecuencia, la expresión regular del ejemplo es un filtro intencionalmente parcial para un contrato moderno, no un sustituto de un analizador HTTP general.

Hay dos relojes útiles. Convierte la fecha absoluta a un intervalo con el reloj civil en UTC, capturado cuando llegan los encabezados. Administra después el presupuesto y la temporización con un reloj monótono. Así, un ajuste manual o por sincronización de la hora no puede extender de golpe el plazo de una llamada que ya lleva tiempo en vuelo. Si el reloj civil estaba desajustado desde el inicio, la conversión puede seguir siendo incorrecta. Puedes registrar la diferencia con el `Date` del servidor como señal diagnóstica, pero no lo uses sin más como reemplazo de la recepción: un proxy, un caché o el tiempo de tránsito también influyen. Para una propia API con clientes heterogéneos, emitir segundos reduce esa dependencia del reloj.

La siguiente función distingue ausencia o valor inválido (retorna `None`), una espera válida de cero y un número excesivo para este cliente (retorna infinito para que la política se niegue a dormir localmente). Los ceros a la izquierda se eliminan antes de comprobar el tamaño. El tope de nueve dígitos es una decisión de implementación, no un límite del protocolo, y nunca convierte una espera remota enorme en una espera corta.

```python
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import re

MODERNA = re.compile(
    r"[A-Z][a-z]{2}, [0-9]{2} [A-Z][a-z]{2} [0-9]{4} "
    r"[0-9]{2}:[0-9]{2}:[0-9]{2} GMT", re.ASCII
)

def espera_ms(valor, recibido):
    if valor is None:
        return None
    valor = valor.strip(" \t")
    if re.fullmatch(r"[0-9]+", valor):
        cifras = valor.lstrip("0")
        if len(cifras) > 9:
            return float("inf")
        return int(cifras or "0") * 1000
    if not MODERNA.fullmatch(valor):
        return None
    try:
        fecha = parsedate_to_datetime(valor)
    except ValueError:
        return None
    delta = fecha - recibido
    us = delta // timedelta(microseconds=1)
    return max(0, (us + 999) // 1000)

def proxima_espera(estado, repetible, restante_ms, valor_ms,
                   base_ms, dispersion_ms, reserva_ms=250):
    if estado not in (429, 503) or not repetible:
        return None
    demora = max(base_ms, 0 if valor_ms is None else valor_ms)
    demora += dispersion_ms
    if demora + reserva_ms > restante_ms:
        return None
    return demora
```

Las entradas de reloj del ejemplo son fechas con zona UTC. La espera por fecha se redondea hacia arriba al milisegundo para no programar un instante anterior por redondeo. El filtro de formato no valida por separado que el nombre del día coincida con el calendario; para clientes abiertos a implementaciones diversas, elige un analizador HTTP mantenido y prueba también fechas heredadas y entradas anómalas. No aceptes ISO 8601 como una tercera opción solo porque tu biblioteca genérica sabe convertirlo.



## El presupuesto decide si hay un siguiente intento

La segunda función recibe el presupuesto que queda hasta el plazo de la operación, la espera local calculada por tu política y una dispersión no negativa. El cálculo es **máximo entre el mínimo remoto y la espera local, más dispersión**. La dispersión se añade al final para que los clientes no se sincronicen al recibir el mismo mínimo. Elegir un número aleatorio entre cero y el mínimo remoto, por el contrario, permitiría intentar antes. Si implementar el tiempo local como crecimiento exponencial te sirve, ponle un tope a ese componente; no recortes el valor remoto para que quepa en ese tope.

Una reserva de 250 ms representa tiempo mínimo para el siguiente intento, no una garantía de latencia. Por ejemplo, con 2500 ms disponibles y un mínimo de 3000 ms, dormir 2200 ms para «alcanzar a intentar» viola la indicación del servidor. La decisión correcta es no reintentar en la llamada actual. Aplica también un máximo de intentos además del plazo total. Es posible tener tiempo para varias peticiones cortas y, aun así, no querer gastar más capacidad en una sola operación. Un intento de red tiene que recibir su propio timeout dentro de lo que queda de la operación.

El ejemplo separa **repetible** de **temporal**. Un `GET` de lectura normalmente se puede repetir; un `POST` que crea un trabajo no se reenvía solo porque recibió un 503. Un intermediario pudo haber generado la respuesta y el origen pudo haber ejecutado ya la acción. Si la API admite una clave de idempotencia y documenta su alcance y vigencia, utiliza la misma clave para repetir la misma operación lógica. Si no lo documenta, no inventes una cabecera y asumas que el servidor deduplica. Puedes consultar el estado de la operación cuando exista un identificador o exponer un resultado incierto en vez de crear un segundo trabajo. [RFC 9110, §9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2) explica por qué distinguir métodos idempotentes al diseñar reintentos automáticos.

Conecta la política al transporte sin convertirla en varios bucles superpuestos. Si el SDK ya interpreta la cabecera y administra el plazo, evita envolverlo con otra política automática. En el ejemplo, dos capas con tres intentos cada una podrían emitir hasta nueve solicitudes lógicas hacia la capa inferior, dependiendo de cómo se propaguen las respuestas. Mide los envíos reales, no solo cuántas veces llamó el código de la interfaz a tu función.

## Reproduce la decisión sin esperar segundos reales

Añade estas aserciones después de las dos funciones y ejecuta el archivo con `python retry_after.py`. Los valores temporales y la dispersión se inyectan de forma determinista; la prueba falla si la política reduce el mínimo, repite una operación no autorizada o usa una fecha pasada como permiso para saltarse la espera local.

```python
ahora = datetime(2026, 12, 21, 7, 0, 0, 500000, timezone.utc)
assert espera_ms("120", ahora) == 120000
assert espera_ms("0", ahora) == 0
assert espera_ms("Mon, 21 Dec 2026 07:00:04 GMT", ahora) == 3500
assert espera_ms("Mon, 21 Dec 2026 07:00:00 GMT", ahora) == 0
for invalido in (None, "1.5", "-1", "1, 10", "soon"):
    assert espera_ms(invalido, ahora) is None
assert espera_ms("9"*100, ahora) == float("inf")
assert proxima_espera(429, True, 5000, 3500, 800, 100) == 3600
assert proxima_espera(503, True, 2500, 3000, 800, 100) is None
assert proxima_espera(503, True, 2500, None, 800, 100) == 900
assert proxima_espera(429, False, 5000, 3500, 800, 100) is None
assert proxima_espera(503, True, 4600, 4000, 800, 400) is None
assert proxima_espera(503, True, 5000, float("inf"), 800, 100) is None
assert proxima_espera(401, True, 5000, 0, 800, 100) is None
assert proxima_espera(429, True, 5000, 0, 800, 100) == 900
print("18 casos correctos")```

El caso de 3600 ms verifica el máximo y la dispersión: 3500 ms del encabezado son mayores que los 800 ms locales y se suman 100 ms. El caso de 4600 ms es más fácil de omitir: 4400 ms de espera caben solos, pero dejan menos margen que la reserva; por eso no se agenda. La ausencia de cabecera cae en 900 ms en este ejemplo. Cero explícito también termina en 900 ms, pero por un motivo distinto. En observabilidad registra esas dos situaciones por separado: una puede ser una señal legítima de que la API no pide demora y la otra puede alertar sobre una configuración que perdió la cabecera.

Como siguiente comprobación, usa un servidor local con una respuesta programada 429, otra 503 y después una correcta. Registra la hora monótona inmediatamente antes de cada envío y confirma que no hay peticiones intermedias. Añade una respuesta con dos campos `Retry-After` para comprobar que el adaptador HTTP los marca como inválidos; algunos clientes los combinan y otros solo exponen el primero. El guardado de los resultados útiles en memoria, la cancelación y los temporizadores del entorno de despliegue son pruebas de integración separadas: el laboratorio de arriba no las ejecuta. En una aplicación web de otro origen, confirma además que la API permite leer la cabecera mediante CORS; verla en la pestaña de red no garantiza que el script pueda leerla.



## ¿Esperar en la misma llamada o moverlo a una cola?

Si la aplicación está esperando una interacción humana, devolver el control suele ser preferible a mantener una petición abierta por minutos. Puedes evitar que pulsar «reintentar» antes de tiempo envíe otra solicitud, y presentar un momento estimado, sin convertirlo en promesa de que el proveedor estará disponible. Si la página se cierra o se cancela la operación, el temporizador también debe cancelarse. Registrar `sin presupuesto` junto a `429` es más útil que contar ambos bajo un error de red genérico.

Para un trabajo independiente del usuario, una cola puede persistir la operación con una fecha de próximo intento en lugar de ocupar un trabajador mientras duerme. El costo es que ahora hay que mantener deduplicación, vencimiento, cancelación y coordinación de concurrencia. Si varias tareas comparten una cuota documentada, un único coordinador para esa cuota puede reducir solicitudes redundantes. No pauses trabajos de otras cuentas por intuición ni por la dirección IP sin que corresponda a la unidad de limitación del servicio. [La guía de limitación de Azure](https://learn.microsoft.com/es-es/azure/well-architected/design-guides/throttling) describe las diferencias operativas entre avisar al cliente y dejar que la carga vuelva a acumularse sin coordinación.

En ambos casos revisa estas señales: intentos reales por operación, demoras solicitadas y aplicadas, cancelaciones, cabeceras inválidas y salidas por falta de presupuesto. Guarda decisiones agregadas sin tokens, identificadores de clientes ni cuerpos sensibles. Si muchos 429 se transforman en trabajos pospuestos, la solución puede ser reducir la concurrencia de base o revisar la capacidad acordada; perseguir un número mejor de reintentos no elimina el exceso. Si suben los 503 de varios orígenes, separa las series antes de concluir que hubo un solo incidente.

Para otro ejemplo de cómo conservar estado **entre intentos**, consulta [HttpContext y reintentos en Angular](/posts/angular-httpcontext-clonar-reintentos/). Allí el foco está en clonar solicitudes y compartir metadatos de contexto; aquí la invariante es distinta: **ningún intento antes del mínimo indicado, ninguno fuera del presupuesto y ninguno si repetir la operación no es seguro**.

## Fuentes y referencias

- [RFC 9110: Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3)
- [RFC 9110: 503 Service Unavailable](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.6.4)
- [RFC 9110: formatos de fecha HTTP](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.6.7)
- [RFC 9110: idempotencia](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2)
- [RFC 6585: 429 Too Many Requests](https://www.rfc-editor.org/rfc/rfc6585.html#section-4)
- [Microsoft Azure: control de la tasa](https://learn.microsoft.com/es-es/azure/well-architected/design-guides/throttling)
