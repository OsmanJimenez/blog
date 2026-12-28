Al recibir un identificador de producto desde una ruta, una aplicación consulta un diccionario definido como `Record<string, Product>`. TypeScript acepta acceder directamente al nombre del producto, aunque el identificador no exista en el diccionario. La aplicación falla cuando intenta leer la propiedad `name` de un valor indefinido. El tipo de la colección parecía garantizar algo que su estructura real no garantizaba.

La opción `noUncheckedIndexedAccess` cambia esa suposición del compilador: las lecturas mediante índices o claves que no están declaradas explícitamente pueden producir `undefined` y el código tiene que modelar esa ausencia. No modifica el comportamiento de JavaScript durante la ejecución ni convierte el sistema de tipos en un validador de JSON.

Este artículo utiliza ejemplos sintéticos de catálogos, arreglos y diccionarios y presenta una estrategia de migración que no se limita a agregar el operador `!` en todos los diagnósticos. Se ejecutaron tres compilaciones con TypeScript 5.9.3: el ejemplo inseguro pasó con `strict` solamente, produjo tres errores con la bandera adicional, y el ejemplo corregido volvió a pasar. Es una prueba concreta del compilador, no un porcentaje de mejora de errores en producción.

## Por qué strict no basta en este caso

Pensemos en estas dos colecciones:

```ts
interface Product {
  name: string;
  count: number;
}

declare const byId: Record<string, Product>;
declare const products: Product[];
declare const id: string;

const name = byId[id].name;
const count = products[0].count;
```

Un objeto con firma de índice de cadena describe el tipo de valores asociados con sus claves, pero no representa una tabla infinita que contenga todas las cadenas posibles. El tipo de arreglo `Product[]` tampoco asegura que exista un elemento en la posición cero. Una colección vacía sigue siendo un arreglo válido de productos.

La bandera `strictNullChecks`, que forma parte del modo estricto, distingue `undefined` y `null` de los valores ordinarios. Aun así, si el tipo del acceso se considera simplemente `Product`, no introducirá por sí sola el caso ausente. Para ello existe una opción separada, introducida en TypeScript 4.1 y no incluida automáticamente en `strict`.

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true
  }
}
```

El ejemplo inicial pasa a producir diagnósticos porque el producto leído del diccionario o arreglo puede ser indefinido. Ahora el programador puede decidir qué representa esa ausencia: una búsqueda sin resultados, un identificador equivocado, un estado de carga, un fallo de integridad de los datos o una lista vacía legítima. La decisión no debe tomarse automáticamente por el hecho de que el compilador presentó el mismo código de error en distintos sitios.

## Diseñar el contrato de un diccionario

Un catálogo con claves dinámicas y una tabla con un conjunto fijo de claves no tienen el mismo contrato. Consideremos una búsqueda por identificación dentro de productos recuperados de una petición. Cualquier cadena puede llegar a la función de búsqueda, pero no cualquier cadena identifica un producto real.

```ts
function readProduct(
  products: Record<string, Product>,
  id: string
): Product | undefined {
  return products[id];
}
```

Declarar el resultado opcional permite consumirlo correctamente en los distintos lugares de la aplicación. Un componente puede mostrar «No encontramos el producto»; un servicio puede devolver un resultado de dominio con un error específico; una operación de escritura puede rechazar la acción sin inventar un valor predeterminado.

En un flujo que distingue qué pasó, una unión discriminada comunica más que propagar valores opcionales por todo el sistema.

```ts
type Lookup =
  | { status: 'found'; product: Product }
  | { status: 'missing'; id: string };

function findProduct(
  all: Record<string, Product>,
  id: string
): Lookup {
  const product = all[id];
  return product === undefined
    ? { status: 'missing', id }
    : { status: 'found', product };
}
```

La función adapta una operación de lectura parcialmente definida a un contrato explícito. Después es posible comprobar que las ramas de consumo representen los estados válidos sin depender de que todos los consumidores recuerden verificar una clave. No transforma unos datos de origen mal formados en datos correctos: para eso hay una responsabilidad adicional de validación al entrar.

Una alternativa para claves dinámicas es `Map<string, Product>`. Su método `get` ya comunica la ausencia en su tipo de retorno bajo la configuración estricta. Puede ser una buena elección si el dominio utiliza un diccionario mutable por claves y sus operaciones habituales son buscar, insertar, eliminar o iterar. Un objeto simple puede resultar más cómodo cuando se exige serialización directa a JSON. La elección depende del resto del diseño, no solo de qué tipo produce menos diagnósticos.

También importa el origen de las claves. Una entrada que venga de una URL o de un archivo no confiable puede coincidir con propiedades heredadas de un objeto común. Si se necesita consultar exclusivamente propiedades propias, verifica esa condición con `Object.hasOwn` o utiliza una estructura que no dependa del prototipo, como `Map`. La bandera descrita no reemplaza esas defensas.

## Record con un conjunto finito de claves

A veces sí sabemos qué claves existen. Por ejemplo, una tabla para convertir dos unidades conocidas puede representar ese contrato mediante una unión literal en lugar de aceptar cualquier cadena.

```ts
type Unit = 'm' | 'cm';

