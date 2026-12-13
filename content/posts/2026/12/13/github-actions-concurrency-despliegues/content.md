Dos ejecuciones de GitHub Actions pueden construir sin conflicto y, sin embargo, publicar en el mismo destino en el orden equivocado. La solución no siempre es cancelar una de ellas: depende de si necesitas publicar solo el estado vigente, conservar varios cambios en espera o proteger una operación que ya empezó a mutar producción. `concurrency` controla la entrada a un grupo; no revierte lo que hizo una ejecución cancelada ni verifica cuál revisión terminó efectivamente en el sitio.

Imagina tres cambios A, B y C para un portal estático cuyo proveedor acepta artefactos completos. La versión C puede representar también las correcciones de A y B si procede de la historia lineal de la rama de release. No ocurre lo mismo con tres operaciones imperativas independientes que deben ejecutarse una vez y en orden. Diseña el grupo según el destino y el tipo de artefacto, no según cuántos workflows aparezcan en el repositorio.

## Hay dos cancelaciones distintas

Según la [documentación de concurrencia de GitHub](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency), con el modo por defecto solo se ejecuta un elemento a la vez y puede esperar otro en el grupo. Si llega una ejecución mientras una anterior sigue pendiente, la nueva sustituye a la que esperaba. Esto puede pasar aunque hayas escrito `cancel-in-progress: false`: esa opción protege lo que ya se ejecuta, no conserva todas las pendientes.

| Política | Ejecución activa | Pendientes | Dónde encaja |
| --- | --- | --- | --- |
| `queue: single`, sin cancelar activas | Puede terminar | Solo una; una nueva sustituye a la pendiente | Artefactos completos, publicación en curso no interrumpible |
| `queue: single`, con `cancel-in-progress: true` | Puede cancelarse | Solo una pendiente | Validaciones o previews desechables sin efectos que deban conservarse |
| `queue: max` | No se combina con cancelar la activa | Hasta 100 pendientes según GitHub; los adicionales se cancelan si se llena | Transiciones que requieren esperar sin descartar por defecto |

