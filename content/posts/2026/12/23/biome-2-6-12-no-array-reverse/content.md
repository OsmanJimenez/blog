Biome 2.6.12, publicado el 22 de diciembre de 2026, incorpora una regla de análisis estático para detectar determinados usos de `Array.prototype.reverse()` y sugerir `toReversed()`. El objetivo es hacer visible el riesgo de cambiar el orden de una colección original cuando lo único que se pretendía obtener era otra representación de ella. La regla se llama `noArrayReverse` y pertenece al grupo experimental `nursery`.

Probamos las versiones 2.6.11 y 2.6.12 con el mismo archivo TypeScript. La primera no reconoce la regla; la segunda encuentra dos usos que considera problemáticos y propone una corrección no segura. También ejecutamos el código antes y después de aplicar esa corrección con Node.js 24.24.0. Once aserciones confirman qué referencias y valores cambian. No se evaluaron aplicaciones completas, navegadores antiguos ni resultados de rendimiento.

## Una inversión puede modificar más que una pantalla

Supongamos que una aplicación conserva un historial de acontecimientos en orden cronológico. La pantalla principal presenta los recientes primero, pero la función de exportación espera recibir los antiguos primero. Ambas vistas comparten una misma referencia de datos.

Usar `reverse()` en la pantalla principal modifica el historial que también utiliza la exportación. La interfaz puede verse correctamente, de modo que una prueba limitada a comprobar la primera tarjeta no detectará el efecto secundario. Además, repetir la transformación en distintos consumidores puede alternar el orden original más de una vez.

En JavaScript, asignar el array a otra variable conserva su identidad. No se produce una copia únicamente porque escribamos otro nombre o empleemos `const`. Tanto `reverse()` como `toReversed()` producen un orden invertido, pero lo hacen bajo contratos diferentes: el primero modifica el receptor y devuelve su referencia; el segundo entrega un array nuevo. Los algoritmos de ambos métodos están definidos en el [estándar ECMAScript](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-array.prototype.reverse).

El nuevo diagnóstico de Biome permite revisar operaciones que podrían estar alterando datos fuera de su responsabilidad. No convierte automáticamente toda mutación en un error ni demuestra que un componente concreto vaya a renderizarse de forma incorrecta.

## Cómo comparar ambas versiones del analizador

Usamos dos paquetes npm en el mismo directorio, con alias distintos, para evitar que una instalación sustituya la otra. El entorno fue Linux x86-64, Node 24.24.0 y npm 11.21.3. La comparación se centra únicamente en esta regla; no mide todas las novedades de la versión.

En un proyecto temporal:

```bash
npm init -y
npm pkg set type=module
npm i -D --save-exact \
  old-biome@npm:@biomejs/biome@2.6.11 \
  new-biome@npm:@biomejs/biome@2.6.12
node node_modules/old-biome/bin/biome --version
node node_modules/new-biome/bin/biome --version
```

La comprobación de versión es importante: cuando se instalan varios alias, el enlace ejecutable convencional de `node_modules/.bin` puede apuntar solo a uno. Aquí se invoca el lanzador de cada paquete de manera explícita.

Guarda cuatro casos en un archivo llamado `specimen.ts`. El primero conserva un alias de los datos originales; el segundo crea una copia mediante spread antes de invertir; el tercero utiliza el método no mutante; y el cuarto modifica una lista privada de forma intencional.

```ts title="specimen.ts"
export function sharedOrder() {
  const original: number[] = [1, 2, 3];
  const alias = original;
  const latestFirst = original.reverse();
  return { original, alias, latestFirst };
}
export function copiedOrder() {
  const original: number[] = [1, 2, 3];
  return [...original].reverse();
}
export function nonMutating() {
  const original: number[] = [1, 2, 3];
  return original.toReversed();
}
export function intentional() {
  const original: number[] = [1, 2, 3];
  original.reverse();
  return original;
}
```

Sin añadir configuración de otras reglas, ejecuta:

```bash
node node_modules/old-biome/bin/biome lint \
  --only=nursery/noArrayReverse specimen.ts
node node_modules/new-biome/bin/biome lint \
  --only=nursery/noArrayReverse specimen.ts
```

