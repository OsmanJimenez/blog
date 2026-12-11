Un agente puede anunciar «ya quedó» mientras el navegador devuelve el foco al inicio de la página cada vez que cierras un diálogo. Otro puede corregirlo, pero tardar más de lo que te tomaría arreglarlo y revisar el cambio a mano. Si quieres comparar dos agentes de código, dales el mismo fallo, el mismo punto de partida y una forma independiente de comprobar lo que entregaron.

Este ejercicio usa un catálogo ficticio y Playwright como verificador. No necesitas acceso a repositorios de trabajo. Tampoco vas a obtener un ranking universal: sí puedes ver qué configuración entrega un parche que se puede aceptar sin rehacerlo.

## El fallo: el foco debe volver al control que abrió el diálogo

Prepara una página con dos botones, «Detalles de Café Sierra» y «Detalles de Té Andino», y un solo elemento nativo `<dialog>`. Cada activador carga el nombre de su producto y abre el diálogo con `showModal()`. Dentro están el encabezado, referenciado por `aria-labelledby`, y un botón «Cerrar». En el fixture defectuoso, un manejador del evento `close` siempre enfoca el primer botón: Café funciona, pero abrir Té y cerrar devuelve el foco al control equivocado. El defecto es deliberado; no reconstruyas a propósito problemas de una aplicación privada.

Dales el mismo contrato, sin sugerir el mecanismo:

> Cuando un diálogo se cierre con Escape o con su botón «Cerrar», el foco debe volver al control que lo abrió si todavía existe. Si se quitó ese control, el foco debe ir al botón «Volver al catálogo». Conserva los nombres accesibles y verifica que funcione con teclado. No cambies las pruebas existentes.

Una solución puede aprovechar el comportamiento nativo y añadir un caso de recuperación cuando desaparece el activador. Otra puede capturar el activador explícitamente y restaurarlo con un único manejador. El verificador no necesita saber cuál eligió el agente. Lo importante es que compruebe el foco real, no que el código llame a `focus()` en algún lugar.

## Congela el entorno antes de pasar el prompt

Fija un SHA del fixture, las versiones de Node y Playwright, el lockfile y la revisión del navegador. Deja los datos de la API en archivos locales e instala las dependencias desde el lockfile antes de empezar a medir. Asegúrate de que ambos agentes tengan las herramientas necesarias para arrancar la app y ejecutar las pruebas; no les des acceso a datos o cuentas de trabajo. Si estás comparando productos tal como vienen configurados, registra modelo, herramientas, permisos y configuración de cada uno. Si intentas comparar únicamente el entorno que orquesta al mismo modelo, conserva también modelo y parámetros donde sea posible. Son dos preguntas distintas.

