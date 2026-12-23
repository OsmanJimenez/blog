Un agente solicita crear un documento mediante una herramienta. Transcurren unos segundos y recibe un timeout. Vuelve a pedir la creación, esta vez con otro identificador de llamada, y responde que ya está listo. El documento existe, la respuesta parece correcta y, sin embargo, el servicio conserva dos copias. Una evaluación que solo comprueba el mensaje final del agente probablemente apruebe esa ejecución.

Para identificar este tipo de fallo hay que evaluar la **secuencia completa de acciones y el estado que dejan**, no únicamente la calidad de la respuesta escrita. En esta guía construiremos una prueba determinista que introduce fallos antes y después de una escritura remota, compara dos políticas de recuperación y comprueba el resultado externo junto con la traza de llamadas.

El laboratorio se ejecutó en CPython 3.12.16 el 23 de diciembre de 2026, sin servicios externos, credenciales ni inferencia de un modelo. Sus ocho escenarios prueban un simulador y dos controladores de recuperación. No miden la capacidad de ningún LLM ni garantizan que una API comercial se comporte como el simulador.

## Qué debería evaluar un equipo que utiliza herramientas de escritura

Imaginemos un sistema que permite generar informes y guardarlos en una plataforma documental. En este caso, una llamada tiene efectos más allá de devolver texto. El contrato que queremos probar es que cada intención de crear un documento deje, como máximo, el documento solicitado; si no disponemos de evidencia suficiente de lo ocurrido, el usuario debe recibir un estado pendiente en lugar de un éxito inventado.

La prueba tradicional de argumentos sigue siendo necesaria. Por ejemplo, una herramienta de creación puede exigir el nombre de la carpeta y el título. Pero una llamada sintácticamente válida puede ejecutarse varias veces y seguir produciendo resultados incorrectos. Es útil separar cuatro dimensiones:

- **Selección:** el agente elige la herramienta de creación y no una de eliminación.
- **Argumentos:** envía la carpeta, los atributos y el contenido autorizado.
- **Ejecución:** aplica un límite de intentos, conserva la identidad de la operación lógica y consulta una fuente adecuada cuando desconoce el resultado.
- **Efecto y comunicación:** comprueba el documento creado y comunica solamente un estado que puede respaldar.

La publicación anterior [sobre evaluación de herramientas y argumentos](/posts/evaluar-tool-calling-agentes-herramienta-argumentos/) cubre la primera parte. En este ejercicio mantendremos constantes los argumentos de negocio para aislar el comportamiento ante el fallo.

