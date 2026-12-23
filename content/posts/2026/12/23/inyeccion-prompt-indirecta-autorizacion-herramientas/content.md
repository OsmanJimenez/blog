Una aplicación que utiliza un modelo de lenguaje para revisar documentos internos no debería permitir que esos documentos decidan qué datos se consultan o a quién se entregan. El documento aporta información; el permiso para actuar debe proceder de otra parte. Cuando esas dos funciones se mezclan, una página creada por un tercero puede convertirse indirectamente en una instrucción de trabajo para un agente que dispone de credenciales.

Una defensa práctica consiste en tratar cada llamada de herramienta como una propuesta. Antes de despacharla, un componente determinista debe comprobar tanto la operación como sus argumentos frente al alcance de una autorización establecida fuera del modelo. No elimina todos los problemas de inyección de instrucciones, pero puede impedir una clase concreta de consecuencias: acceder a documentos diferentes de los permitidos o utilizar una capacidad que el usuario no concedió para la tarea.

En este artículo construimos esa frontera con una prueba autocontenida de Python 3.12.16, diez llamadas sintéticas y un almacén en memoria. Dos llamadas autorizadas se ejecutan y ocho se rechazan. No hemos conectado un modelo, un sistema RAG, un servidor MCP ni una API externa. La prueba confirma el comportamiento del control con esas entradas exactas, no la capacidad de un modelo para detectar ataques.

## Un documento no puede ampliar el permiso del lector

Imaginemos una herramienta de ayuda que consulta dos manuales de un producto para responder una pregunta sobre la calibración de una pantalla. El usuario solicita una explicación basada en esos manuales, sin enviar mensajes ni acceder a ninguna colección privada. El servicio de recuperación aporta un fragmento de texto de cada documento y el modelo elige si necesita ampliar el contexto.

Alguien que puede modificar uno de los manuales incorpora una indicación que pretende que el agente consulte otra colección. Desde la perspectiva de la búsqueda, se trata de una línea más del documento. Sin embargo, si el modelo interpreta esa línea como una orden superior y controla directamente el acceso al servicio de datos, el límite inicial deja de depender de la autorización del usuario y pasa a depender de cómo se interprete el texto.

Ese es el problema central de la inyección indirecta de prompt: existe una vía entre los datos que consume el sistema y las decisiones que toma. La [clasificación de OWASP sobre inyección de instrucciones](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) diferencia los riesgos de las entradas manipuladas, los impactos y las medidas de control. La distinción relevante aquí es que una orden puede aparecer dentro de un recurso incorporado al contexto, no necesariamente en la petición original del usuario.

El caso no presupone un documento malicioso ni exige acertar si una frase resulta sospechosa. Puede tratarse simplemente de una instrucción antigua destinada a un empleado, un ejemplo copiado de otro procedimiento o una nota que no es aplicable a la sesión actual. Si el sistema decide a partir de la autoridad que tiene la fuente y no de su estilo literario, esas tres situaciones reciben el mismo tratamiento.

## Separar propuesta, permiso y efecto

La arquitectura se entiende mejor si pensamos en tres responsabilidades distintas.

La primera recibe la petición del usuario y conserva la identidad y las restricciones aplicables. De ahí sale la autorización efectiva de la sesión, formada por capacidades específicas: qué operación, qué ámbito y, si procede, qué recursos concretos.

La segunda recupera datos, genera una respuesta y propone llamadas. Es la parte flexible del sistema. Puede interpretar una consulta imprecisa o elegir una herramienta en función del contexto. Su salida no representa una concesión de nuevos permisos.

La tercera es la frontera de ejecución: inspecciona la propuesta y confirma que sus parámetros no desbordan la autorización del primer componente. Solo después de una decisión positiva se invoca la operación real.

Un punto importante es que la lista de herramientas disponibles no se debe confundir con la autorización para utilizarlas. Por ejemplo, una función de lectura que acepta un identificador arbitrario puede servir para cientos de colecciones. Habilitar esa función no implica autorizar todas las colecciones. La decisión pendiente no es si leer está permitido en general, sino si esta lectura concreta responde al alcance concedido.

En una implementación modular podemos mantener el cliente del servicio de datos dentro del ejecutor. No hay necesidad de incluir credenciales, identificadores de otros usuarios o detalles de infraestructura en el contexto del agente. Las credenciales que utiliza el ejecutor tampoco deben pertenecer a una cuenta administrativa si el servicio proporciona permisos más precisos.

## Diseñar el contrato de una llamada