Para una comparación manual, puedes partir de dos [worktrees separados de Git](https://git-scm.com/docs/git-worktree). En un clon desechable del fixture, el comando `git worktree add --detach` permite abrir dos carpetas desde el mismo commit sin mover tu rama:

```bash
BASE=$(git rev-parse HEAD)
git worktree add --detach ../catalogo-a "$BASE"
git worktree add --detach ../catalogo-b "$BASE"
```

Esto separa los archivos de trabajo, no aísla procesos, credenciales ni todo el estado de Git. Si das acceso de escritura a procesos simultáneos, usa clones desechables o contenedores independientes y no montes la carpeta del evaluador. Arranca cada servidor en un puerto distinto o ejecuta en serie con el mismo puerto. Usa una sesión nueva en cada intento y no le muestres a un agente el parche del otro.

## Reproduce el fallo con teclado, sin esperas arbitrarias

El fixture configura `baseURL` para su servidor local. La prueba visible usa el segundo activador porque el primero ocultaría el fallo, y verifica que la acción pueda completarse con teclado. Pulsar Enter con el botón previamente enfocado conserva el gesto que interesa; un clic de ratón no cubre ese recorrido.

```ts
import { expect, test } from '@playwright/test';

test('Escape devuelve el foco al botón que abrió el detalle', async ({ page }) => {
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'Detalles de Té Andino' });
  const dialog = page.getByRole('dialog', { name: 'Té Andino' });

  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cerrar' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
```

Configura el botón «Cerrar» con `autofocus` en el fixture para que el primer foco esperado sea explícito. El contrato de cierre no se cumple si el diálogo desaparece pero el siguiente Tab comienza de nuevo al principio de la página. `toBeFocused()` consulta el elemento enfocado y reintenta la aserción hasta el plazo configurado, de modo que no tienes que adivinar cuánto esperar. No introduzcas un `sleep` para compensar una animación. Comprueba primero que la versión deliberadamente rota falla en la última aserción y que una corrección de referencia pasa. El ejemplo es una propuesta reproducible, no un resultado del ensayo.

## Evalúa con el mismo verificador, fuera del alcance del parche

Una prueba visible permite trabajar sin adivinar criterios. Añade casos de evaluación derivados del mismo contrato, pero ejecútalos desde un directorio separado sobre una copia limpia que reciba el parche. No hace falta esconder lo que esperas: se conoce el comportamiento exigido, no la combinación de datos con que se verificará. Copia también los archivos nuevos pertinentes y registra el diff contra el SHA, no solo la salida de `git diff`, que por sí sola no incluye archivos no rastreados.

| Caso de evaluación | Qué comprueba |
| --- | --- |
| Se cierra mediante «Cerrar» en lugar de Escape | El arreglo no queda en un manejador hecho solo para una tecla. |
| Se abre Café, se cierra, luego se abre y cierra Té en la misma sesión | Restaurar el último activador no depende de una variable obsoleta. |
| Se retira el activador antes del cierre en el fixture | El botón «Volver al catálogo» recibe el foco de respaldo. |
| El cuadro se vuelve a abrir con teclado | El botón conserva un nombre accesible y se puede activar otra vez. |

Para el caso del activador eliminado, monta dos variantes de la misma página: una normal y otra en la que un control de prueba retira del DOM el disparador después de la apertura. Ese caso comprueba el orden de foco ante cambios dinámicos; no presupone una implementación particular. Conserva un contexto nuevo por prueba y localizadores por rol, no por clases CSS. La documentación de Playwright explica tanto el [aislamiento entre pruebas](https://playwright.dev/docs/browser-contexts) como las [aserciones que vuelven a consultar el DOM](https://playwright.dev/docs/test-assertions). Ejecuta el verificador sin reintentos automáticos de caso: si algo es inestable, guarda los artefactos y corrige el verificador en lugar de contabilizar un fallo como éxito porque pasó en el siguiente intento.

## Mide el costo de obtener un parche aceptable

Define un límite fijo, por ejemplo 15 minutos por intento, y una regla para las intervenciones: idealmente ninguna; si el agente hace una pregunta permitida, anota la respuesta, notifícala por igual y repite desde la base cuando cambie el contrato. Alterna el orden A–B, B–A y repite de tres a cinco veces por configuración para detectar resultados muy volátiles. Tres intentos no son evidencia para una generalización estadística: sirven para decidir si vale la pena ampliar el ensayo.

Registra estas métricas antes de mirar quién gana:

- **Éxito estricto:** pasa la reproducción visible, los casos adicionales y la compilación. Un timeout o parche que no aplica no es éxito; clasifícalo por separado para saber por qué falló.
- **Tiempo de agente y tiempo humano:** desde el mismo punto inicial hasta corte o entrega; mide por aparte el tiempo de revisar, ejecutar la evaluación y rescatar el cambio. Una solución de dos minutos que exige veinte de revisión no equivale a una de siete lista para integrar.
- **Costo:** total efectivamente facturado, o tokens de entrada/salida y caché si la herramienta los informa. Si solo hay suscripción o el consumo no se puede separar por ejecución, marca «no disponible» y no conviertas esa ausencia en 0. Si ambos costos son comparables y hay éxitos, divide el gasto de todos los intentos por la cantidad de parches aceptados, no solo el gasto de los intentos exitosos.
- **Cambios no solicitados:** mide archivos fuera de alcance, modificaciones del contrato y dependencias nuevas. Revisa a ciegas cuando puedas. El número de líneas orienta la revisión, pero un diff corto puede ocultar el error y uno largo puede incluir una prueba valiosa.

Guarda para cada intento el SHA, la fecha, el prompt, versiones, resultado por caso, duración, costo, intervención y parche. Los scripts del evaluador también deben tener una revisión identificable. Como referencia metodológica, [este arnés de evaluación publicado por AWS Samples](https://github.com/aws-samples/sample-agent-cost-bench) también separa verificación, costo y duración. No necesitas instalarlo para este ejercicio.

Un registro **hipotético** podría dar A: 2/3 parches aceptados, 6 minutos de mediana entre sus éxitos, 13 minutos de revisión total; B: 3/3, 9 minutos de mediana y 7 minutos de revisión total. No escondas el fracaso de A dentro de la mediana de sus éxitos. Para delegar tareas sin supervisión constante conviene seguir probando B; si los fallos son fáciles de detectar y el tiempo de entrega es decisivo, mide ambas configuraciones en otros tickets antes de elegir.

## Qué puedes concluir y qué no

El resultado describe un fallo de gestión del foco en una pantalla pequeña, con un conjunto de herramientas, un presupuesto y una fecha. No prueba que el agente que ganó pueda migrar un framework, mejorar la accesibilidad de un flujo completo o entender una base de código más grande. Tampoco atribuyas al modelo lo que quizá venga de un navegador integrado, de mejores mensajes de error o de permisos distintos. Si te interesa la arquitectura, haz otro fixture con límites entre módulos y criterios de revisión propios.

La siguiente prueba útil no es correr el mismo ejercicio veinte veces más: es añadir un fallo de comportamiento diferente, por ejemplo conservar la selección al reordenar una lista. Mantén el protocolo, cambia el tipo de problema y mira si la ventaja se sostiene. Ese conjunto pequeño de evidencia local vale más para decidir qué delegar que una carrera en la que solo mediste quién escribió «arreglado» primero.

Si vas a evaluar la configuración del agente y no solo el modelo, toma nota de qué herramientas le habilitaste. La [guía de configuración de OpenCode](/posts/instalar-configurar-opencode-programar-ia/) sirve para preparar una de las configuraciones.
