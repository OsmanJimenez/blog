Si buscas una alternativa gratuita a Postman para probar APIs REST sin cuentas obligatorias, sin sincronización forzada en la nube ni consumo excesivo de memoria, hoy existen opciones maduras para cada estilo de trabajo: **Bruno** lidera el enfoque local-first con colecciones en Git, **Hoppscotch** destaca como cliente web ligero y autohospedable, **Yaak** ofrece una experiencia nativa veloz sobre Rust y Tauri, **Insomnia** sigue vigente con su modo local *Scratch Pad*, y herramientas de texto plano como **Hurl** o **REST Client de VS Code** eliminan por completo la necesidad de una interfaz gráfica pesada.

La migración masiva desde Postman no ocurrió por falta de funcionalidades, sino por un cambio en su modelo operativo: la eliminación progresiva del modo sin conexión tradicional, los límites en el número de ejecuciones del *Collection Runner* en planes gratuitos y la incomodidad de almacenar tokens, cabeceras y colecciones internas de empresa en servidores de terceros. Elegir bien el reemplazo implica evaluar dónde viven tus archivos, cómo se versionan en equipo y qué protocolos necesitas además de REST.

## Matriz comparativa rápida

| Herramienta | Arquitectura | Cuenta obligatoria | Versionado en Git | Protocolos principales | Licencia / modelo gratuito |
| --- | --- | --- | --- | --- | --- |
| **Bruno** | Escritorio (local-first) + CLI | No | Nativo (archivos `.bru`) | REST, GraphQL, gRPC | Open source (MIT) con funciones Pro opcionales |
| **Hoppscotch** | Web / PWA / Escritorio / Self-hosted | No (modo local) | Exportación JSON / Git sync | REST, GraphQL, WebSockets, SSE, MQTT | Open source (MIT), nube gratuita y self-hosted |
| **Yaak** | Escritorio nativo (Rust + Tauri) | No | Nativo (carpeta local / Git) | REST, GraphQL, gRPC, WebSockets, SSE | Código MIT; binarios gratis uso personal, licencia comercial empresas |
| **Insomnia** | Escritorio (Kong) | No en *Scratch Pad*; sí para nube | Exportación / Git (según plan) | REST, GraphQL, gRPC, WebSockets | Open source (Apache 2.0) con capas de pago |
| **Hurl** | CLI (Rust + `libcurl`) | No | Nativo (archivos `.hurl`) | HTTP/HTTPS (REST, GraphQL, HTML) | 100 % open source (Apache 2.0) |
| **REST Client (VS Code)** | Extensión en el editor | No | Nativo (archivos `.http`) | HTTP/HTTPS (REST, GraphQL) | 100 % gratuita y open source (MIT) |

## 1. Bruno: colecciones como archivos planos en tu propio repositorio

**Bruno** nació específicamente para resolver el problema estructural de los clientes API acoplados a la nube. En lugar de guardar tus peticiones en una base de datos propietaria o en un servidor remoto, Bruno almacena cada petición como un archivo de texto plano con extensión `.bru` directamente en una carpeta de tu proyecto.

```text title="collections/orders/get-order.bru"
meta {
  name: Obtener pedido por ID
  type: http
  seq: 1
}

get {
  url: {{baseUrl}}/v1/orders/{{orderId}}
  body: none
  auth: bearer
}

auth:bearer {
  token: {{accessToken}}
}

assert {
  res.status: eq 200
  res.body.id: isDefined
}
```

### Lo mejor de Bruno
- **Flujo de trabajo idéntico al código:** las colecciones viven junto al servicio en Git, pasan por *Pull Requests* con *diffs* legibles y no requieren pagar licencias por asiento para compartir peticiones con el equipo.
- **Privacidad real por defecto:** no exige iniciar sesión ni sincroniza nada fuera de tu disco duro. Los secretos de entorno pueden marcarse como locales e ignorarse en `.gitignore`.
- **Importación directa desde Postman y OpenAPI:** migrar colecciones existentes toma minutos, y su CLI (`bru run`) permite ejecutar colecciones en CI/CD sin límites artificiales de ejecuciones locales.

