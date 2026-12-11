Si el navegador muestra un HTTP 500, ya sabes que algún componente respondió con un error de servidor. Todavía no sabes cuál lo originó. En una arquitectura con un proxy, una API y un servicio, la misma pantalla puede aparecer cuando la API arroja una excepción, cuando traduce un 503 de una dependencia o cuando el proxy fabrica la respuesta sin haber alcanzado la aplicación.

Un mensaje genérico en la interfaz no se arregla haciendo ese mensaje más técnico. Lo útil es que quien investiga pueda pasar de **una solicitud concreta** a **la evidencia de cada salto**, sin entregar secretos ni depender de que todos los registros hayan sido muestreados.

## Tres identificadores, tres preguntas

| Identificador   | Qué identifica                                                                                               | Uso típico                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| ID de solicitud | Un intento HTTP, según el componente que lo emite. Dos saltos pueden tener IDs distintos.                    | Buscar ese intento en los logs de acceso o soporte.     |
| Trace ID        | El flujo causal registrado por el sistema de trazas. Los spans de una misma traza comparten el ID.           | Ver qué componentes participaron y en qué orden.        |
| ID de negocio   | Una entidad u operación del dominio, como un pedido ficticio. Puede vivir semanas y abarcar varios intentos. | Consultar el estado funcional, cuando se tiene permiso. |

El **span ID** identifica solo un paso de una traza: procesar la petición en la API, llamar al servicio o consultar un almacén. Ni un trace ID ni un ID de solicitud son credenciales. Tampoco conviene usar el ID de negocio como trace ID: dos reintentos del mismo pedido pueden necesitar trazas distintas, y un identificador de dominio puede revelar información que no debería salir de su sistema.

## Qué hace traceparent, y qué no

