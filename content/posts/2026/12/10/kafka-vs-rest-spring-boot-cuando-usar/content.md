Kafka no es un servidor donde despliegas una API. Tu aplicación sigue ejecutando el código que valida permisos, calcula resultados y escribe en la base. Kafka almacena y distribuye eventos. Puedes reemplazar algunas llamadas HTTP entre servicios por eventos sin reemplazar el servidor que ejecuta esos servicios.

## Qué despliegas y dónde corre tu código

Con Java 21 y Spring Boot puedes empaquetar la aplicación como un JAR ejecutable y correrla en un contenedor o una máquina. La aplicación puede exponer HTTP, producir eventos o consumirlos. También puedes separar la API del consumidor para que cada uno escale según su tráfico.

En Kafka configuras _topics_ y particiones. No se despliega código de negocio en un _topic_: un productor escribe registros y los consumidores los leen desde tus aplicaciones. Un grupo reparte particiones entre sus miembros; otro grupo puede leer el mismo evento con un propósito diferente, mientras se conserve dentro de la retención configurada.

| Necesidad                                                | Punto de partida                                         |
| -------------------------------------------------------- | -------------------------------------------------------- |
| Consultar el estado de un reporte                        | HTTP: `GET /reportes/{id}`                               |
| Validar permisos y responder inmediatamente              | HTTP; quien llamó necesita conocer el resultado.         |
| Generar un reporte sin mantener abierta la petición      | Trabajo asíncrono; Kafka es una opción, no un requisito. |
| Releer eventos por separado para analítica y operaciones | Kafka puede aportar grupos independientes y retención.   |

## Un ejemplo: pedir un reporte por REST y procesarlo con Kafka

1. El frontend llama a `POST /reportes` con los parámetros y una clave de idempotencia estable para ese intento lógico.
2. La API valida y guarda, en una sola transacción, el reporte en estado `PENDIENTE` y un evento `ReporteSolicitado` en una tabla de salida u _outbox_.
3. Tras confirmar la transacción, la API devuelve `202 Accepted`, el identificador y una URL de estado.
4. Un publicador envía a Kafka los eventos de la _outbox_. El consumidor genera el reporte y lo marca como `LISTO` o `FALLIDO`.
5. La interfaz consulta la URL de estado con pausas entre consultas y deja de hacerlo al llegar a un estado terminal o salir de la pantalla.

Este fragmento muestra el contrato HTTP. `aceptar` retorna después de confirmar en la base el reporte y la entrada de salida; la operación no termina dentro del controlador.

```java title="ReporteController.java"
@PostMapping("/reportes")
ResponseEntity<ReporteAceptado> crear(
    @RequestHeader("Idempotency-Key") String clave,
    @Valid @RequestBody CrearReporte solicitud
) {
    var reporte = reportes.aceptar(clave, solicitud);
    var estadoUrl = URI.create("/reportes/" + reporte.id());
    return ResponseEntity.accepted()
        .location(estadoUrl)
        .body(new ReporteAceptado(reporte.id(), estadoUrl));
}
```

Un [HTTP 202](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted) no significa «reporte generado» ni «publicado en Kafka». Significa que la solicitud fue aceptada para procesarla. En este diseño, la aceptación es durable porque ya está guardada. En pantalla, muestra «Solicitud recibida» y reserva «Reporte listo» para cuando el estado lo diga. Un 200 al consultar el estado solo confirma que la consulta respondió correctamente.

[Spring Kafka](https://docs.spring.io/spring-kafka/reference/kafka/sending-messages.html) ofrece `KafkaTemplate.send(...)`, que devuelve un `CompletableFuture`. El publicador debe comprobar su resultado antes de dar por enviado el evento. La confirmación del productor no significa que el consumidor haya terminado.

## Los dos duplicados que debes diseñar

El primero nace en **HTTP**. El backend guarda la solicitud, pero la respuesta se pierde y el navegador reintenta. Una clave estable, con unicidad dentro del ámbito del usuario o cliente, permite devolver el mismo reporte si los parámetros coinciden. Si reutilizan la clave con datos diferentes, devuelve un conflicto explícito en vez de crear otro reporte en silencio.

El segundo nace en **el procesamiento del evento**. El publicador puede enviarlo y caer antes de marcarlo como enviado. El consumidor puede guardar el resultado y caer antes de confirmar su posición de lectura. Para actualizaciones en una sola base, una opción es guardar el `eventId` con una restricción única dentro de la misma transacción que aplica el cambio. Una llamada a un proveedor externo no entra automáticamente en esa transacción: usa la clave de idempotencia del proveedor o diseña una reconciliación.

Si necesitas orden por reporte, normalmente usarás `reporteId` como clave para mantener sus eventos en una misma partición. No hay orden global del _topic_. Además, valida las transiciones: un evento tardío no debería devolver a `PENDIENTE` un reporte que ya terminó.

## Cuándo no añadir Kafka

Si solo hay un consumidor, el volumen es modesto y no necesitas relectura, compara primero con un trabajador que lea tareas de la base o con una cola que tu equipo ya opere. Kafka aporta valor cuando necesitas varios grupos, retención, relectura o particionar la carga. También añade decisiones sobre atrasos, reintentos y eventos defectuosos.

Antes de escoger infraestructura, escribe el contrato que verá el frontend: qué se acepta, cómo se consulta el estado y qué ocurre cuando hay reintentos. Si esas tres respuestas están claras, puedes decidir si Kafka resuelve un problema que en verdad tienes.