### Cuándo no es la mejor opción
Algunas funciones avanzadas pensadas para organizaciones grandes (como sincronización visual de Git integrada en la UI o ciertas utilidades de reporte) forman parte de sus ediciones comerciales. Aun así, como los archivos son texto plano, puedes usar Git directamente desde tu terminal o editor sin depender de esas funciones de pago.

## 2. Hoppscotch: ligereza web y despliegue propio para equipos

**Hoppscotch** (originalmente conocido como Postwoman) es la opción preferida de quienes quieren probar una API en dos segundos desde el navegador sin instalar aplicaciones pesadas, o de organizaciones que prefieren **autohospedar** su propio cliente interno con Docker.

### Lo mejor de Hoppscotch
- **Arranque instantáneo y bajo consumo:** funciona como aplicación web moderna, PWA instalable y aplicación de escritorio ligera.
- **Amplitud de protocolos:** además de REST y GraphQL, soporta de forma muy cómoda WebSockets, Server-Sent Events (SSE), Socket.IO y MQTT.
- **Autohospedaje completo:** permite mantener colecciones compartidas de equipo en infraestructura propia bajo control de seguridad interno.

### El detalle técnico a tener en cuenta
Cuando usas Hoppscotch desde el navegador contra una API en `localhost` o contra un servidor que restringe orígenes, el navegador aplica CORS. Para evitar ese bloqueo sin debilitar el backend, Hoppscotch ofrece una extensión de navegador o su agente/aplicación de escritorio. Si encuentras bloqueos durante pruebas web, conviene repasar [cómo solucionar errores de CORS en aplicaciones frontend](/posts/solucionar-errores-cors-aplicaciones-frontend/).

## 3. Yaak: rendimiento nativo con Rust, Tauri y cero telemetría

**Yaak** (creado por Gregory Schier, fundador original de Insomnia) combina una interfaz extremadamente cuidada con una base tecnológica moderna sobre **Rust y Tauri**. A diferencia de los clientes basados en Electron, abre casi al instante y consume una fracción de la memoria RAM habitual.

### Lo mejor de Yaak
- **Privacidad y almacenamiento local:** guarda los espacios de trabajo en local, utiliza el llavero del sistema operativo (*OS keychain*) para cifrar secretos y puede sincronizar directorios directamente con Git.
- **Soporte multiprotocolo real:** REST, GraphQL, gRPC, WebSockets y SSE conviven en una interfaz sobria, sin barras promocionales ni menús sobrecargados.
- **Encadenamiento de respuestas y plantillas:** permite extraer valores de una respuesta (por ejemplo un token JWT) e inyectarlos automáticamente en peticiones posteriores.

### Matiz importante de licencia
El código fuente de Yaak es abierto bajo licencia MIT, pero sus **binarios oficiales precompilados son gratuitos para uso personal y proyectos open source**, mientras que el uso comercial en empresas requiere licencia de pago (salvo que compiles desde el código fuente). Conviene verificar este punto antes de adoptarlo en un entorno corporativo.

## 4. Insomnia: el clásico que se salvó con Scratch Pad

Durante años **Insomnia** fue la alternativa indiscutible a Postman por su interfaz limpia y su soporte temprano para GraphQL y gRPC. En 2023 generó una fuerte polémica en la comunidad al exigir cuentas en la nube para acceder a las colecciones locales; tras las críticas, Kong introdujo **Scratch Pad**, un modo estrictamente local que permite usar la aplicación sin crear cuenta.

### Cuándo sigue teniendo sentido
- Si tu equipo ya tiene flujos consolidados con especificaciones OpenAPI/Design Documents en Insomnia o depende de plugins específicos de su ecosistema.
- Si solo necesitas un cliente de escritorio clásico en modo *Scratch Pad* para pruebas puntuales en local.