const factor: Record<Unit, number> = {
  m: 1,
  cm: 100,
};

function convertToBase(unit: Unit): number {
  return factor[unit];
}
```

Con el tipo de clave exacto, el acceso no necesita convertirse en opcional, siempre que las dos propiedades obligatorias estén realmente definidas. Si el código recibe una cadena externa, todavía tiene que comprobar si representa una de esas unidades antes de llevarla a esa función.

```ts
function isUnit(value: string): value is Unit {
  return value === 'm' || value === 'cm';
}
```

Hacer una aserción `value as Unit` sin comprobarlo solo elimina la advertencia del compilador. No demuestra que exista la clave en ejecución. El artículo sobre [satisfies frente a as y anotación explícita](/posts/typescript-satisfies-vs-as-anotacion/) explica cómo mantener comprobaciones de estructura sin perder información inferida por el compilador.

A veces el conjunto de claves posibles es finito, pero no todas se conocen al mismo tiempo. Una selección de filtros configurables podría representar `Partial<Record<Filter, Setting>>`. En tal caso, la ausencia es parte del contrato aunque las claves permitidas estén enumeradas. Convertirlo en un Record obligatorio mediante una aserción para que TypeScript no muestre errores ocultaría precisamente la condición que se pretende expresar.

La opción no exige utilizar estructuras complicadas en sitios que sí cuentan con una garantía real. Lo que hace es estimular que esa garantía quede reflejada en el tipo de dato y no se fabrique a partir de una suposición de quien escribió el acceso.

## El caso más ruidoso: los arreglos

La lectura de un índice numérico dentro de un arreglo también queda afectada. Incluso una iteración cuya condición compara el índice con la longitud del arreglo puede producir un error del compilador en el cuerpo del bucle.

```ts
for (let i = 0; i < products.length; i++) {
  console.log(products[i].name);
}
```

Una estrategia directa consiste en iterar sobre los propios valores cuando no se necesita el índice. Esto elimina la condición de acceso aleatorio.

```ts
for (const product of products) {
  console.log(product.name);
}
```

Si hace falta el índice, pueden utilizarse `entries()` o métodos de recorrido adecuados al escenario. Ten en cuenta que JavaScript permite arreglos dispersos con posiciones vacías; la bandera no convierte todos los tipos de iteradores y callbacks en tipos que representen cada caso de un arreglo disperso. Cuando los datos externos pueden contener agujeros, valores nulos o formas inesperadas, hay que normalizarlos o validarlos antes de tratarlos como una lista densa de productos.

Si el propósito es elegir el primer elemento de una lista, se puede comprobar ese valor específicamente:

```ts
const first = products[0];
if (first === undefined) {
  // La lista no tiene un primer producto utilizable.
} else {
  console.log(first.name);
}
```

El operador `?.` es otra opción cuando el resultado ausente es legítimo, pero no debe utilizarse para ocultar un invariante importante. Por ejemplo, sumar `item?.count ?? 0` tiene sentido si ausencia significa cero para ese cálculo. No resulta apropiado en una operación de stock donde la ausencia del elemento implica que el catálogo está desincronizado.

En escenarios con una estructura de longitud conocida y tipos concretos por posición, una tupla expresa ese contrato. Una variable de tipo `[number, string]` tiene un número definido en el índice cero y una cadena definida en el índice uno. No hace falta modelar cada acceso como indefinido.

Para un arreglo necesariamente no vacío, un tipo como `[T, ...T[]]` puede expresar que existe al menos el primer elemento. Eso no garantiza todas las posiciones posteriores y no permite tratar una respuesta arbitraria como no vacía sin verificarla. La restricción es útil cuando el dominio de verdad puede producir una lista no vacía y la construcción del valor se controla.

## Qué sucedió al compilar los ejemplos

El laboratorio utilizó TypeScript 5.9.3 en una carpeta aislada. El archivo inseguro contenía estas tres lecturas:

```ts title="indexed-bad.ts"
type Product = { name: string; count: number };
declare const byId: Record<string, Product>;
declare const values: Product[];
declare const code: string;

