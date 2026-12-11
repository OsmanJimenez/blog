Un pipeline verde no demuestra que una migración de Karma y Jasmine a Vitest conservó las pruebas. Puede demostrar que un nuevo runner ejecutó un conjunto más pequeño sin fallar. Podrías perder un directorio por un patrón de inclusión, dejar un `describe.only` después de una conversión mecánica o sustituir una prueba de navegador por un entorno que no calcula el tamaño de un elemento. El trabajo no termina cuando deja de aparecer la palabra Karma: termina cuando sabes qué casos se ejecutan y qué regresiones siguen detectando.

La ruta de esta guía es para un proyecto con Angular CLI que ya usa el sistema de compilación `application`. No presupone que un monorepo Nx con ejecutores personalizados tenga la misma configuración. Angular usa Vitest por defecto en proyectos nuevos y sigue describiendo la migración de proyectos existentes como experimental. Si la aplicación aún usa el builder antiguo, migra primero la compilación y verifica que la aplicación y su suite anterior sigan funcionando. Separar esos cambios evita depurar a la vez un problema de Webpack, uno de resolución de dependencias y otro del entorno de pruebas. [Guía de migración de Angular](https://angular.dev/guide/testing/migrating-to-vitest).

## Antes de instalar Vitest: captura una referencia con Karma

Parte de una rama que tenga un resultado conocido. Guarda la versión de Node, del CLI y del lockfile, y ejecuta el comando del job actual sin modo observación. Si tu proyecto se llama `catalogo` y ya tiene `ChromeHeadless` configurado para Karma, este es un punto de partida:

```bash
npx ng version
npx ng test catalogo --watch=false --browsers=ChromeHeadless --coverage
```

Guarda el total de archivos y pruebas, los casos pendientes y el reporte de cobertura. Anota también qué reportes consume CI. Si tienes tres aplicaciones, un total combinado no demuestra que las tres se ejecutan. La referencia útil distingue cada proyecto y registra excepciones previas, como una prueba inestable que a veces falla en un navegador concreto.

Revisa `karma.conf.js`, `src/test.ts`, `angular.json` y `tsconfig.spec.json`. Antes de borrarlos, busca inicialización de localización, mocks globales, assets necesarios y reportes JUnit o formatos de cobertura que lea otra herramienta. Clasifica los specs en tres grupos: lógica sin navegador, DOM básico y comportamiento de navegador real. Esa clasificación te dirá dónde investigar cuando una prueba deje de funcionar, en vez de añadir polyfills a ciegas.

## Cambia el runner sin reescribir todos los specs a la vez

Instala versiones de Vitest y del emulador compatibles con tu versión del builder y Node. En una rama ya compatible, la combinación que ilustra la documentación oficial es `npm install --save-dev vitest jsdom`. Sigue usando el gestor del repo. Si hay más de un proyecto, deja primero un piloto y revisa el diff del lockfile; evita quitar Jasmine mientras otro target dependa de él.

En un workspace Angular CLI, este es un fragmento del target `test`, no un `angular.json` completo:

```json
{
  "builder": "@angular/build:unit-test",
  "options": {
    "buildTarget": "catalogo:build:testing",
    "tsConfig": "tsconfig.spec.json",
    "globals": false
  }
}
```

El ejemplo presupone que creaste `testing` bajo las configuraciones de `catalogo:build`. Úsala si las pruebas necesitan assets, estilos o ajustes de construcción distintos a los de desarrollo. Si no los necesitan, puedes utilizar una configuración de build existente. No copies por inercia el bloque entero que usaba el builder anterior. Consulta las opciones de tu versión con `npx ng test --help`; el import explícito de los símbolos de Vitest acompaña a `globals: false`. Si `tsconfig.spec.json` aún declara tipos globales de Jasmine, retíralos para que el compilador no acepte usos que el runner nuevo no reconocerá. Si decides conservar globales de Vitest, configura los tipos correspondientes. [Opciones de `ng test`](https://angular.dev/cli/test).

El conversor puede ahorrar edición mecánica. Valida primero con un solo archivo:

```bash
npx ng g @schematics/angular:refactor-jasmine-vitest \
  --project=catalogo \
  --include=src/app/catalogo/precio.spec.ts \
  --add-imports
```

Ajusta la ruta al piloto y confirma que tu versión reconoce las opciones. El conversor no instala dependencias, no reemplaza el builder y no entiende por completo los dobles complejos. Además, convertir `fit` en `it.only` preserva una selección que jamás debería entrar en CI. Revisa explícitamente las exclusiones y los focos, incluso cuando el generador no presente errores. [Alcance del conversor de Angular](https://angular.dev/guide/testing/migrating-to-vitest#automated-test-refactoring-with-schematics).

## Migra el tiempo y los mocks según el comportamiento

Una sustitución de `jasmine.createSpyObj` por un objeto con `vi.fn()` es trivial hasta que una llamada tiene efectos distintos en intentos consecutivos. Por ejemplo, si una prueba verificaba que se reintenta solo después de un fallo y pasados 300 ms, no cambies todos sus dobles por un `mockResolvedValue` permanente. Eso haría desaparecer el comportamiento que la prueba pretendía cubrir.

Este ejemplo autocontenido usa un servicio ficticio y muestra el contrato esencial. El código es ilustrativo; no representa un resultado de ejecución en tu workspace.

```ts
import { afterEach, expect, it, vi } from 'vitest';

async function cargarPrecio(leerPrecio: () => Promise<number>) {
  try {
    return await leerPrecio();
  } catch {
    await new Promise<void>((resuelve) => setTimeout(resuelve, 300));
    return leerPrecio();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

it('reintenta a los 300 ms después del primer fallo', async () => {
  vi.useFakeTimers();
  const leerPrecio = vi.fn<() => Promise<number>>()
    .mockRejectedValueOnce(new Error('No disponible'))
    .mockResolvedValueOnce(85);

  const resultado = cargarPrecio(leerPrecio);
  expect(leerPrecio).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(299);
  expect(leerPrecio).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  await expect(resultado).resolves.toBe(85);
  expect(leerPrecio).toHaveBeenCalledTimes(2);
});
```

La primera llamada devuelve una promesa rechazada. El temporizador se programa cuando la función retoma el bloque `catch`, no en la misma llamada síncrona. La variante asíncrona de avance permite ejecutar ese trabajo intermedio; el avance de 299 ms demuestra que la demora no es decorativa. Un `runAllTimers` seguido de una única comprobación final no distingue una espera real de un reintento anticipado. Tampoco necesitas un reloj simulado si solo esperas una promesa: haz el spec `async` y espera el resultado, o usa `await expect(promesa).rejects` cuando el rechazo sea el contrato. [API de temporizadores de Vitest](https://vitest.dev/api/vi#vi-advancetimersbytimeasync).

Si el spec antiguo dependía de `fakeAsync`, `tick` o `waitForAsync`, evita tratarlos como reemplazos uno a uno. `fakeAsync` depende de Zone.js. La guía de Angular documenta un puente temporal con `zone.js/plugins/vitest-patch` en versiones compatibles; antes de adoptarlo, comprueba que tu versión lo ofrece y verifica su configuración específica. Úsalo para desbloquear una suite que no puedes transformar de una vez, no como justificación para mezclar dos relojes dentro del mismo spec. Para los casos nuevos, emplea `async` nativo y simula el tiempo solo cuando la duración forme parte del comportamiento. [Compatibilidad de Zone.js](https://angular.dev/guide/testing/migrating-to-vitest#zonejs-vitest-patch).

En tests con `TestBed`, separa esperar a que el componente se estabilice de avanzar un plazo. Si cargas datos con una promesa que controlas, resuélvela y usa los mecanismos de estabilización del fixture según la configuración de tu proyecto. Si guardas automáticamente tras una espera, comprueba cuándo se llama al colaborador. Una suite que espera los mismos 300 ms de reloj real en cada caso puede pasar localmente y sufrir intermitencias innecesarias en CI.

## Separa fallos de configuración y fallos de navegador

No todo error tras la migración se corrige cambiando la expectativa. Una comprobación de texto, eventos o atributos puede correr en un DOM emulado. Una prueba de desbordamiento que compara el ancho de un contenedor con el de un hijo debe ejecutarse en un navegador que haga layout. Si obtienes rectángulos de tamaño cero en jsdom, sustituir `getBoundingClientRect()` por un stub con los números que esperabas no verifica el desbordamiento. Úsalo solo para probar cómo tu lógica responde a medidas dadas, y conserva aparte el spec que comprueba las medidas reales.

| Síntoma | Primer diagnóstico útil |
| --- | --- |
| `jasmine is not defined` | Busca una llamada sin migrar, incluso en helpers y setup. |
| El spec se queda esperando | Revisa qué promesa o temporizador sigue pendiente; no aumentes el timeout como primer paso. |
| Fallan rutas de traducciones o recursos | Compara el target de build y la inicialización que antes hacía `test.ts`. |
| Las medidas del DOM no corresponden | Confirma si se ejecuta en jsdom o en un navegador real. |
| CI tiene menos specs, pero está verde | Verifica patrones de inclusión, tests enfocados, exclusiones y proyectos ejecutados. |

Para casos que requieren navegador, Angular documenta el uso de un proveedor como `@vitest/browser-playwright` y de la opción `browsers: ["chromium"]`. Instala también el navegador que requiere el proveedor en la imagen o en un paso del job. Empieza ejecutando el mismo spec en ambos entornos solo si la comparación ayuda a diagnosticarlo; no necesitas duplicarlo permanentemente. Si el contrato depende de Safari, Chromium por sí solo no demuestra compatibilidad con WebKit. [Configuración oficial de Browser Mode](https://angular.dev/guide/testing/migrating-to-vitest#5-configure-browser-mode-optional).

## Qué comprobar antes de retirar Karma

Haz una ejecución limpia en CI con el nuevo target, por ejemplo `npx ng test catalogo --watch=false --coverage`. Verifica que el job todavía sube los artefactos que revisa el equipo. En `@angular/build:unit-test`, revisa qué reporteros y dependencias de cobertura requiere tu versión, y no interpretes una variación pequeña de porcentaje como prueba automática de pérdida o mejora: el nuevo motor de cobertura puede contabilizar distinto. En cambio, un módulo que desaparece del reporte o un directorio que ya no ejecuta ningún spec sí exige explicación. [Cobertura de código en Angular](https://angular.dev/guide/testing/code-coverage).

Compara los grupos críticos contra la referencia: errores de la API, formularios inválidos, componentes dependientes del layout y servicios que se reintentan. Para un caso representativo de cada grupo, rompe el comportamiento deliberadamente en una rama local y comprueba que el test falla por la razón esperada. En el ejemplo del precio, reduce la espera a 200 ms: el chequeo a los 299 ms debe fallar. Esa prueba negativa vale más que aceptar un contador verde sin saber qué lo hace cambiar. Revierte las alteraciones antes de integrar.

Quita Karma, su configuración y los tipos de Jasmine cuando el último proyecto que los use haya migrado y los jobs hayan dejado de invocarlos. Separa el cambio de runner de una reorganización de carpetas o una subida masiva de Angular. Si necesitas volver atrás, podrás revertir el cambio que introdujo el problema sin perder correcciones de producto. La medida final es simple: los errores que antes bloqueaban un despliegue lo siguen bloqueando, y sabes en qué entorno se detecta cada uno.

Para otro caso donde una prueba debe demostrar el orden de los eventos, consulta la [guía de búsqueda remota con Angular Signals y RxJS](/posts/angular-signals-rxjs-busqueda-remota-switchmap/).
