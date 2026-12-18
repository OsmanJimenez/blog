Al convertir un CSV a JSON en Fluxen, desactiva el tipado automático si necesitas conservar identificadores como `00073`. Si lo dejas activo, ese valor se convierte en el número `73`; el JSON ya no contiene los ceros y no puede recuperarlos por sí solo. En cambio, para una tabla pequeña de cantidades y valores booleanos escritos como `true` o `false`, el tipado automático puede producir directamente el tipo que necesita el siguiente programa. La diferencia no está en la extensión del archivo, sino en lo que cada columna representa.

Este caso revisa el código público de Fluxen en el commit `b2da97532fe17c1efd4cf0a8b13499535405bfb4`. El [sitio publicado](https://osmanjimenez.github.io/Fluxen/) respondió HTTP 200. En Node 24.24.0 ejecutamos primero una copia de la regla y después el conversor completo con los dos archivos de lógica del commit sin modificaciones, usando Papa Parse 5.7.1, la versión fijada en el archivo de bloqueo. Ambas pruebas emplearon datos sintéticos; no probamos el control en la interfaz ni verificamos que la compilación publicada coincidiera con el commit.

## Dónde cambia el tipo

El [componente de CSV a JSON](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/features/data/csv-to-json/csv-to-json.component.ts) mantiene el contenido en una señal y la opción de tipado en otra. La salida JSON es un valor calculado que llama a `convertCsvToJson` con ambos valores. La opción empieza activa. Eso permite que una persona cambie la interpretación sin editar el texto de entrada: el mismo CSV se convierte de nuevo con la otra política.

La [implementación de la conversión](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/features/data/csv-to-json/csv-to-json.logic.ts) toma una tabla ya separada y construye un objeto por fila. Cada encabezado se recorta; si queda vacío, se genera una clave como `col_2`. Después, cada celda se conserva como texto o pasa por la regla de coerción. Al final, `JSON.stringify` serializa el arreglo con sangría. El [lector compartido de CSV](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/infrastructure/data/csv-helpers.ts) usa Papa Parse antes de dar ese paso; no corta las filas con una llamada directa a `split(',')`. La separación importa: no confundas reconocer una coma dentro de comillas con decidir si una celda representa un número.

El archivo de entrada no lleva un contrato de tipos para cada campo. Un código de oficina y una cantidad pueden tener exactamente los mismos caracteres y significar cosas distintas. Si necesitas un monto decimal exacto para un sistema externo, tampoco basta con reconocer una secuencia de dígitos: hay que decidir cómo se transporta la precisión. Esto vale aunque la interfaz muestre los datos en una tabla que parezca correcta.

## Un ejemplo que revela lo que se pierde

Usa un archivo inventado, no datos de clientes. Esta fila no tiene nombres reales ni números que provengan de un sistema existente:

```csv
codigo,cantidad,activo,activo_mayus,referencia,notacion,nota
00073,2.50,false,FALSE,9007199254740993,1e3,
```

En la prueba local se suministró tanto cada celda por separado a la regla como el CSV completo a la función publicada. El resultado distingue pérdidas de representación, pérdida de precisión y casos que se quedan como texto:

| Celda de origen | Con tipado automático, salida observada | Sin tipado automático, salida observada |
| --- | --- | --- |
| `00073` | Número `73` | Cadena `"00073"` |
| `2.50` | Número `2.5` | Cadena `"2.50"` |
| `false` | Booleano `false` | Cadena `"false"` |
| `FALSE` | Cadena `"FALSE"` | Cadena `"FALSE"` |
| `9007199254740993` | Número `9007199254740992` | Cadena `"9007199254740993"` |
| `1e3` | Cadena `"1e3"` | Cadena `"1e3"` |
| Celda vacía | Cadena vacía | Cadena vacía |

La columna de la derecha contiene los valores observados en la conversión completa sin coerción. No implica que se preserven todos los bytes del archivo. El lector recorta el texto completo al comenzar, descarta líneas vacías y separa comillas y delimitadores. Al pasar a JSON se está cambiando la forma de representar la tabla, no archivando una copia exacta del CSV.

El caso del entero largo es distinto de los ceros. Aunque más adelante decidas que el campo será un identificador de texto, convertir el número redondeado a cadena no recupera el dígito original. En la prueba de Node, `9007199254740993` se convirtió en `9007199254740992`. El límite de enteros seguros de JavaScript es `9007199254740991`. Por eso conviene conservar como texto referencias largas, números de seguimiento o claves de inventario, incluso cuando visualmente solo contienen dígitos.

## Prueba la regla sin depender de una compilación del sitio

Puedes reproducir la prueba con este archivo local `regla.mjs`. Replica la coerción de celdas del commit indicado y compara los valores obtenidos. No reemplaza una prueba del separador CSV ni verifica la experiencia de descarga.

```js
import assert from 'node:assert/strict';

function interpretar(valor) {
  const texto = valor.trim();
  if (texto === '') return '';
  if (texto === 'true') return true;
  if (texto === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(texto)) return Number(texto);
  return valor;
}

const celdas = [
  '00073', '2.50', 'false', 'FALSE',
  '9007199254740993', '1e3', '',
];

const salida = celdas.map(interpretar);
assert.deepEqual(salida, [
  73, 2.5, false, 'FALSE', 9007199254740992, '1e3', '',
]);
console.log(JSON.stringify(salida));
```

En el laboratorio, `node regla.mjs` imprimió `[73,2.5,false,"FALSE",9007199254740992,"1e3",""]`. No usamos un archivo enorme ni medimos rendimiento. Para verificar también la interfaz, pega la fila sintética en la herramienta, lee la salida de la interfaz con la opción activa y vuelve a leerla con la opción desactivada. Si necesitas comparar tipos automáticamente, analiza ambos JSON y comprueba tanto el valor como `typeof`; mirar únicamente la vista de tabla puede ocultar la diferencia entre `false` y `"false"`.

## Revisa encabezados y celdas ausentes antes de publicar

Conservar texto no resuelve todos los casos. Como cada fila se convierte en un objeto, dos encabezados que quedan iguales después de recortar espacios apuntan a la misma propiedad. En el módulo revisado la asignación del segundo valor sustituye al primero. Por ejemplo, bajo la lectura del código, una entrada con `codigo, codigo` y los valores `00073,00074` no conserva ambos valores como dos propiedades independientes. Igual ocurre si un encabezado vacío genera `col_2` y otra columna ya usa esa clave. Revisa que los nombres sean únicos antes de exportar; si la duplicación es deliberada, una matriz con un arreglo separado de encabezados conserva mejor la estructura.

También puede importar si una columna vacía estaba presente o si la fila era más corta que el encabezado. El conversor usa `row[i] ?? ''` para construir cada propiedad, por lo que esos casos pueden terminar representados de la misma manera. No conviertas una celda vacía en un cero para completar una tabla. Decide antes si un campo faltante implica «desconocido», «no aplica» o «valor vacío». Si tu contrato exige distinguirlos, valida el ancho de la fila antes de armar el objeto.

Hay otro límite práctico: la función construye el arreglo de objetos y luego produce una cadena JSON. No es un conversor incremental que entregue cada fila según llega. No se midió un umbral seguro de tamaño; el costo depende de la cantidad de filas, la anchura de cada una y el dispositivo. Si trabajas con exportaciones grandes, separa primero una muestra representativa para decidir qué tipos y encabezados necesitas, y no extrapoles el buen funcionamiento de una fila al archivo completo.

## Elige una política que puedas probar

Para un intercambio puntual entre herramientas, conservar texto por defecto es una opción reversible: el consumidor puede convertir después las cantidades que sabe interpretar. Es menos cómodo si el destinatario exige números o booleanos desde el primer momento, porque obliga a acordar una transformación adicional. Aun así, es preferible cuando la tabla mezcla códigos, versiones y referencias con números de negocio.

Para una tabla homogénea de cantidades y banderas, el modo automático reduce trabajo. Antes de usarlo, incluye una fila con cantidad cero, un indicador `false` y algún campo vacío; los tres representan estados diferentes. Agrega un valor en mayúscula si el archivo puede venir de otro programa, porque la regla actual no convierte `FALSE` en booleano. El objetivo es decidir si ese comportamiento coincide con tu archivo, no ampliar la regla hasta convertir todo lo que parezca familiar.

Si la conversión se repetirá como paso de un proceso, una evolución posible es declarar tipos por columna. `codigo` sería texto, `cantidad` un número validado y `activo` una bandera con un conjunto explícito de entradas. Para dinero o decimales con escala significativa puedes transportar una cadena validada o una cantidad entera en unidades mínimas, según el contrato del receptor. Es una propuesta, no una función presente en el componente revisado. El costo es mantener ese esquema y tratar los errores, pero permite rechazar una referencia inesperadamente larga o un formato ambiguo en lugar de corregirlo en silencio.

El criterio de aceptación puede escribirse antes de instalar otra herramienta: **un identificador conserva exactamente su texto, una cantidad llega con el tipo acordado y una fila incompleta no se disfraza de dato válido**. Con un archivo sintético de unas pocas líneas puedes comprobar las tres cosas sin exponer datos reales ni depender de cómo aparece la tabla en pantalla.

## Contrasta la regla con el lector completo

La prueba de las celdas aísla una explicación; no detectaría una pérdida de datos que ocurriera antes, al separar cabeceras y filas. Por eso añadimos la prueba del módulo completo en una copia temporal: conserva las rutas relativas de `csv-to-json.logic.ts` y `csv-helpers.ts`, instala la versión fijada de `papaparse` y usa un cargador TypeScript como tsx. No hace falta levantar el servidor de Angular para comprobar este módulo puro. Guarda el siguiente archivo en la raíz de esa copia y ejecútalo con `node --import tsx check.ts` si has instalado tsx en ella.

```ts
import assert from 'node:assert/strict';
import { convertCsvToJson } from './src/app/features/data/csv-to-json/csv-to-json.logic.ts';

const csv = 'codigo,cantidad,activo,activo_mayus,referencia,notacion,nota\n' +
  '00073,2.50,false,FALSE,9007199254740993,1e3,';
assert.deepEqual(Object.values(JSON.parse(convertCsvToJson(csv, false))[0]),
  ['00073', '2.50', 'false', 'FALSE', '9007199254740993', '1e3', '']);
assert.deepEqual(Object.values(JSON.parse(convertCsvToJson(csv, true))[0]),
  [73, 2.5, false, 'FALSE', 9007199254740992, '1e3', '']);
assert.deepEqual(JSON.parse(convertCsvToJson('codigo,nota\n00073,"una coma, dentro"', false)),
  [{codigo: '00073', nota: 'una coma, dentro'}]);
assert.deepEqual(JSON.parse(convertCsvToJson('codigo,codigo\n00073,00074', false)),
  [{codigo: '00074'}]);
```

Las cuatro aserciones pasaron. El caso de la coma entre comillas verifica una tarea del lector y no solo de la regla de tipos. El caso de cabeceras repetidas es deliberadamente una constatación de una pérdida, no un requisito deseable: ambas columnas terminan con el mismo nombre de propiedad, así que el objeto conserva la segunda. No lo soluciona desactivar el tipado automático. Si estás integrando archivos de procedencias distintas, valida que las cabeceras permanezcan únicas una vez que se recortan los espacios; valida también la convención para las que tienen nombre vacío. Así sabrás si debes rechazar la fila o renombrar columnas con una política explícita antes de convertirla. Una evolución podría detectar esas colisiones y devolver un error que identifique la columna. Es una propuesta para el módulo, no una afirmación de que el sitio ya la incluya.

En una prueba de regresión, lleva por separado los casos de comillas, ceros a la izquierda y cabeceras repetidas. El primero debe conservar una nota con delimitador; el segundo debe conservar la identidad si se pidió texto; el tercero debe tener una respuesta diseñada y no un resultado escogido por accidente. No guardes una copia de datos reales para descubrir ninguno de ellos.

## Fuentes

- [Fluxen: lógica del conversor, revisión fijada](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/features/data/csv-to-json/csv-to-json.logic.ts)
- [Fluxen: componente de CSV a JSON, revisión fijada](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/features/data/csv-to-json/csv-to-json.component.ts)
- [Fluxen: lector de CSV, revisión fijada](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/infrastructure/data/csv-helpers.ts)
- [Fluxen: sitio público](https://osmanjimenez.github.io/Fluxen/)
- [Fluxen: bloqueo de dependencias revisado](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/package-lock.json)