El estándar [W3C Trace Context](https://www.w3.org/TR/trace-context/) define cómo pasar contexto entre servicios. En la versión 00, `traceparent` tiene esta forma:

```text
00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
```

La primera parte es la versión. Después vienen el trace ID, el ID del span que envía el contexto y las banderas. El receptor crea su propio span enlazado al padre, por eso normalmente **conserva el trace ID pero cambia el span ID**. El bit de muestreo expresa una decisión de registro, no que el colector ya recibió la traza ni que la cadena se verá completa.

OpenTelemetry implementa la [propagación de contexto](https://opentelemetry.io/docs/concepts/context-propagation/) y permite instrumentar servidores y clientes HTTP. Extraer el encabezado al recibir una petición no basta: al llamar al siguiente servicio hay que inyectar el contexto activo, usando la instrumentación del cliente HTTP o el propagador configurado. Si se pierde al pasar a un trabajador asíncrono, revisa cómo lo transporta esa cola; un encabezado HTTP no cruza un mensaje por arte de magia.

## Diagnostica en orden: respuesta, borde, aplicación

1. **En el navegador**, abre Network y selecciona la petición que falla. Guarda hora con zona, método, ruta sin datos personales y código visible. Si hubo reintentos, registra cuál. Si existe un identificador de referencia en la respuesta, guárdalo; no copies todos los encabezados ni exportes un HAR sin revisar los secretos.
2. **En el borde**, busca por la referencia o, cuando no esté, por la ventana de tiempo, ruta y método. Compara el código enviado al navegador con el código recibido del destino cuando exista. Un borde con 500 y sin intento al destino apunta a un tramo diferente que un 500 recibido desde la API.
3. **En la API**, usa el trace ID del log o del campo de correlación ya configurado para consultar la traza. Busca primero el span de entrada y sigue el span cliente de la dependencia. Anota lo que observaste y lo que falta. Una traza sin span del servicio no prueba que no se llamó: puede faltar instrumentación, exportación, propagación o muestreo.
4. **En la dependencia**, confirma si vio la petición y qué devolvió. Revisa el orden y la relación padre-hijo además de las duraciones. Los relojes de varias máquinas no siempre coinciden; una cascada visual no sustituye la comprobación de IDs y códigos.

De acuerdo con las [convenciones HTTP de OpenTelemetry](https://opentelemetry.io/docs/specs/semconv/http/http-spans/), un span HTTP puede registrar método, código de respuesta y una plantilla de ruta como `/api/resumen/{id}`. Usa esa plantilla para agrupar métricas. No pongas un identificador distinto por petición en una etiqueta métrica: crece la cardinalidad y dificulta calcular proporciones. Las trazas o los logs con retención y acceso limitados son un sitio más apropiado para la correlación individual.

## Un ejercicio reproducible con una API ficticia

Monta dos servicios de ejemplo en tu entorno de pruebas: `api-demo` y `dependencia-demo`. El primero expone `GET /api/resumen`; el segundo atiende `GET /datos`. Instrumenta tanto el servidor HTTP de cada servicio como el cliente con el que la API llama a la dependencia. Exporta los spans a un colector de pruebas. Activa muestreo completo solo para este ejercicio de bajo volumen y confirma el receptor con una petición que funcione antes de provocar el fallo.

La dependencia puede devolver 503 de forma deliberada en un modo de prueba y la API puede mapearlo a 500 para mostrar el problema. Estos son resultados **esperados para la simulación**, no mediciones:

| Capa                              | Observación esperada                             | Qué demuestra                                                       |
| --------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| Navegador                         | `GET /api/resumen → 500`, referencia de soporte. | Qué vio el usuario, no la causa.                                    |
| `api-demo`, span servidor         | Respuesta 500.                                   | Qué devolvió la API.                                                |
| `api-demo`, span cliente          | Llamada a `/datos → 503`.                        | Qué recibió la API de su dependencia.                               |
| `dependencia-demo`, span servidor | Respuesta de prueba 503, en la misma traza.      | Qué tramo generó el primer código de error observable en este caso. |

Ejecuta dos peticiones al endpoint de prueba, una por modo. Puedes inspeccionar la referencia sin volcar los encabezados de autenticación; el siguiente comando supone que el demo es local, no requiere credenciales y devuelve `X-Request-Id`:

```bash
curl -sS -D - -o /dev/null http://localhost:8080/api/resumen |
  grep -Ei '^(HTTP/|X-Request-Id:)'
```

Abre la traza correspondiente desde el log estructurado de la API. Comprueba que los spans servidor y cliente comparten trace ID, que tienen span IDs diferentes y que los códigos coinciden con el ejercicio. Cambia una sola condición: haz que la API capture la llamada y falle **antes** de enviarla. Ahora no debería haber span servidor de la dependencia. La diferencia es útil precisamente porque ambos escenarios pueden devolver 500 al navegador.

Si existe un proxy delante de la API, agrega un tercer ejercicio: una petición que termine en el borde. Verifica su log de acceso antes de buscar la excepción en la aplicación. No todos los incidentes necesitan el mismo punto de entrada para el diagnóstico.

## Límites que conviene resolver antes de producción

**CORS no equivale a traceparent.** Si el frontend y la API están en orígenes distintos y JavaScript envía `traceparent`, ese encabezado no está en la lista segura de CORS: puede requerir una solicitud previa y autorización del origen y encabezado. Si además quieres leer `X-Request-Id` desde JavaScript, exponlo de forma explícita con `Access-Control-Expose-Headers` en esa respuesta. Son dos operaciones distintas según [Fetch](https://fetch.spec.whatwg.org/#http-cors-protocol). Restringe orígenes y evita cambiar CORS solo para que el navegador propague trazas si con instrumentar desde el borde es suficiente.

**La entrada pública no es una frontera de confianza.** Valida el formato mediante el propagador. Un cliente puede fabricar IDs y banderas, por lo que no deben controlar autorización, acceso al buscador de trazas ni de forma irrestricta el volumen de telemetría. Según la política del servicio, puedes iniciar una traza nueva al cruzar una frontera externa. Si haces eso, no esperes un trace ID igual en ambos lados; conserva la referencia de soporte permitida para seguir el salto.

**No conviertas el contexto en un canal de datos.** No añadas correos, tokens, cuentas, IPs completas o cuerpos al baggage ni a los atributos por defecto. Baggage puede propagarse fuera del proceso e incluso a otros servicios. Revisa la lista permitida de atributos y destinos de exportación, tanto en la app como en el colector. Devuelve al usuario un mensaje útil y una referencia opaca, no el stack trace ni un enlace a herramientas internas.

Finalmente, planifica qué hacer cuando no haya traza. Los logs de acceso mínimos y las métricas de errores por ruta pueden seguir indicando que el problema existe aunque no se haya conservado ese intento. Para empezar, instrumentar desde el borde y correlacionar la API con su dependencia suele ser menos costoso que añadir trazas completas al navegador. Añade ese primer tramo de experiencia de cliente más adelante si necesitas medir lo que ocurre antes de la petición o identificar errores que ni siquiera llegan al servidor.

Si tu aplicación usa Workers, la guía sobre [Cloudflare Workers Logs y el plan gratuito](/posts/cloudflare-workers-logs-gratis-2026/) explica cómo distinguir métricas, historial y logs en vivo cuando el presupuesto de retención es limitado.
