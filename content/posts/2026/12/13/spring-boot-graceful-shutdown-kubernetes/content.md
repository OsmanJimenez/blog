Si un despliegue de Spring Boot corta solicitudes activas, aumentar `terminationGracePeriodSeconds` a ciegas no te dice qué estás arreglando. Hay tres relojes: el del balanceador dejando de usar la instancia vieja, el de Spring terminando las solicitudes en curso y el del kubelet dando por vencido el período del pod. Si una solicitud entra cuando el servidor ya dejó de aceptar tráfico, verás un fallo de conexión aunque el proceso se apague «ordenadamente». Si ya estaba dentro y su ejecución supera el límite, el cliente también puede perder la respuesta.

El caso de esta guía es una API stateless con al menos dos réplicas y una operación HTTP que normalmente tarda unos segundos. No daremos un número universal para todos los clústeres. La meta es obtener dos evidencias distintas en un entorno de prueba: una petición ya admitida llegó hasta el final y las nuevas dejaron de elegir el pod que estaba cerrando. Un estado verde en el rollout no basta para demostrar ninguna de las dos.

## La apertura y el cierre no son simétricos

Para abrir, un pod puede tener proceso en ejecución y seguir sin estar listo: el servidor todavía no terminó de cargar o el código que inicializa el servicio no completó su tarea. Para cerrar, puedes tener proceso en ejecución y al mismo tiempo querer retirarlo de la rotación. Ahí sirve distinguir `readiness` de `liveness`. La primera responde si debería participar del tráfico; la segunda, si conviene reiniciarlo porque ya no va a recuperarse sin ayuda.