Si empiezas desde cero y valoras el versionado en Git sin fricciones ni cambios de política de cuentas, hoy Bruno o Yaak suelen ofrecer un encaje más limpio.

## 5. Hurl y REST Client de VS Code: cuando el mejor cliente es texto plano

No todas las tareas necesitan una aplicación independiente. Para ingenieros backend, equipos de QA y flujos de integración continua, trabajar directamente con archivos de texto versionados ofrece ventajas difíciles de igualar.

### Hurl: pruebas HTTP reproducibles en terminal y CI/CD

**Hurl** está escrito en Rust sobre `libcurl` y ejecuta peticiones definidas en archivos `.hurl` que incluyen capturas de variables y aserciones declarativas sobre códigos HTTP, cabeceras, JSONPath o tiempos de respuesta:

```text title="tests/api/health-and-orders.hurl"
POST https://api.ejemplo.com/v1/auth/login
Content-Type: application/json
{
  "email": "{{user_email}}",
  "password": "{{user_password}}"
}
HTTP 200
[Captures]
token: jsonpath "$.accessToken"

GET https://api.ejemplo.com/v1/orders?limit=5
Authorization: Bearer {{token}}
HTTP 200
[Asserts]
header "Content-Type" contains "application/json"
jsonpath "$.items" count <= 5
duration < 800
```

Ejecutar toda una batería de pruebas en GitHub Actions se reduce a un único comando (`hurl --test tests/api/*.hurl`). Además, al inspeccionar con precisión los cuerpos JSON devueltos por tus endpoints, es mucho más sencillo detectar sobre-entrega de datos como explicamos en [cómo identificar campos innecesarios en contratos de API para reducir payloads](/posts/identificar-campos-innecesarios-contratos-api-reducir-payloads/).

### REST Client en VS Code (y archivos `.http` en JetBrains)

Si pasas todo el día dentro del editor, la extensión **REST Client** de VS Code (o el cliente HTTP integrado en IntelliJ IDEA / WebStorm) te permite crear archivos `.http` dentro del repositorio y disparar peticiones con un clic sobre `Send Request`:

```http title="requests/users.http"
@baseUrl = http://localhost:3000

### Listar usuarios activos
GET {{baseUrl}}/v1/users?status=active
Accept: application/json

### Crear usuario
POST {{baseUrl}}/v1/users
Content-Type: application/json
Authorization: Bearer {{$dotenv API_TOKEN}}

{
  "name": "Ana Torres",
  "role": "editor"
}
```

:::tip
Combina dos herramientas según el momento: usa **REST Client** o **Bruno** durante la exploración interactiva diaria y **Hurl** en tus pipelines de CI/CD para verificar contratos HTTP en cada despliegue sin depender de navegadores ni interfaces gráficas.
:::

## Guía de decisión rápida: cuál elegir según tu escenario

- **Trabajo en equipo con Git y cero nube de terceros:** elige **Bruno**. Tus colecciones viajan en el mismo repositorio que el código y cualquier persona que clone el proyecto puede ejecutarlas de inmediato.
- **Necesitas probar desde el navegador o montar un portal interno propio:** elige **Hoppscotch** (web o *self-hosted* con Docker).
- **Priorizas velocidad nativa, bajo consumo de RAM y soporte multiprotocolo (gRPC/WebSockets) en uso personal:** elige **Yaak**.
- **Quieres pruebas automatizadas en CI/CD con aserciones estrictas y cero GUI:** elige **Hurl**.
- **Solo pruebas endpoints esporádicos mientras escribes código en VS Code o JetBrains:** usa archivos **`.http`** directamente en tu editor.
- **Regla transversal de seguridad:** sea cual sea la herramienta que elijas, nunca subas tokens de producción, claves API ni contraseñas en texto claro a Git; sepáralos siempre en archivos `.env` ignorados o en el llavero del sistema operativo.