No confundas el orden de llegada al grupo con el orden de los pushes. La [referencia de sintaxis](https://docs.github.com/es/actions/reference/workflows-and-actions/workflow-syntax#concurrency) distingue ese detalle: para la cola cuentan las llegadas a la espera. Si un job llega al grupo después de compilar y otro build termina antes, el más nuevo puede llegar primero. Ni el orden de despacho ni el orden de commits en Git constituyen una garantía de despliegue. Si dependes de que B suceda siempre a A, usa una verificación de estado y un mecanismo que controle la secuencia de cambios realmente aplicados.

## Agrupa por el recurso que quieres proteger

Para una CI de PR que solo necesita el último resultado de esa revisión, puedes cancelar el trabajo obsoleto. Este fragmento supone que el mismo workflow se dispara por `pull_request` y también puede tener otros eventos:

```yaml
concurrency:
  group: ${{ github.workflow }}-pr-${{ github.event.pull_request.number || github.run_id }}
  cancel-in-progress: true
```

El número identifica el PR; el fallback único evita agrupar por accidente todos los eventos que no tienen PR. Si quieres cancelar también CI de pushes por rama, crea una regla explícita para ese caso en vez de asumir que el fallback hace eso. El grupo se compara sin distinguir mayúsculas. Si otros workflows comparten un grupo, revisa que esa colisión sea intencional.

Para proteger el destino de producción normalmente interesa lo contrario: que todos sus escritores cooperantes se identifiquen con la misma clave, incluso si un push y un despacho manual vienen de workflows distintos. Usa el grupo en el job que muta el destino si quieres que compilaciones independientes sigan en paralelo:

```yaml
jobs:
  # Recorre el job de build definido en este mismo workflow antes de desplegar.
  publish:
    needs: build
    runs-on: ubuntu-latest
    environment: production
    concurrency:
      group: portal-production
      cancel-in-progress: false
    steps:
      - name: Marcador de ejemplo
        run: echo "Validar un artefacto y publicar aquí"
```

No es un workflow completo. El grupo cubre el repositorio, no un bucket que también modifican otros repositorios o usuarios. Si los escritores no comparten el mismo sistema de coordinación, mueve la comprobación al propio destino o usa un servicio de despliegue con una exclusión adecuada. `environment` puede añadir reglas de protección, pero no conviertas ese nombre en sinónimo del grupo. La [documentación de despliegues](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments) distingue ambos controles.

## Evitar que un build lento publique una revisión vieja

El posible fallo es concreto: A tarda seis minutos construyendo, B tarda uno y se publica antes. Cuando A por fin llega al grupo, B ya salió y no hay contención. Sin una condición adicional, A puede quedar vivo después de B. La exclusión mutua solo sabe que hay un escritor simultáneo, no que su artefacto es el deseado.

Si el contrato es publicar solo el último estado autorizado, verifica **dentro del tramo de publicación** si el artefacto corresponde a la revisión permitida. Por ejemplo, compara el SHA que quedó registrado al construirlo con el SHA seleccionado por el proceso de releases. Si usas la punta de una rama, deja aparte el rollback autorizado a una revisión anterior: no lo confundas con un build viejo que se adelantó solo. Si aparecen otras escrituras entre esa comprobación y la publicación, el destino necesita su propio control condicional, no una segunda lectura del mismo SHA.

Asocia el artefacto a una versión inmutable y comprueba qué quedó servido. En un sitio completo es posible desplegar una versión y conmutar qué puntero está activo si el proveedor lo permite. En un proveedor que sube archivos sueltos, una cancelación a mitad de la subida puede mezclar versiones. Cancelar 20 segundos antes no deshace los archivos que ya se modificaron. Protege esa operación crítica y conserva una forma de identificar y recuperar la última versión pública. La [guía sobre Cloudflare y GitHub Pages](/posts/cloudflare-vs-github-pages-desplegar-proyectos-independientes/) ayuda a separar esa pregunta del mero lugar donde ejecutas la compilación.

## Cómo probar la política sin usar producción

En un repositorio desechable agrega un workflow manual con un job que imprima un identificador de entrada y espere un intervalo corto con un timer de shell. No le des credenciales de publicación. Mantén A activa, verifica que B entró en espera y solo entonces dispara C. Con `queue: single`, observa qué pasa con B mientras A sigue viva. Repite con `cancel-in-progress: true` y anota por separado el destino de A. Para ensayar `queue: max`, quita la cancelación activa y repite. Este es un procedimiento propuesto con base en las reglas de GitHub; no ejecutamos ese workflow en un repositorio remoto para este artículo.

Si haces el ensayo solo variando la hora de los despachos, quizá todos entren tan rápido que no puedas distinguir quién tuvo el grupo. La evidencia son los estados de espera, los identificadores de las corridas y el orden observado al entrar en la fase protegida. Un segundo test útil coloca dos builds de tiempos controlados antes del tramo final. Si el antiguo llega último, comprueba si el control de obsolescencia evita que se publique. Ninguna de esas pruebas necesita tocar el entorno real.

En una migración, empieza inventariando quién escribe. Incluye ejecuciones manuales legítimas, procesos de rollback y actualizaciones automáticas. Después escoge si deben publicar todas las versiones admitidas o solo la vigente, y decide qué resultado deseas si la cola está llena. Un repunte de corridas canceladas puede ser el comportamiento esperado en CI de PR; en despliegues que debían conservarse, sería una señal operativa. Cuenta esos estados por tipo de flujo, no los metas en el mismo indicador de estabilidad.

En un proveedor con rollback explícito, incluye ese camino en la prueba de coexistencia. Un rollback puede apuntar a un artefacto antiguo por decisión humana y debe ganar frente a un despliegue automático obsoleto. Una forma de representarlo es que el proceso de releases seleccione una revisión deseada y registre el identificador de selección; la ejecución compara su revisión y ese identificador justo antes de promover. Un rollback no necesita volver a compilar el código antiguo si el artefacto inmutable todavía está disponible. Eso reduce el tiempo de recuperación y evita reconstruir con dependencias distintas sin querer.

Para ver si el grupo ayuda o está escondiendo saturación, mide tiempo de espera y duración de la fase protegida por separado. Si cada publicación tarda un minuto pero los builds están reteniendo el grupo durante diez, poner el grupo en el job final puede liberar trabajo de preparación sin aceptar dos escritores. Si el destino necesita una ventana de seguridad durante toda la operación, el recorte es incorrecto: la decisión depende de qué recurso se modifica en cada paso. Haz explícito el punto en que comienza el riesgo de escritura y el punto en que el resultado se considera público.

También importa quién puede volver a ejecutar un job. Un rerun legítimo de una revisión antigua conserva un propósito de diagnóstico, pero no debería cambiar qué versión está en vivo salvo que el flujo lo pida. Separa «reintentar pruebas» de «promover artefacto» en los controles visibles para la persona que opera el servicio. Cuando la misma acción mezcla ambos, el incentivo operativo es darle clic a lo primero que desbloquee los checks, sin una buena señal de si está iniciando una publicación. Esta separación sigue sirviendo aunque no uses `queue: max`.

El plan de verificación necesita una referencia afuera de Actions. Haz que el entorno de prueba exponga el identificador del artefacto servido, por ejemplo en un manifiesto de versión sin información privada. Compara ese valor al finalizar cada ejecución: ver un job verde no prueba que el balanceador, la CDN o el puntero de release ya estén sirviendo los mismos bytes. Si el entorno está distribuido, prueba también una segunda lectura tras la ventana de propagación conocida y registra cuándo se estabiliza. Haz lo mismo al ejecutar un rollback. Un operador debería poder responder en cualquier momento qué revisión se pretendía dejar activa, cuál recibió el proveedor y cuál pudo consultar un cliente, sin deducirlo del orden de la pantalla de Actions.

Hay trabajos que no deberían depender de un listado de ejecuciones pendientes como única garantía. Migraciones no idempotentes o actualizaciones obligatorias requieren un registro duradero de lo que ya se aplicó, una manera de recuperar pendientes y una comprobación del estado antes de repetir. Incluso una cola de cien elementos tiene límite y no convierte al runner en una transacción. El caso útil de `concurrency` es más acotado: coordinar cuándo se entra a una fase, sin asumir por ello que la transición que ocurre dentro es ordenada, reversible o única.