La versión anterior termina con un error porque el identificador solicitado no existe. No significa que haya analizado correctamente los cuatro casos y que todos estén libres de problemas. La versión nueva sí ejecuta la regla y, en esta configuración, emite dos diagnósticos informativos.

| Caso | Biome 2.6.12 |
| --- | --- |
| `sharedOrder()` | Señala la inversión de la lista original |
| `copiedOrder()` | Señala que se crea una lista para después invertirla |
| `nonMutating()` | No emite diagnóstico |
| `intentional()` | No emite diagnóstico |

El comando de la versión nueva terminó con código cero, pese a emitir dos avisos informativos. Es necesario observar los diagnósticos y su severidad, no equiparar un código cero con ausencia de hallazgos. Tampoco podemos asumir que una llamada cuyo resultado se descarta quedará siempre fuera de la regla: se trata del comportamiento observado en este ejemplo y esta versión.

El caso del spread merece un comentario adicional. En él no se modifica el original. La regla sugiere otra forma de expresar la inversión, pero esa sugerencia no prueba que la implementación previa tenga un defecto funcional. Una advertencia puede revelar tanto un problema de comportamiento como una oportunidad de simplificación.

## Por qué la corrección está marcada como no segura

Para comprobar el tratamiento de las correcciones, añadimos una configuración mínima. La regla tiene severidad de advertencia y el conjunto recomendado se desactiva exclusivamente para aislar el laboratorio. En un proyecto real no es necesario eliminar las demás reglas.

```json title="biome.json"
{
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": false,
      "nursery": {
        "noArrayReverse": "warn"
      }
    }
  }
}
```

Preparamos dos copias idénticas del archivo:

```bash
cp specimen.ts safe.ts
cp specimen.ts unsafe.ts

node node_modules/new-biome/bin/biome lint \
  --only=nursery/noArrayReverse --write safe.ts

node node_modules/new-biome/bin/biome lint \
  --only=nursery/noArrayReverse --write --unsafe unsafe.ts

diff -u specimen.ts safe.ts
diff -u specimen.ts unsafe.ts
```

En nuestra ejecución, `safe.ts` quedó idéntico a la muestra inicial. Con la opción `--unsafe`, Biome reemplazó las dos llamadas señaladas. El diff modificó `original.reverse()` por `original.toReversed()` y `[...original].reverse()` por `[...original].toReversed()`. El segundo reemplazo mantuvo el spread; el analizador no eliminó automáticamente la copia redundante.

La clasificación de corrección no segura tiene una razón funcional. Si otra parte del código depende del efecto secundario de la inversión, sustituir el método puede cambiar la lógica del programa. Esta distinción importa incluso cuando el resultado devuelto conserva los mismos valores.

## Comprueba las referencias, no solo el resultado

Ejecutamos las funciones originales y las del archivo modificado directamente con Node. El siguiente código utiliza las exportaciones TypeScript mediante el soporte integrado de eliminación de tipos de la versión concreta empleada y requiere el `type: module` configurado antes. No comprueba los tipos como lo haría el compilador TypeScript.

```js title="verify.mjs"
import assert from "node:assert/strict";
import {
  sharedOrder as before,
  copiedOrder as copied
} from "./specimen.ts";
import { sharedOrder as after } from "./unsafe.ts";

const b = before();
const a = after();

assert.equal(b.original, b.latestFirst);
assert.equal(b.original, b.alias);
assert.deepEqual(b.original, [3, 2, 1]);

assert.equal(a.original, a.alias);
assert.notEqual(a.original, a.latestFirst);
assert.deepEqual(a.original, [1, 2, 3]);
assert.deepEqual(a.latestFirst, b.latestFirst);
assert.deepEqual(copied(), [3, 2, 1]);

const objects = [{ id: 1 }, { id: 2 }];
const view = objects.toReversed();
assert.equal(objects[0], view[1]);

const sparse = [1, , 3];
assert.equal(1 in sparse.slice().reverse(), false);
assert.equal(1 in sparse.toReversed(), true);

console.log("11 aserciones correctas");
```

Guarda el archivo y ejecuta `node verify.mjs`. Pasaron las once aserciones en el entorno indicado. El dato central no es que ambas versiones devuelvan `[3, 2, 1]`; es que, antes de la corrección, el alias del array original también observa ese orden. Después de la corrección, conserva `[1, 2, 3]`.