[Spring Boot Actuator](https://docs.spring.io/spring-boot/3.5/reference/actuator/endpoints.html) integra los estados de disponibilidad con grupos de salud separados. Durante el cierre gradual la aplicación pasa a rechazar tráfico nuevo y el servidor puede completar el que ya aceptó dentro de su ventana. El mecanismo exacto de rechazo depende del servidor integrado, no prometas un código HTTP específico en todos los casos. También importa dónde sirve la sonda: un puerto administrativo separado puede estar sano aunque el servidor HTTP que atiende peticiones no lo esté. Exponer solo las rutas adicionales de sondas en el puerto principal evita que la verificación observe un servidor diferente sin abrir todo Actuator.

```yaml title="application.yml"
server:
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 20s
management:
  endpoint:
    health:
      probes:
        enabled: true
        add-additional-paths: true
```

Con Actuator instalado, las rutas adicionales son `/livez` y `/readyz` en el puerto principal. Ajusta las rutas si personalizaste bases o configuraciones de salud y comprueba que la sonda pueda llegar sin publicar respuestas sensibles. La política de 20 segundos de este ejemplo es **por fase** del ciclo de vida de Spring y no el tiempo total del proceso. Si añades más componentes con `SmartLifecycle`, el cierre completo puede atravesar varias fases. Consulta el [manual de cierre de Spring Boot 3.5](https://docs.spring.io/spring-boot/3.5/reference/web/graceful-shutdown.html) para tu servidor y prueba el proceso real con la misma imagen que despliegas.

## Ordena el presupuesto en Kubernetes

El kubelet comienza el cierre dentro del período de gracia y ejecuta `preStop` si está configurado antes de mandar la señal de terminación al contenedor. El tiempo del hook ya consume ese presupuesto. Mientras tanto, el plano de control empieza a reflejar la terminación en los EndpointSlices. Un endpoint que termina no permanece `ready` para selección normal; algunos consumidores que implementan drenaje usan además `serving`. La actualización del plano de control y la retirada visible en tu ingress o servicio tienen una latencia que conviene medir. No hay un contrato de «todos los proxies fueron notificados antes de `SIGTERM`».

Esta es la parte relevante de un Deployment; los selectores y las imágenes deben venir del manifiesto de tu aplicación. El nombre del puerto se declara en los dos controles que lo consumen:

```yaml
spec:
  replicas: 2
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  template:
    spec:
      terminationGracePeriodSeconds: 40
      containers:
        - name: api
          image: ejemplo.invalid/api:prueba
          ports:
            - name: http
              containerPort: 8080
          readinessProbe:
            httpGet: { path: /readyz, port: http }
            periodSeconds: 2
          livenessProbe:
            httpGet: { path: /livez, port: http }
            periodSeconds: 10
```

Los 40 segundos son un presupuesto de prueba para una aplicación simple, no una recomendación de producción. Si agregas un `preStop` de 8 segundos para dar tiempo a la propagación, no obtienes ocho segundos extra. Quedan, en términos de diseño, 32 segundos del presupuesto original para las fases posteriores, no 40. Reserva margen para desmontar recursos y para la variación observada. Y si el contenedor tiene un shell que arranca Java como hijo sin reenviar señales, tu presupuesto teórico puede no usarse nunca: usa una forma de arranque que entregue la señal al proceso de la aplicación, como `ENTRYPOINT` en forma exec.

No comenzaría añadiendo una pausa fija. Si la infraestructura puede retirar el endpoint al empezar la terminación y las solicitudes aceptadas se drenan sin fallos, el hook alarga el rollout sin aportar. Si observas una cola de solicitudes nuevas aún encaminadas por un proxy antiguo, identifica ese consumidor y verifica su política de conexiones persistentes. Un `preStop` corto y medido puede cubrir una ventana de propagación, pero no corrige todos los comportamientos de un balanceador ni garantiza nada por sí solo. La [terminación de pods](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/) y la [documentación de EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) dan los estados que debes correlacionar.

## Comprueba primero el cierre local, luego la ruta completa

En una imagen de laboratorio, crea una operación sintética que anuncie al log cuando **admite** la solicitud, espere un intervalo controlado de manera acotada y devuelva un identificador. No dejes un endpoint lento de diagnóstico disponible al público. Si la prueba depende de contar segundos desde que lanzaste `curl`, puedes enviar la señal antes de que la aplicación admita la petición. Usa el marcador de admisión como barrera.

En la prueba local, inicia el proceso Java, realiza una petición larga, espera ese marcador y envía `SIGTERM`. Observa si la primera petición recibió la respuesta, si una nueva se admite y qué registra el cierre. Deberías probar dos duraciones, una por debajo del límite de la fase y otra por encima, con el timeout del cliente suficientemente alto para que no sea el primero en cancelar. Esta guía describe un procedimiento de prueba; no presenta resultados medidos en Spring ni en un clúster.

Después monta dos réplicas en un namespace desechable. Envía tráfico por el Service y, si existe, repite por el ingress real que usarán los clientes. Identifica en logs qué pod atendió cada intento. Conserva los registros del cambio de EndpointSlices y de inicio de terminación; las marcas del clúster y del cliente deben poder correlacionarse. En un despliegue de prueba con bajo tráfico, lanza de manera controlada una sola petición larga hacia la réplica que se va a retirar, y peticiones cortas a través de la ruta normal. Si seleccionas un pod para la larga mediante acceso directo, indícalo: esa petición verifica drenaje del servidor, las cortas verifican el enrutamiento.

| Patrón observado | Primera comprobación |
|---|---|
| La larga falla antes de que el servidor termine la fase. | Compara los timeouts de cliente e ingress y si el pod realmente recibió la señal. |
| La larga completa, pero las nuevas aún llegan al pod viejo. | Compara cuándo cambió su endpoint con cuándo el proxy dejó de seleccionar esa réplica. |
| También falla fuera de un rollout. | Separa el problema de cierre de una indisponibilidad común, saturación o reinicio por sondas. |
| El proceso sigue vivo hasta que el pod es terminado a la fuerza. | Verifica entrega de señal, fases que esperan y tiempo consumido por `preStop`. |

Si necesitas correlacionar eventos de varias capas, ayuda un identificador por petición y un registro del pod que la atendió. La [guía de trazas desde navegador hasta servicio](/posts/rastrear-http-500-opentelemetry-traceparent/) explica cómo conservar esa relación sin atribuir automáticamente cada error al componente que lo devolvió. En esta prueba, guardar conteos sin la línea de tiempo perdería la diferencia entre «nunca admitida» y «admitida e interrumpida».

Para distinguir timeout de cliente y cierre del servidor, no hagas todos los intentos a través de conexiones diferentes. En una segunda pasada, reutiliza una conexión persistente y compara con un cliente que abre conexiones nuevas. Una prueba que abre siempre un socket fresco puede no revelar cómo reacciona tu ingress al retirar un backend mientras todavía existen conexiones de aplicación. Registra el código recibido y si la petición se admitió, no solo el contador global de 5xx. Si ves un reset sin respuesta, no extrapoles automáticamente que no se aplicó ninguna escritura.

Antes de copiar el YAML, comprueba también cómo se inicia el workload. Si arranca lentamente y la sonda de vida provoca reinicios antes de estar disponible, la corrección pertenece al inicio: una `startupProbe` puede evitar que liveness empiece a evaluar antes de tiempo. Si sabes que todos los pods comparten una base externa, meter automáticamente esa dependencia en liveness puede provocar que se reinicien juntos al fallar la base. Para la readiness, añadir dependencias es una decisión operacional: si todas las réplicas dejan de estar listas a la vez, quizá el ingress entregue un error distinto del manejo explícito que habrías preferido en tu API. Documenta qué significa cada estado para ese servicio.

Lo que merece quedar en el runbook son valores y límites reales: tiempo máximo admitido por la API, tiempos de espera de cliente y proxy, comportamiento al cerrar y duración efectiva de la terminación. Repite al actualizar el servidor integrado o mover el ingress. Si la prueba solo se ejecutó por port-forward, no la presentes como evidencia del borde público.

## Qué no debería aguantar un HTTP largo

Si una operación puede tardar minutos, hacer que cada rollout espere todo ese tiempo es un compromiso de capacidad y recuperación. En algunos servicios es mejor responder con un ID de trabajo duradero y ofrecer un endpoint de estado. Cuando el cliente ya envió un cambio y pierde la respuesta por un cierre, puede no saber si el servidor aplicó el efecto. Diseña cómo verificarlo o cómo reintentar sin repetirlo; subir tiempos no soluciona la ambigüedad de efectos dobles.

WebSockets, SSE y consumidores de mensajería tienen cierres propios. Para un stream que no termina por sí solo, necesitas decidir si el cliente puede reconectar y continuar desde la última posición; para un consumidor de cola, detener la admisión y confirmar efectos o devolver trabajos no coincide necesariamente con el cierre del socket HTTP. Compruébalos como protocolos diferentes, aunque vivan en el mismo proceso.

Si la evidencia muestra que el hook, la retirada del endpoint y Spring caben en la ventana sin errores para tus solicitudes reales, el cambio es justificable. Si no, verifica cuál de los relojes vence primero. La señal que permite mejorar el despliegue no es «el pod tardó más en morir»: es que las solicitudes en curso completaron, las nuevas fueron atendidas por otro pod y el cierre no necesitó una terminación forzada.