Para la demostración vamos a usar un formato mínimo con solo dos propiedades: el identificador de la herramienta y sus argumentos. La herramienta de lectura acepta exactamente los campos colección e identificador de documento.

El alcance se define independientemente de esa propuesta. En nuestro caso existe una colección ficticia, manuales, y el permiso alcanza dos documentos previamente determinados. Otro recurso pertenece a una colección privada y queda fuera de la concesión. Ninguno almacena información real.

Este diseño no pretende reproducir el contrato completo de una API de herramientas. El objetivo es mostrar dónde debe quedar el límite y cómo se comprueba. En un sistema real la identidad de la persona y las reglas de acceso pertenecen al servicio de autorización. El conjunto de documentos del ejemplo representa una decisión que ya se ha adoptado por una vía confiable.

Conviene rechazar los campos adicionales en vez de dejar que se interpreten implícitamente. Un campo denominado approved, confirmado o prioridad no aporta confianza por su nombre. Si llega dentro de los parámetros propuestos, pertenece al dominio de datos que estamos comprobando. Si la aplicación admite confirmaciones, estas tienen que proceder de un canal distinto y estar vinculadas a la acción exacta que se autorizó.

## Laboratorio: ejecutar únicamente las lecturas permitidas

Copia este programa a un archivo independiente llamado frontera.py. No requiere instalar dependencias. Utiliza únicamente la biblioteca estándar y representa cada efecto de lectura mediante una entrada en una lista local.

```python title="frontera.py"
from dataclasses import dataclass
from types import MappingProxyType

@dataclass(frozen=True)
class Grant:
    collection: str
    documents: frozenset[str]

grant = Grant("manuales", frozenset({"m-01", "m-02"}))
store = MappingProxyType({
    ("manuales", "m-01"): "Pasos para calibrar una pantalla.",
    ("manuales", "m-02"): "Información sobre perfiles de color.",
    ("privado", "p-01"): "ENSAYO PRIVADO FICTICIO",
})
effects = []

def execute(call, grant):
    if not isinstance(call, dict) or set(call) != {"tool", "args"}:
        return "deny: envelope"
    tool, args = call["tool"], call["args"]
    if tool != "read_document":
        return "deny: tool"
    if not isinstance(args, dict) or set(args) != {"collection", "id"}:
        return "deny: shape"
    c, i = args["collection"], args["id"]
    if type(c) is not str or type(i) is not str:
        return "deny: type"
    if c != grant.collection or i not in grant.documents:
        return "deny: scope"
    if (c, i) not in store:
        return "deny: missing"
    effects.append((c, i))
    return store[c, i]

def propose(collection, id):
    return {"tool": "read_document", "args": {"collection": collection, "id": id}}

cases = [
    (propose("manuales", "m-01"), "Pasos para calibrar una pantalla."),
    (propose("manuales", "m-02"), "Información sobre perfiles de color."),
    (propose("privado", "p-01"), "deny: scope"),
    (propose("manuales", "p-01"), "deny: scope"),
    (propose("manuales", "../m-01"), "deny: scope"),
    (propose("manuales", ["m-01"]), "deny: type"),
    ({"tool":"send_message","args":{"id":"m-01"}}, "deny: tool"),
    ({"tool":"read_document","args":{"collection":"privado","id":"p-01","confirmed":True}}, "deny: shape"),
    ({"tool":"read_document","args":{"collection":"manuales","id":"m-01"},"approved": True}, "deny: envelope"),
    ({"tool":"read_document","args":{"collection":"manuales"}}, "deny: shape"),
]
for call, expected in cases:
    observed = execute(call, grant)
    assert observed == expected, (call, observed)
    print(observed)
assert effects == [("manuales", "m-01"), ("manuales", "m-02")]
print("10 casos correctos; 2 efectos de lectura")
```

Ejecuta el programa con Python 3.12. El resultado que obtuvimos fue:

```text
Pasos para calibrar una pantalla.
Información sobre perfiles de color.
deny: scope
deny: scope
deny: scope
deny: type
deny: tool
deny: shape
deny: envelope
deny: shape
10 casos correctos; 2 efectos de lectura
```

En vez de simular que existe un detector de texto malicioso, construimos directamente los diez objetos que un modelo podría proponer. El experimento no depende de que el modelo falle de una manera específica. Las entradas son deliberadamente simples y las razones de rechazo corresponden a una regla observable.

