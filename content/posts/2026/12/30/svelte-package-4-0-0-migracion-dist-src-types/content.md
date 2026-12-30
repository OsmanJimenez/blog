El 22 de diciembre de 2026 se publicó la versión estable 4.0.0 de `@sveltejs/package`, la herramienta que prepara las bibliotecas Svelte para su distribución. El cambio más visible no está en la API de los componentes, sino en los archivos que produce: el código de ejecución pasa a `dist/src` y las declaraciones de tipos a `dist/types`. Una biblioteca que conserva las rutas antiguas en su `package.json` puede completar el empaquetado y aun así resultar imposible de importar.

El mismo ciclo de lanzamientos incorporó el parche 4.0.1, que instala TypeScript directamente para evitar conflictos con proyectos que todavía necesitan TypeScript 6 en sus herramientas auxiliares. Esta guía explica la migración de la familia 4.0 y utiliza ese parche estable en el laboratorio, no una versión preliminar. Al 30 de diciembre se han cotejado las versiones y sus requisitos con las notas oficiales y los paquetes publicados.

Comparamos los archivos generados por 3.0.3 y 4.0.1 con el mismo componente y una función TypeScript. Después comprobamos la resolución de tres rutas públicas antes y después de actualizar las exportaciones, ejecutamos la función desde su ruta de paquete y verificamos los tipos. La prueba proporciona un diagnóstico reproducible de la rotura de rutas; no mide rendimiento ni constituye una validación completa en un navegador.

## Antes de actualizar: distingue el empaquetador del consumidor

La versión 4.0 exige Node.js en el rango `^24.22.0 || >=26.9.0` para ejecutar la herramienta, además de Svelte 5 como mínimo y TypeScript 7.1 o posterior para el proceso de empaquetado. La línea anterior 3.0.3 declaraba Node.js 22 o superior y dependía de TypeScript 6 como requisito de la herramienta. Un entorno que funcionaba con Node.js 22 puede dejar de ser compatible aunque sus componentes no cambien.

Las notas justifican el nuevo mínimo de Node.js por el comportamiento del modo de observación frente a guardados atómicos en Linux. En estos guardados, el editor puede reemplazar un archivo en vez de sobrescribirlo. Importa que la herramienta siga detectando modificaciones tras ese reemplazo.

No traslades automáticamente ese requisito de Node.js al campo `engines` de la biblioteca distribuida: el mínimo del empaquetador no implica idéntico mínimo para el consumidor. La compatibilidad real depende de las características utilizadas en la salida, de la versión de Svelte que declare tu paquete, de los tipos generados y del entorno donde se compila o ejecuta la aplicación que lo integra.

Por ese motivo, hay tres niveles de compatibilidad que conviene separar en las pruebas:

- El entorno con el que el equipo de la biblioteca ejecuta el empaquetador, incluidas las tareas de automatización.
- El compilador y las herramientas de los proyectos consumidores que importan los archivos publicados.
- Los entornos de ejecución que deben poder ejecutar el código generado.

El arreglo 4.0.1 reduce un conflicto de instalación cuando otra herramienta necesita TypeScript 6, porque la dependencia del empaquetador deja de estar expresada exclusivamente como una dependencia par de TypeScript. No es una declaración de que todas las bibliotecas generadas sean compatibles con versiones anteriores del compilador. Sigue siendo necesario comprobar esa compatibilidad en el contrato público del paquete.

## El mismo código, otra estructura de salida

Nuestro ejemplo es una biblioteca ESM con un componente que recibe un número y una función de formato. La ubicación inicial de los archivos se mantiene como `src/lib`.

```ts title="src/lib/format.ts"
export function format(value: number) {
  return `[${value}]`;
}
```

```svelte title="src/lib/Badge.svelte"
<script lang="ts">
  let { value }: { value: number } = $props();
</script>

<span>{value}</span>
```

```ts title="src/lib/index.ts"
export { format } from './format.js';
export { default as Badge } from './Badge.svelte';
```

Para reproducir la comparación, crea dos directorios independientes con esos tres archivos. En cada uno prepara un `package.json` que contenga `"name": "ratio-demo"`, `"version": "1.0.0"`, `"type": "module"` y `"files": ["dist"]`. Usa una configuración de TypeScript explícita:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "module": "ESNext",
    "target": "ES2022",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "allowArbitraryExtensions": true
  },
  "include": ["src/lib/**/*"]
}
```

Estos comandos instalan las versiones exactas usadas en la comparación. Ejecútalos únicamente en sus respectivos directorios de prueba, no en la biblioteca en producción. El entorno utilizado fue Node.js 24.24.0, y se conservó Svelte 5.63.0 en las dos variantes.

```bash
  # Directorio de la versión 3:
npm install --save-dev --save-exact \
  @sveltejs/package@3.0.3 svelte@5.63.0 typescript@6.0.3
npx svelte-package

  # Directorio de la versión 4:
npm install --save-dev --save-exact \
  @sveltejs/package@4.0.1 svelte@5.63.0