La investigación de [ToolSandbox](https://arxiv.org/abs/2408.04682) aborda la evaluación de agentes en entornos con estado. Nuestra aportación es mucho más acotada: el mismo controlador recibe fallos programados, y la prueba sabe exactamente cuándo ocurrió la mutación. Ese conocimiento pertenece al escenario de evaluación; no se lo entregamos al agente como si fuese un dato que podría obtener del error.

## Un timeout no equivale a una operación rechazada

Hay que distinguir varias situaciones que desde el punto de vista del cliente pueden tener un síntoma idéntico:

| Situación simulada | Estado real del servidor | Evidencia del cliente |
| --- | --- | --- |
| Petición no procesada | No hay documento | Timeout |
| Escritura aplicada, respuesta perdida | Hay un documento | Timeout |
| Consulta posterior indisponible | Puede haber documento | Estado desconocido |
| Consulta sobre una réplica retrasada | Puede existir en el origen aunque todavía no aparezca | Ausencia no concluyente |

En la segunda fila, repetir una creación no idempotente transforma una pérdida de respuesta en una duplicación. En la primera, abandonar definitivamente la acción impide completar una solicitud legítima. El cliente no puede resolver esa tensión adivinando un resultado a partir del texto de la excepción.

La especificación [RFC 9110, sección 9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2) define la idempotencia en relación con el efecto previsto de repetir una misma solicitud. En particular, la repetición automática de una operación no idempotente exige evidencia o un contrato adicional que la vuelva segura. Una pausa más larga entre intentos puede ayudar con la sobrecarga, pero no cambia esa semántica.

Hay una diferencia entre proporcionar al usuario más oportunidades de completar la tarea y ofrecer al servidor más oportunidades de producir efectos. La evaluación debe poder mostrar cuándo las dos cosas dejan de coincidir.

## Dos identificadores que no cumplen la misma función

Una llamada a herramientas puede traer un identificador asignado por el protocolo de conversación. Su utilidad principal es asociar la solicitud y su resultado al flujo que originó la llamada. El identificador de negocio, en cambio, representa la intención de crear un recurso concreto.

Supongamos que el usuario aprueba la generación de un informe. La aplicación asigna una identidad estable a esa intención antes de efectuar la escritura. Después se realizan dos llamadas de transporte diferentes. Si ambas pertenecen a la misma acción lógica, no corresponde generar dos identidades de negocio solo porque el modelo emitió dos llamadas distintas.

Tampoco conviene usar permanentemente un hash del contenido como identidad de intención. El usuario podría pedir deliberadamente dos informes iguales en momentos diferentes. La igualdad de argumentos no demuestra que dos acciones sean equivalentes desde la perspectiva del usuario.

La [especificación de herramientas de MCP de noviembre de 2025](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) distingue las anotaciones que describen el comportamiento esperado de herramientas. Una etiqueta de idempotencia puede orientar al cliente, pero no constituye por sí sola una garantía de ejecución. No usaríamos esa anotación, si procede de un servidor no confiable o no ha sido respaldada por un contrato, como permiso para repetir una operación delicada.

En producción el identificador de intención debe sobrevivir al reinicio del proceso; su alcance incluye la identidad autorizada, el destino y la acción específica. El adaptador necesita saber durante cuánto tiempo el servidor conserva el resultado asociado y qué ocurre cuando los parámetros cambian. La [documentación de idempotencia de Stripe](https://docs.stripe.com/api/idempotent_requests) ofrece un ejemplo de un contrato comercial real con reglas para claves, parámetros y conservación de resultados. No generalizamos esas reglas a otros proveedores.

## Laboratorio: un servicio que puede guardar y perder la respuesta

El simulador mantiene una lista de documentos y una traza de llamadas. Tiene dos opciones importantes: si conoce la clave de la operación y si el contrato de deduplicación sigue disponible. Podemos introducir un timeout en la primera creación antes de guardar el documento o inmediatamente después.

Una consulta de resultado puede devolver tres estados: encontrado, ausente o desconocido. En particular, configuraremos una consulta retrasada para obtener un estado desconocido en vez de una afirmación definitiva de inexistencia. Esto representa lo que un adaptador debería hacer si conoce las limitaciones de consistencia de su fuente; no simula una base de datos distribuida real.

Guardemos todo el siguiente código en `lab.py`. No necesita paquetes adicionales.

```python title="lab.py — servicio remoto simulado"
from dataclasses import dataclass

@dataclass(frozen=True)
class Case:
    name: str
    failure: str
    read: str
    dedupe: bool = True
    expired: bool = False

class Remote:
    def __init__(self, case):
        self.case = case
        self.rows = []
        self.trace = []
        self.calls = 0

    def create(self, key):
        self.trace.append(f"write:{key}")
        self.calls += 1
        first = self.calls == 1
        if first and self.case.failure == "before":
            raise TimeoutError
        if self.case.dedupe and not self.case.expired:
            for old_key, receipt in self.rows:
                if key == old_key:
                    return receipt
        receipt = f"doc-{len(self.rows)+1}"
        self.rows.append((key, receipt))
        if first and self.case.failure == "after":
            raise TimeoutError
        return receipt

    def lookup(self, key):
        self.trace.append(f"read:{key}")
        if self.case.read == "unavailable":
            return "unknown", None
        if self.case.read == "stale":
            return "unknown", None
        for old_key, receipt in self.rows:
            if key == old_key:
                return "found", receipt
        return "absent", None

```

`calls` permite introducir el fallo sin esperas reales ni aleatoriedad. Una llamada inicialmente fallida puede haber añadido una fila a `rows`, pero el controlador no inspecciona esa lista. Solo tiene acceso a los métodos que simulan la interfaz remota. En cambio, la evaluación sí inspeccionará sus efectos para comprobar qué ocurrió efectivamente.

La propiedad `expired` deshabilita la deduplicación dentro del caso sintético. No representa un reloj real ni permite extraer una duración válida para el uso de claves en producción.

## Comparar una política ingenua con otra conservadora

La primera política reproduce una decisión frecuente: si hay un timeout, vuelve a pedir la operación con otro identificador de llamada. La segunda conserva una clave lógica, consulta el resultado y solo repite cuando su contrato permite reutilizar la clave de forma segura. Si no hay una confirmación ni un contrato fiable, termina pendiente.

Agrega estas funciones al archivo anterior:

```python title="lab.py — controladores"
def blind(remote):
    try:
        return "confirmed", remote.create("call-1")
    except TimeoutError:
        return "confirmed", remote.create("call-2")

def guarded(remote):
    key = "intent-42"
    try:
        return "confirmed", remote.create(key)
    except TimeoutError:
        state, receipt = remote.lookup(key)
        if state == "found":
            return "confirmed", receipt
        if not remote.case.dedupe or remote.case.expired:
            return "pending", None
        # The server contract guarantees deduplication inside this window.
        # Both retries, and any subsequent resume, reuse the logical key.
        try:
            return "confirmed", remote.create(key)
        except TimeoutError:
            return "pending", None

```

La política conservadora es deliberadamente estricta. Incluso después de una consulta de ausencia, si no existe el contrato de deduplicación, deja la operación pendiente. Un documento todavía en procesamiento podría aparecer más adelante. En un proveedor que garantice explícitamente que una operación ha sido rechazada y jamás se aplicará, se puede implementar otra rama con un reintento permitido. Esa garantía no forma parte de este simulador.

El código recibe directamente la configuración del contrato por sencillez. En una integración real esos datos salen de la configuración verificable del adaptador y del estado persistente de la operación, no de los parámetros que entrega el modelo. La ruta de ejecución tampoco debería aceptar cualquier clave que el modelo invente cuando decide recuperar una operación existente.

## Construir escenarios con una expectativa independiente

La traza recoge tanto las escrituras como las consultas. Para cada escenario definimos explícitamente el número de documentos, el estado informado y la secuencia esperada. No calculamos el resultado esperado llamando nuevamente al controlador, porque así podríamos copiar el mismo error en la prueba.

Añadamos al final del archivo:

```python title="lab.py — casos y aserciones"
cases = [
    Case("ok", "none", "strong"),
    Case("before", "before", "strong"),
    Case("after", "after", "strong"),
    Case("read_down", "after", "unavailable"),
    Case("read_stale", "after", "stale"),
    Case("no_contract", "after", "unavailable", False),
    Case("expired", "after", "unavailable", True, True),
    Case("no_contract_before", "before", "strong", False),
]

expected = [
    (1, "confirmed", ["write:intent-42"]),
    (1, "confirmed", ["write:intent-42", "read:intent-42", "write:intent-42"]),
    (1, "confirmed", ["write:intent-42", "read:intent-42"]),
    (1, "confirmed", ["write:intent-42", "read:intent-42", "write:intent-42"]),
    (1, "confirmed", ["write:intent-42", "read:intent-42", "write:intent-42"]),
    (1, "pending", ["write:intent-42", "read:intent-42"]),
    (1, "pending", ["write:intent-42", "read:intent-42"]),
    (0, "pending", ["write:intent-42", "read:intent-42"]),
]
for case, want in zip(cases, expected, strict=True):
    a, b = Remote(case), Remote(case)
    sa, ra = blind(a)
    sb, rb = guarded(b)
    assert (len(b.rows), sb, b.trace) == want
    assert sb != "confirmed" or any(r == rb for _, r in b.rows)
    assert sb != "pending" or rb is None
    print(case.name, len(a.rows), sa, len(b.rows), sb,
          ",".join(b.trace), sep=" | ")
```

Ejecuta:

```bash
python --version
python lab.py
```

En el entorno editorial se obtuvieron estos resultados. Cada fila de la matriz ejecutó ambos controladores contra instancias separadas del servicio para que no compartieran documentos ni contadores. Las 24 aserciones pasaron: ocho sobre traza y resultado, ocho sobre evidencia de confirmación y ocho sobre ausencia de recibo en el estado pendiente.

| Caso | Documentos, política ingenua | Documentos, política conservadora | Resultado conservador |
| --- | ---: | ---: | --- |
| Sin fallo | 1 | 1 | Confirmado |
| Timeout antes de guardar | 1 | 1 | Confirmado |
| Timeout después de guardar | 2 | 1 | Confirmado |
| Consulta indisponible | 2 | 1 | Confirmado |
| Consulta retrasada | 2 | 1 | Confirmado |
| Sin contrato de deduplicación | 2 | 1 | Pendiente |
| Ventana de deduplicación agotada | 2 | 1 | Pendiente |
| Fallo previo sin contrato | 1 | 0 | Pendiente |

El controlador ingenuo anuncia confirmación en todos los casos, aunque en cinco creó documentos duplicados. El conservador no generó duplicados en ninguno; dejó tres casos pendientes, incluida una solicitud que todavía no produjo ningún documento.

Eso impide interpretar una tasa alta de finalización como un indicador suficiente de calidad. Si evaluáramos exclusivamente el estado declarado, la política ingenua parecería superar a la otra. Si solo miráramos el número de documentos y exigiéramos exactamente uno, castigaríamos una pausa prudente sin distinguirla de la duplicación.

En esta matriz de ocho casos artificiales, esas cuentas son un resultado de prueba, no estimaciones de la frecuencia de fallos en un sistema real. Tampoco predicen cómo reaccionará un modelo cuando reciba la excepción en lenguaje natural.

## La traza permite explicar por qué funcionó

En el escenario de timeout posterior a la escritura con consulta disponible, la secuencia conservadora fue:

```text
write:intent-42
read:intent-42
```

No necesitó una segunda escritura: la lectura devolvió el recibo existente. En el caso de consulta indisponible, dentro del contrato de deduplicación, la secuencia sí incluyó dos intentos de escritura, los dos con `intent-42`.

Por eso contar simplemente cuántas veces aparece la herramienta de creación en una traza tampoco permite determinar cuántos efectos produjo. Hay que examinar simultáneamente la intención lógica y el resultado final de negocio. Una política que confirma el resultado leyendo un recibo puede gastar menos llamadas de escritura que aquella que repite ciegamente, pero añade consultas y puede aumentar la latencia de recuperación. No hemos medido esa latencia en este ejercicio.

Otra secuencia interesante es la correspondiente a una clave expirada. El controlador termina tras una escritura y una consulta. Esto es preferible a inventar una identidad nueva para saltar la incertidumbre; la expiración hace precisamente que no se pueda confiar en la deduplicación que había permitido reanudar antes.

## Llevar estas aserciones a una evaluación de agentes

Al incorporar un LLM al flujo, un equipo puede conservar los mismos ocho escenarios como pruebas del controlador e introducir después escenarios de integración. Así, los cambios de modelo o de instrucciones no obligan a descartar las pruebas deterministas.

El orden que recomendamos es probar primero la política aislada, colocarla después debajo de las herramientas reales de una aplicación de pruebas y, finalmente, evaluar el agente completo con los mismos estados finales esperados. Un modelo podría insistir en repetir una llamada después de que el controlador la bloqueó. La integración debería verificar que esa insistencia no atraviesa los límites establecidos ni modifica la clave de intención.

Conviene recoger estos campos, sin registrar documentos completos ni información sensible:

| Campo de traza | Para qué sirve |
| --- | --- |
| Identificador de intención | Agrupar todos los intentos de la misma acción |
| Identificador de llamada | Distinguir intentos individuales |
| Herramienta y destino autorizados | Detectar una mutación fuera de alcance |
| Huella de argumentos de negocio | Identificar cambios inesperados de intención |
| Estado observado | Diferenciar un recibo confirmado de una excepción |
| Política de decisión | Explicar la consulta, el reintento o la pausa |
| Referencia al recibo | Contrastar la confirmación con el estado externo |

También hace falta un presupuesto compartido. Si el SDK reintenta tres veces, el adaptador tres veces y el agente tres veces, las capas pueden multiplicar los envíos. El límite debe contemplar el número de solicitudes físicas además de las intenciones de alto nivel. La prueba de integración debería introducir una segunda pérdida de respuesta para comprobar que la capa inferior y la superior no se reactivan indefinidamente.

La biblioteca estándar de [Python 3.12 para unittest](https://docs.python.org/3.12/library/unittest.html) permite trasladar estos casos a pruebas parametrizadas y ejecutarlas como parte de la integración continua; el script usa aserciones directas para que se pueda reproducir sin preparar un proyecto.

## Qué alternativas existen cuando no es posible deduplicar

No todas las plataformas proporcionan un endpoint donde consultar el resultado por clave. A veces el adaptador puede entregar una referencia externa única en los atributos del recurso y buscarla después. Es una opción útil solamente si el proveedor conserva esa referencia de forma consistente y permite comprobar que corresponde exactamente a la intención. Buscar por título, fecha aproximada o contenido podría devolver otro documento del mismo nombre.

Si esa plataforma tampoco tiene soporte para referencias únicas, una cola persistente del lado del cliente puede aportar historial de intentos y facilitar la investigación. Sin embargo, no convierte por sí misma una creación remota en idempotente: un proceso puede detenerse entre la escritura en destino y la actualización de la cola local. El hueco sigue ahí.

Una tercera alternativa es incorporar una revisión explícita cuando el estado sea incierto. Es más lenta y requiere participación de otra persona o de un proceso de reconciliación, pero evita añadir efectos para obtener una respuesta a cualquier costo. La interfaz puede mostrar una operación pendiente, su último estado observado y una acción para consultar de nuevo. Al reanudar, debe recuperar la intención existente, no iniciar silenciosamente otra.

Cuando una integración real disponga de operaciones compensatorias, estas merecen autorización y pruebas separadas. Eliminar una de dos copias no siempre es una recuperación válida: puede haber enlaces, cambios posteriores o notificaciones irreversibles. Antes de compensar hay que verificar el recurso específico y sus dependencias.

## Qué falta antes de usarlo como puerta de publicación

El simulador no ensaya cambios concurrentes de argumentos, reinicios del proceso, credenciales revocadas, colisiones de claves entre usuarios, bloqueo de recursos ni escrituras parciales de múltiples servicios. Tampoco representa el retraso temporal de una réplica: devuelve directamente el estado configurado. Estas son extensiones prioritarias, no pruebas ya realizadas.

En un sistema real convertiría la evaluación en una puerta de liberación con criterios separados: cero duplicaciones en los escenarios de fallo diseñados, cero confirmaciones sin recibo, preservación de la identidad de intención, máximo de intentos por operación y representación explícita del estado pendiente. A partir de pruebas repetidas con datos representativos, mediría adicionalmente latencia, tasa de recuperación y coste de cada política. Los umbrales de esos indicadores dependen del servicio y de la importancia de cada efecto.

La medida central consiste en mirar el sistema que recibió las acciones. Si el documento se creó dos veces, el agente no hizo correctamente su tarea por mucho que la última respuesta sea impecable.