Si ese alias representara el historial cronológico destinado a una exportación, el cambio sería deseable. Si representara un almacenamiento provisional que debe quedar ordenado para el procesamiento siguiente, la modificación podría ser un fallo introducido por el autofix. Un test de igualdad de arrays que examine únicamente el resultado de la operación no distingue ambas situaciones.

Las últimas tres aserciones muestran dos límites adicionales. La copia es superficial: los objetos internos mantienen su identidad. Por otro lado, el método nuevo materializa las posiciones vacías de arrays dispersos como valores `undefined`, mientras que `slice().reverse()` conserva los huecos. Esa diferencia está especificada en el [algoritmo de toReversed](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-array.prototype.toreversed) y puede importar en operaciones que inspeccionan propiedades o recorren posiciones presentes.

## La decisión depende de la propiedad de los datos

La regla resulta especialmente útil en selectores, funciones derivadas y componentes que preparan datos recibidos de otro módulo. En esas fronteras es razonable exigir que una transformación no cambie la colección que recibió. Si el arreglo se genera en una función y se consume allí mismo, una operación mutante puede ser perfectamente intencional.

Antes de sustituir una operación, revisa tres aspectos:

- Si el array procede de un estado compartido, una caché o de las propiedades entregadas a un componente, comprueba si otros consumidores conservan su referencia.
- Si la función devuelve un valor nuevo, verifica que sus consumidores no dependan de una identidad preservada.
- Si el array contiene objetos, considera por separado cómo se actualizan esos objetos; invertir superficialmente la lista no aísla sus propiedades.

Un escenario común es preparar un listado para representar datos recientes. Para una colección densa de objetos que no quieres modificar, `historial.toReversed()` comunica directamente esa intención. En cambio, si lo importante es preservar exactamente los huecos de un array disperso, deberás conservar el comportamiento apropiado y documentar por qué.

La disponibilidad del método también depende del entorno de ejecución. Admitir la sintaxis moderna durante el build no implica que un navegador o WebView antiguo implemente todas las APIs de arrays. Revisa los navegadores soportados y comprueba el método en el dispositivo objetivo. Para una colección densa, crear una copia antes de invertirla puede seguir siendo una opción deliberada si no dispones del método moderno. Añadir un polyfill requiere evaluar el efecto sobre el paquete y el contrato de compatibilidad.

No medimos rendimiento. El método mutante evita crear una segunda estructura de array, pero eso no basta para concluir que una variante será más rápida en cualquier motor. Si el caso involucra miles de operaciones por interacción, compara un escenario representativo y registra tanto el tiempo como la memoria. No deduzcas esas características de una simple advertencia del linter.

## Adopción gradual sin romper el pipeline

El paquete 2.6.12 se publicó como una actualización estable, pero `noArrayReverse` pertenece a [nursery](https://biomejs.dev/linter/#nursery): su comportamiento sigue sujeto a cambios. No confundas la estabilidad de la distribución con la madurez de todas sus reglas.

En un repositorio compartido empezaría por activar la regla como advertencia explícita, mantener fijo el binario en desarrollo y CI, y revisar las funciones donde aparecen diagnósticos. Evitaría ejecutar correcciones no seguras de todo el repositorio en el mismo commit de actualización.

Si un equipo incorpora la configuración antes de actualizar todos sus ejecutores, alguien con la versión 2.6.11 encontrará un identificador desconocido. La primera comprobación ante ese error consiste en pedir la versión efectiva del ejecutable, tanto localmente como en el pipeline; no hay necesidad de modificar el código de negocio para resolver una discrepancia de herramientas.

Cuando la intención ya esté clara, conviene añadir pruebas de identidad, orden e independencia antes de aplicar cambios masivos. Si un componente o un selector produce datos en un orden determinado, comprueba también el orden conservado por la fuente, especialmente cuando varias pantallas comparten datos.

Las [notas oficiales de Biome 2.6.12](https://github.com/biomejs/biome/releases/tag/@biomejs/biome@2.6.12) incluyen otros cambios y reglas experimentales, pero estas pruebas se concentran en una sola función. La mejora útil aquí consiste en convertir un efecto lateral a veces invisible en una pregunta explícita durante la revisión: ¿estamos invirtiendo los datos que recibimos o estamos construyendo otra vista de ellos?
