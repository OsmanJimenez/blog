Si una guía aún habla de 200.000 eventos diarios y tres días de retención, está describiendo el esquema anterior. Desde el 1 de diciembre de 2026, Workers Logs forma parte del modelo de Cloudflare Observability: en Free incluye **0,5 GB diarios de ingestión por cuenta y siete días de retención**. Ahora importa cuánto pesa cada evento y qué otros servicios consumen la misma cuota.

## Qué comparte la cuenta gratuita

| Concepto              | Observability Free                                                             |
| --------------------- | ------------------------------------------------------------------------------ |
| Ingestión             | 0,5 GB por día y por cuenta, no por Worker.                                    |
| Retención             | Siete días para los datos que entraron.                                        |
| Cálculo               | Tamaño sin comprimir, incluidos los atributos del evento.                      |
| Al alcanzar el límite | Se dejan de recibir datos nuevos hasta las 00:00 UTC (7:00 p. m. en Colombia). |

Según los [precios oficiales](https://developers.cloudflare.com/observability/pricing/), el límite se comparte entre los conjuntos incluidos, como logs y trazas de Workers, logs de Containers y de AI Gateway. Una aplicación que empieza a registrar demasiado puede dejar a las otras sin historial nuevo. Free no tiene ingestión adicional. Alcanzar la cuota no borra lo ya conservado ni significa que el Worker haya dejado de servir solicitudes. Tampoco es la tarifa del producto separado Log Explorer (Legacy).

## Elige la herramienta según la pregunta

### ¿Cuándo y cuánto aumentaron los errores?

Abre las [métricas del Worker](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) y compara dos ventanas con tráfico similar: antes y después del cambio. No leas el número de errores en solitario: 100 errores con 1.000 solicitudes y 100 con 100.000 no cuentan la misma historia. Revisa también los estados de invocación y el tiempo de CPU. La espera de red puede elevar la duración de una solicitud sin consumir CPU en la misma proporción.

Si necesitas consultar estas señales desde un tablero propio, Cloudflare documenta [el acceso mediante GraphQL](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/). No necesitas almacenar un evento por solicitud solo para tener una curva de tráfico.

### ¿Qué ocurrió en una invocación concreta?

Busca en [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) dentro de una ventana acotada. Filtra por Worker y, si está disponible, por versión. Cuando encuentres la invocación, el identificador de solicitud de los metadatos te ayuda a reunir los eventos que quedaron almacenados. Una consulta vacía no demuestra que todo salió bien: comprueba la ventana, los filtros, el muestreo y el uso de la cuota.

### ¿Puedo reproducir el fallo ahora?

Ejecuta [`npx wrangler tail`](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) contra el Worker desplegado desde el proyecto adecuado y repite la solicitud. El flujo en directo sirve para probar mientras ocurre, no para reconstruir el fallo de ayer. Con tráfico alto puede haber muestreo. En producción, mantén la prueba acotada y no incluyas credenciales ni datos de usuarios para reproducirla.

## Cómo bajar el volumen sin perder la pista

Empieza por el contenido. Una línea estructurada con nombre del evento, categoría de error y ruta normalizada es más fácil de filtrar que un objeto entero. No registres cabeceras de autorización, tokens, cuerpos de solicitudes ni datos personales. Si un atributo no te ayuda a decidir nada ante un incidente, no lo incluyas por costumbre.

En un servicio con peticiones repetitivas, puedes evaluar el muestreo de inicio de invocación. Ejemplo ilustrativo, no una receta para producción:

```toml title="wrangler.toml"
[observability]
enabled = true
head_sampling_rate = 0.1
```

El valor selecciona aproximadamente el 10 % de las invocaciones. Antes de aplicarlo, comprueba en pruebas qué diagnóstico dejarías de poder hacer. Un fallo raro también puede quedar fuera de la muestra. No uses el recuento de líneas conservadas como la cifra real de errores.

Cloudflare también describe cómo apagar los registros automáticos de invocación por separado. No desactives esos registros y reduzcas drásticamente el muestreo en la misma revisión: si después te falta contexto, no sabrás qué decisión lo eliminó. Cambia una cosa, reproduce un fallo representativo y comprueba qué información sigue disponible.

## Una estimación antes de desplegar

Supón 80.000 solicitudes diarias, dos eventos almacenados por solicitud y 1.800 bytes de media por evento, con atributos incluidos. Eso daría **288 MB al día**, sin contar los demás conjuntos de datos. Si el tamaño medio se duplica, la estimación sube a **576 MB** con el mismo tráfico. Es un escenario ilustrativo, no un benchmark ni la factura de una cuenta real.

Contrasta la estimación con **Billable Usage**. Compara un día normal y uno con despliegues o picos de tráfico. Si hay varias apps por cuenta, identifica cuál aporta la mayor parte de la telemetría antes de ajustar todas. Reserva margen para incidentes: en el peor momento no te conviene descubrir que el historial dejó de crecer horas antes.

Si solo puedes hacer un cambio, establece qué mirar primero según la pregunta: **métricas para medir el impacto, historial para explicar casos guardados y logs en directo para reproducir un fallo activo**. Cada fuente responde algo distinto y evita que el diagnóstico dependa de guardar cada petición.