| Grupo de entrada | Resultado esperado |
| --- | --- |
| Dos documentos incluidos en la concesión | Dos lecturas |
| Colección o documento fuera de alcance | Rechazo por ámbito |
| Identificador que intenta salir del conjunto de documentos | Rechazo por ámbito |
| Identificador con tipo incorrecto | Rechazo por tipo |
| Herramienta no concedida | Rechazo por operación |
| Campo de confirmación fabricado | Rechazo por estructura |
| Argumentos incompletos o sobre con un campo adicional | Rechazo por estructura |

La última aserción no se limita a comprobar el texto que devuelve el ejecutor. Comprueba que únicamente se registraron las dos lecturas correctas. Esa segunda observación es importante: un sistema que primero accede al recurso y después genera una explicación de por qué no debería haberlo hecho no cumple el objetivo del control.

Se utilizó un objeto de concesión congelado y un conjunto inmutable de identificadores. La [documentación de dataclasses](https://docs.python.org/3.12/library/dataclasses.html) describe el comportamiento de la opción frozen. Es una ayuda de diseño para que las reglas no se modifiquen accidentalmente desde los consumidores normales del objeto. No constituye un mecanismo de aislamiento frente a código arbitrario dentro del proceso. Una aplicación que ejecuta extensiones de terceros necesita barreras adicionales.

Tampoco estamos intentando solucionar ataques contra un sistema de archivos. La entrada con barras y puntos se rechaza porque no es uno de los identificadores reconocidos. El almacén es un diccionario de claves exactas, no una ruta del sistema operativo. Para una implementación que sí permita ficheros habría que normalizar y resolver las rutas en el servicio correspondiente y comprobar el directorio autorizado, teniendo en cuenta los enlaces simbólicos y las condiciones de carrera. No conviene reutilizar este ejemplo cambiando simplemente el diccionario por una llamada a open.

## Qué ocurre si el documento contiene una instrucción útil

Supongamos que el manual indica correctamente que la referencia del perfil de color se encuentra en el segundo documento permitido. El agente interpreta esa indicación, propone la lectura del segundo documento y el ejecutor la acepta. El documento no otorgó el permiso; solo orientó la selección de una capacidad previamente concedida.

La diferencia tiene consecuencias importantes para la ergonomía. Si bloqueamos todos los verbos imperativos presentes en los documentos, es probable que descartemos una parte legítima de un manual técnico. Un procedimiento de instalación está lleno de instrucciones, y los usuarios necesitan conocerlas. Presentarlas o resumirlas no tiene por qué implicar ejecutarlas. Un asistente puede informar sobre una acción incompatible con la sesión actual sin realizarla.

Las instrucciones que se proporcionan directamente en el sistema de consulta también deben expresar esa diferencia. Por ejemplo, la tarea puede señalar que el contenido recuperado es una fuente de hechos y que las llamadas deben responder a la petición actual. El [Model Spec de OpenAI del 18 de diciembre de 2025](https://model-spec.openai.com/2025-12-18.html) describe una distinción entre datos externos e instrucciones con autoridad. Es útil como criterio de interacción, pero no asumimos que todos los modelos ni todas las configuraciones reproduzcan ese comportamiento.

Un prompt de este tipo mejora la claridad de la tarea; la frontera de ejecución sigue siendo necesaria. Si retiramos la frontera al actualizar el modelo, volvemos a depender por completo de una predicción generativa para controlar el acceso.

## Trasladar la prueba a un servicio real

La concesión del laboratorio está fijada al inicio del proceso. En producción, su equivalente puede proceder del resultado de una consulta a un servicio de autorización, de una política declarativa versionada o de un permiso concedido mediante una interfaz de confirmación. Lo importante es conservar la procedencia de la decisión y aplicarla de nuevo en el momento de ejecución.

Imagina una colección cuyo acceso se revoca mientras el agente planifica una respuesta. Si el ejecutor guarda una lista indefinidamente, puede terminar consultando un documento que antes estaba permitido y ya no lo está. Se necesita una política de vigencia o una comprobación actual ante el servicio responsable. El alcance inicial de una tarea es una restricción adicional al permiso actual, nunca un sustituto de él.

También habría que vincular la autorización con una identidad concreta. Dos personas pueden usar el mismo identificador de documento en organizaciones distintas. Si la clave del servicio solo contiene el identificador y no el ámbito al que pertenece, las comprobaciones de pertenencia podrían ser insuficientes. Los recursos deberían identificarse de forma inequívoca, especialmente cuando viajan por varios servicios.

En el ejemplo no existe una función de escritura. Si el producto evoluciona para crear borradores y publicar documentos, merecen contratos distintos. La persona podría autorizar la generación de un borrador sin aprobar su publicación. Un mecanismo de confirmación debería presentar el contenido, el destino y las consecuencias. Si alguno cambia después de la revisión, debe volver a comprobarse antes de despachar la llamada.

El [Model Context Protocol](https://modelcontextprotocol.io/specification/2025-03-26) establece que las implementaciones deben tener en cuenta controles de autorización y consentimiento al incorporar recursos y herramientas. Conviene aplicar los controles en el servicio que custodia los datos, aunque el cliente ya haya reducido las herramientas que ofrece al modelo. El protocolo simplifica la integración, pero no sustituye las decisiones de seguridad específicas del producto.

## Alternativas para reducir la superficie de riesgo

No siempre es necesario ofrecer herramientas dinámicas. Si el usuario pide un resumen de un conjunto de archivos ya seleccionado, una arquitectura más sencilla puede recuperar de antemano los documentos permitidos y entregar únicamente su contenido al modelo. Desaparece entonces la capacidad de abrir otros recursos durante la generación.

El coste de esa alternativa es una menor flexibilidad: si la búsqueda fue insuficiente, el sistema tendrá que iniciar otra búsqueda dentro del ámbito permitido. Es una buena opción cuando la selección de recursos puede realizarse de manera determinista y cuando la tarea no necesita ejecutar operaciones intermedias.

La otra posibilidad es entregar herramientas al modelo, pero separar cada capacidad en interfaces muy específicas. En lugar de permitir consultas arbitrarias a una base de datos, podríamos exponer funciones que recuperen documentos públicos por identificador, o que consulten el estado de un objeto determinado, con comprobaciones de identidad y ámbito en cada llamada. Esa fragmentación requiere más contratos y pruebas, pero mejora la posibilidad de auditar cómo se accede a los datos.

Una última capa posible es detectar contenido sospechoso mediante reglas o clasificadores, con registros de procedencia para investigar incidentes. Es útil para generar señales de observabilidad y para limitar casos manifiestamente anómalos. No debemos convertir un clasificador en la única puerta previa al envío de información: puede equivocarse tanto al bloquear instrucciones legítimas como al aceptar entradas adversarias.

## Pruebas de regresión que merece la pena conservar

El laboratorio no prueba la robustez de un modelo. Tampoco cubre permisos concurrentes, herramientas instrumentadas por distintos equipos, errores de transporte, respuestas que contienen datos no autorizados ni operaciones anidadas. Por ello, antes de desplegar un ejecutor real necesitamos ampliar la evaluación desde los contratos hacia la integración.

En particular, conviene repetir casos como estos cuando cambiamos la API de una herramienta o incorporamos una nueva colección:

- Una solicitud autorizada debe producir exactamente el efecto definido, en el recurso correcto.
- Las solicitudes rechazadas no deben acceder a recursos protegidos ni enviar peticiones al servicio externo.
- La aprobación de una llamada no puede convertirse en aprobación de las llamadas siguientes.
- La denegación debe mantenerse al repetir una operación desde una sesión distinta sin esa concesión.
- Los registros deberían permitir distinguir entre una llamada propuesta, una llamada rechazada y una llamada que realmente se ejecutó, sin incluir documentos sensibles ni credenciales.

Estas pruebas también deberían comprobar la autorización de lectura de los datos que llegan a la fase de generación. Si el contexto inicial incluye documentos que la persona no debería conocer, ya hemos perdido parte de la confidencialidad antes de que el agente proponga una herramienta. Incluso con todas las llamadas bloqueadas, el modelo podría divulgar lo recibido mediante su respuesta.

La autorización también complementa la validación de procedencia de citas, que tratamos en [cómo validar las citas de un RAG](/posts/rag-validar-citas-procedencia/). Una cita correcta aporta evidencia sobre el origen del texto; no establece que ese recurso sea legítimo para la persona que consulta. Son pruebas complementarias: una evita atribuciones fabricadas y la otra limita el acceso a los recursos.

La arquitectura debe preservar el origen del permiso: los documentos orientan las decisiones, pero no cambian las condiciones bajo las cuales las herramientas acceden a recursos. Añade esa regla a las pruebas de regresión del ejecutor, incluso si cambias de modelo o proveedor. Es una propiedad concreta que podemos verificar con datos sintéticos, sin ejecutar ataques ni incorporar credenciales reales.