const name: string = byId[code].name;
const first: number = values[0].count;
for (let i = 0; i < values.length; i++) {
  const count: number = values[i].count;
}
```

Se ejecutó primero el compilador con `--strict --noEmit --lib es2022`. El proceso terminó con código cero. Después se pasó la misma configuración añadiendo `--noUncheckedIndexedAccess`.

El segundo proceso terminó con código dos y los tres accesos señalados recibieron el diagnóstico TS2532, que indica que el objeto puede ser indefinido. No hubo cambios de ejecución de JavaScript, puesto que la prueba únicamente realizó la comprobación de tipos y no emitió código.

El ejemplo corregido usó una comprobación explícita del producto buscado, iteración por valor y acceso comprobado a la primera posición. Incluyó además dos casos de datos conocidos, un Record de unión finita y una tupla. Compiló con la bandera activada y código de retorno cero.

```ts title="indexed-good.ts"
type Product = { name: string; count: number };
declare const byId: Record<string, Product>;
declare const values: Product[];
declare const code: string;

const product = byId[code];
const name: string = product === undefined ? 'missing' : product.name;
for (const value of values) {
  const count: number = value.count;
}
const first = values[0];
const count = first === undefined ? null : first.count;

const units: Record<'m' | 'cm', number> = { m: 1, cm: 100 };
const known: number = units.cm;

const fixed: [number, string] = [1, 'demo'];
const zero: number = fixed[0];
export {};
```

Para reproducirlo, instala TypeScript 5.9.3 en una carpeta temporal y ejecuta:

```bash
npx tsc --noEmit --strict --lib es2022 indexed-bad.ts
npx tsc --noEmit --strict --noUncheckedIndexedAccess \
  --lib es2022 indexed-bad.ts
npx tsc --noEmit --strict --noUncheckedIndexedAccess \
  --lib es2022 indexed-good.ts
```

La prueba no utilizó una aplicación Angular, un servidor remoto ni interfaces reales. Su utilidad es demostrar exactamente qué accesos cambian de contrato bajo esa opción y cómo se puede recuperar un código que expresa la ausencia. No demuestra cuántos errores de un producto real se evitarían al activar la bandera.

## Una estrategia de adopción para un repositorio grande

En un sistema existente, activar la opción puede producir muchos diagnósticos de golpe. Si el proyecto tiene varias aplicaciones o bibliotecas, una estrategia reversible consiste en habilitar la bandera en una configuración de migración que extienda el tsconfig habitual de un módulo. Compila primero el código sin cambiar la opción y conserva el recuento; después compila con la bandera para identificar regresiones y clasificar cada acceso.

Los errores no necesitan todos la misma solución. En algunos sitios habrá que reforzar un tipo de dominio; en otros, devolver una unión que represente una búsqueda fallida; en otros, cambiar un bucle o validar un JSON de entrada. Una categoría especial es aquella donde existe una garantía dinámica demostrable que TypeScript no puede seguir. Una función de aserción que compruebe esa garantía en ejecución puede ser útil; añadir una aserción de no nulidad sin verificación no es equivalente.

También conviene revisar la interacción con otras opciones del compilador. `noPropertyAccessFromIndexSignature` ayuda a distinguir el acceso a propiedades declaradas del acceso a claves dinámicas. `exactOptionalPropertyTypes` modifica el contrato de las propiedades opcionales y sus asignaciones. Son opciones relacionadas, pero no intercambiables. Activarlas todas y mezclar sus correcciones en un solo cambio dificulta identificar qué condición de tipos se está reparando.

El paso final consiste en añadir pruebas de los casos ausentes que motivaron las correcciones. Prueba un identificador que ya no esté presente, una colección vacía, una ruta externa inválida y un dato recibido que no cumpla el esquema. No basta con que TypeScript acepte el código: el comportamiento ante esos casos debe corresponder a la intención del producto.

La bandera `noUncheckedIndexedAccess` resulta valiosa porque obliga a hacer una pregunta que el tipo de una colección dinámica no podía responder por sí solo: ¿qué ocurre si la posición o la clave no existe? Cuando la respuesta queda explícita en el diseño del dominio y en las pruebas, la configuración deja de ser una lista de errores por silenciar y se convierte en una forma concreta de mejorar la frontera entre el código y sus datos.