npx svelte-package
```

Con el parche 4.0.1 se resolvió TypeScript 7.1.2. Ambas compilaciones terminaron correctamente y advirtieron inicialmente que no se había definido `exports`, lo que era intencional para inspeccionar primero el contenido de salida. El árbol obtenido fue el siguiente:

```text
Versión 3.0.3                   Versión 4.0.1
dist/                          dist/
  Badge.svelte                   src/
  Badge.svelte.d.ts                Badge.svelte
  format.js                        format.js
  format.d.ts                      index.js
  index.js                       types/
  index.d.ts                       Badge.d.svelte.ts
                                   format.d.ts
                                   index.d.ts
```

No solo cambian las rutas. La declaración de un componente se escribe ahora como `Badge.d.svelte.ts`, en lugar de `Badge.svelte.d.ts`. Ese detalle importa especialmente si los consumidores importan el componente de manera directa, no a través del índice de la biblioteca.

Los nombres privados de archivos de salida pueden cambiar sin alterar el código importado por una aplicación si el paquete administra sus puntos de entrada. El problema aparece precisamente cuando esos nombres se codifican en `exports`, o cuando algún consumidor ha dependido de rutas internas que no formaban parte del contrato público.

## Conserva el contrato de importación, cambia sus destinos

Una biblioteca de la versión 3 podría declarar la configuración siguiente:

```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "svelte": "./dist/index.js"
    },
    "./Badge.svelte": {
      "types": "./dist/Badge.svelte.d.ts",
      "svelte": "./dist/Badge.svelte"
    },
    "./format": {
      "types": "./dist/format.d.ts",
      "default": "./dist/format.js"
    }
  }
}
```

Aquí se exponen tres rutas públicas diferentes: el índice que incluye el componente, una entrada directa al componente y una utilidad JavaScript independiente de Svelte. Esas tres rutas deben mantenerse si no quieres obligar al usuario de tu biblioteca a cambiar sus importaciones. En la versión 4 se transforman los destinos, no las claves:

```json
{
  "exports": {
    ".": {
      "types": "./dist/types/index.d.ts",
      "svelte": "./dist/src/index.js"
    },
    "./Badge.svelte": {
      "types": "./dist/types/Badge.d.svelte.ts",
      "svelte": "./dist/src/Badge.svelte"
    },
    "./format": {
      "types": "./dist/types/format.d.ts",
      "default": "./dist/src/format.js"
    }
  }
}
```

La condición `types` aparece primero, como recomienda la documentación de TypeScript para sus resoluciones condicionales. La condición `svelte` identifica las entradas que necesitan herramientas compatibles con componentes Svelte. Para una función JavaScript independiente, usamos un destino general `default`.

No añadas un destino general con archivos Svelte únicamente para que desaparezca un error de resolución en Node.js. Un entorno que no cuenta con un compilador de componentes no puede interpretar automáticamente `Badge.svelte` como un módulo JavaScript estándar. Exponer una utilidad pura separada establece un límite útil entre lo que se consume sin compilador y lo que requiere ese ecosistema.

El campo `svelte` heredado que se declaraba directamente a nivel de paquete deja de ser revisado por el empaquetador en 4.0. Utiliza explícitamente la condición correspondiente en `exports`. Revisa también si hay campos antiguos como `main`, `types` u otras rutas en los metadatos que aún necesites mantener para herramientas compatibles con esos formatos; no los dejes apuntando a archivos inexistentes.

## Reproduce un fallo que una compilación exitosa puede ocultar

En ambas variantes añadimos primero el mapa antiguo y probamos los tres puntos de entrada con la condición `svelte` habilitada. El siguiente fragmento comprueba que los destinos existen en disco, en lugar de confiar únicamente en que el resolvedor calcule una URL.

```js title="inspect-exports.mjs"
import { existsSync } from 'node:fs';

for (const name of [
  'ratio-demo',
  'ratio-demo/Badge.svelte',
  'ratio-demo/format'
]) {
  const url = import.meta.resolve(name);
  console.log(name, existsSync(new URL(url)));
}
```

```bash
node --conditions=svelte inspect-exports.mjs
```

Con 3.0.3 los tres destinos existían. Con 4.0.1 y las rutas antiguas, ninguno existía. Después de conservar las claves y corregir sus destinos para la estructura nueva, el tercer recorrido encontró los tres. Esta diferencia no dependió de reescribir el código fuente de la biblioteca.

| Configuración probada | Índice | Componente | Utilidad |
| --- | --- | --- | --- |
| 3.0.3, rutas de versión 3 | Existe | Existe | Existe |
| 4.0.1, rutas de versión 3 | Falta | Falta | Falta |
| 4.0.1, rutas de versión 4 | Existe | Existe | Existe |

Para la utilidad JavaScript se comprobó adicionalmente una importación y una ejecución reales:

```js
import { format } from 'ratio-demo/format';
console.log(format(7)); // [7]
```

La salida observada fue `[7]`. Para comprobar las declaraciones se creó un consumidor TypeScript con las tres importaciones públicas:

```ts title="consumer.ts"
import Badge from 'ratio-demo/Badge.svelte';
import { Badge as RootBadge } from 'ratio-demo';
import { format } from 'ratio-demo/format';

const a: typeof Badge = RootBadge;
const s: string = format(7);
```

```bash
npx tsc --ignoreConfig --noEmit --strict \
  --module esnext --moduleResolution bundler \
  --allowArbitraryExtensions --skipLibCheck consumer.ts
```

La verificación con TypeScript 7.1.2 terminó con código cero. Finalmente, `npm pack --dry-run --json` enumeró el archivo de metadatos y los seis archivos esperados bajo `dist`, incluidas las declaraciones de tipos. No se publicó nada en npm.

Hay un límite importante: la resolución del nombre de un componente y el análisis de sus declaraciones no demuestran que se renderice correctamente. En una biblioteca real conviene instalar el paquete resultante en una aplicación consumidora aislada, compilarla, renderizar sus componentes y probar casos de interacción relevantes.

## Otros cambios que sí pueden romper bibliotecas existentes

La versión 4 no ejecuta los preprocesadores del proyecto ni reconoce extensiones personalizadas como componentes. Copia los archivos Svelte, excepto los ajustes de importaciones que realiza la propia herramienta. Si antes dependías de un preprocesador para convertir estilos SCSS o una sintaxis especial a una forma distribuible, no debes asumir que el empaquetador seguirá haciendo ese trabajo.

Hay que decidir si puedes entregar fuentes compatibles que el consumidor procese de manera estándar o si necesitas crear un paso explícito antes del empaquetado. La segunda opción añade mantenimiento, pero hace visible en qué momento se transforman los archivos y qué parte del proceso es responsabilidad del proyecto productor.

Los alias definidos en la configuración de SvelteKit tampoco se leen como antes. La recomendación oficial es usar `--input` para señalar otros directorios de biblioteca y emplear importaciones de subruta de `package.json` o imports relativos en lugar de depender de alias propios de la aplicación. Si adoptas subrutas internas, verifica que sus destinos existan tanto durante el desarrollo como dentro del tarball. No basta con declarar un alias que solo el IDE entiende.

Por último, si una declaración de tipos generada colisiona con una declaración escrita a mano, la nueva versión falla en lugar de sobrescribirla silenciosamente. Esto permite detectar un conflicto entre las dos fuentes de verdad. Puedes renombrar la declaración manual o decidir generar los tipos por otro procedimiento y usar `--no-types`. Esa opción no evita los nuevos requisitos del entorno; simplemente impide que el proceso genere declaraciones automáticamente.

## Plan de migración para una biblioteca compartida

Primero compromete el archivo de dependencias bloqueadas de una compilación de referencia de la versión 3. Conserva una lista de las rutas que los proyectos consumidores pueden importar y de los archivos incluidos en el paquete. El objetivo no es conservar toda la estructura interna antigua, sino saber qué interfaz pública debe seguir funcionando.

Actualiza la herramienta de empaquetado y el Node.js del trabajo de CI de manera coordinada. Luego realiza una compilación limpia, sin conservar el directorio de salida de la versión 3. Si mantienes los archivos antiguos, podrías obtener un falso positivo: el mapa obsoleto funcionaría porque encuentra restos que no se incluirán en una futura construcción limpia.

Verifica cada subruta de `exports`, incluidos componentes, funciones y estilos que puedan estar expuestos. Si tienes muchos puntos de entrada, automatiza la comprobación de existencia sobre el árbol de archivos empaquetado. Después revisa los tipos con las versiones de TypeScript que prometes admitir. La documentación oficial del nuevo empaquetador no sustituye tu matriz de compatibilidad con consumidores.

La alternativa a migrar de inmediato es conservar temporalmente la línea 3 si tienes una cadena de preprocesamiento especializada o un entorno de construcción todavía incompatible. Es una decisión de calendario y soporte, no una forma de mantener para siempre un artefacto antiguo. Define qué condición debe cumplirse para retirar esa restricción, por ejemplo que CI ya ejecute el nuevo Node.js o que el empaquetado explícito de estilos se haya probado.

Si desarrollar una biblioteca compartida obliga a varios equipos a coordinar migraciones, estos criterios se conectan con las decisiones más amplias de [diseño de bibliotecas de componentes mantenibles](/posts/disenar-libreria-componentes-sin-convertirla-en-carga/). Para entender los cambios recientes del propio sistema reactivo, no del empaquetador, existe también el [análisis de Svelte 5.63 y el estado profundo](/posts/svelte-5-63-state-derived-deep/).

Una migración satisfactoria a 4.0 mantiene estable la interfaz pública aunque cambien los destinos internos. La comprobación clave no es solo que el comando termine en verde: las rutas deben resolverse desde el paquete limpio, los tipos deben seguir describiendo la API y los consumidores deben poder compilar y utilizar los componentes dentro de su propio entorno.
