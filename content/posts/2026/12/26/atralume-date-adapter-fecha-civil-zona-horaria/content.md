Si un formulario permite elegir el 1 de enero de 2026, la fecha no debería convertirse en el 31 de diciembre al abrir el mismo registro desde otro país. El problema suele aparecer cuando el contrato promete un día del calendario, pero el código lo transporta como un instante de tiempo. En el caso de Atralume, su adaptador nativo ofrece una distinción útil: construye un `Date` que representa un día local, lo normaliza al mediodía y proporciona una serialización explícita de año, mes y día. Es esa última operación, no el mediodía por sí solo, la que permite transportar el resultado como una fecha civil.

Revisamos el código público del [adaptador nativo de Atralume](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/calendar/src/lib/adapters/date-adapter.ts), fijado al commit `e0e6b764`, y ejecutamos el archivo real con Node.js 24.24.0, Angular 22.2.4 y TypeScript 6.0.3 en tres zonas horarias. Pasaron 22 aserciones por zona, 66 en total. Algunas documentan límites importantes: la serialización ISO del instante aún puede cambiar de día, la entrada localizada no es un validador estricto de formato y sumar un mes dos veces no equivale siempre a sumar dos meses de una vez. No se ejecutó una aplicación Angular ni se simularon interacciones con el calendario en un navegador.

## Primero decide qué representa el dato

Hay fechas que son instantes y otras que son días civiles. Una cita a una hora concreta requiere una zona horaria o un instante asociado a una zona según las reglas del dominio. Una fecha de nacimiento, en cambio, puede ser simplemente un año, mes y día. Si un contrato de una API define un vencimiento el último día de febrero sin establecer una hora, inventar medianoche UTC para aparentemente uniformar los datos añade una interpretación que el usuario no eligió.

La distinción afecta al cálculo, no solo a la presentación. La diferencia entre las fechas de un viaje puede requerir días del calendario; la diferencia entre dos registros de inicio y fin de una tarea puede requerir segundos transcurridos. El mismo componente visual puede recibir ambas clases de datos, pero eso no las convierte en datos equivalentes.

| Caso | Información que debe conservarse | Ejemplo de representación |
| --- | --- | --- |
| Fecha seleccionada en un calendario | Año, mes y día | `2026-01-01` |
| Ejecución de una tarea ya registrada | Instante exacto | `2026-01-01T17:00:00.000Z` |
| Cita que se celebra a una hora local | Fecha, hora, zona y política para casos ambiguos | `2026-03-07`, `12:00`, `America/New_York` |

El valor de un control HTML de fecha también separa la representación normalizada de lo que se muestra al usuario; el [estándar HTML para el estado Date](https://html.spec.whatwg.org/multipage/input.html#date-state-(type=date)) define sus propias reglas para una fecha sin hora. Esto no implica que todos los componentes personalizados deban emitir cadenas del mismo modo, sino que la frontera entre la interfaz y el modelo merece una definición explícita.

## Por qué Date puede mostrar ayer aunque la entrada diga hoy

La [especificación ECMAScript 2026](https://tc39.es/ecma262/2026/multipage/numbers-and-dates.html#sec-date.parse) establece cómo interpretar las formas reconocidas de fecha y hora. Si la forma contiene solo la fecha y no incluye un desplazamiento, se interpreta como UTC. Por eso `new Date('2026-01-01')` es medianoche UTC del 1 de enero. En Bogotá ese instante cae todavía en el 31 de diciembre de 2025.

La confusión aumenta cuando se usa la operación inversa sin cuestionar el contrato:

```js
const salida = new Date(2026, 0, 1, 12).toISOString().slice(0, 10);
```

El fragmento extrae el día UTC del instante. En Bogotá coincide con el día local; en Kiritimati, que está catorce horas por delante de UTC, el mediodía local del 1 de enero corresponde a las diez de la noche UTC del día anterior. Un test hecho únicamente en Colombia no detectaría ese segundo problema.

No basta con cambiar la hora fijada para confiar en la serialización ISO. Siempre habrá casos en los que el día UTC e incluso el año UTC sean distintos de los componentes locales. Si el usuario selecciona una fecha civil, el dato que sale del componente debe incluir los campos del calendario de interés, no derivarse truncando una representación UTC.

## La decisión que expone Atralume

[Atralume](https://atralume.osmanjimenez.dev/?path=/story/advanced-forms-calendar--playground) es una biblioteca pública de componentes Angular. Su entrada secundaria de calendario [exporta tanto el contrato genérico como la implementación nativa](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/calendar/src/index.ts). El contrato contiene operaciones como `create`, `parse`, `compare`, `addDays`, `addMonths` y `serialize`. La interfaz es interesante porque permite estudiar la aritmética y la conversión sin arrastrar los componentes de presentación.

La implementación construye un objeto nuevo a partir de `new Date(0)`, establece las 12 horas locales y después utiliza `setFullYear(year, month, day)`. Trabaja con meses indexados desde cero, igual que los constructores y getters locales de `Date`: enero es 0 y diciembre es 11. El uso del setter evita el significado histórico especial de los años entre 0 y 99 de ciertas formas del constructor numérico.

El método `serialize` toma `getFullYear()`, `getMonth() + 1` y `getDate()`, añadiendo ceros para obtener una cadena de año, mes y día. El método `compare` compara los componentes locales en ese orden, en vez de comparar milisegundos. Dos valores que representan el mismo día con horas distintas se consideran iguales dentro de esa operación.

Hay que distinguir esta clase del componente. Al leer el [código de AtralumeCalendar](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/calendar/src/lib/components/calendar/calendar.component.ts), se observa que las conversiones del calendario visible pasan por `TuiDay.fromLocalNativeDate` y `toLocalNativeDate` de Taiga UI, y que la API pública usa `Date` o un rango de fechas nativas. No encontramos que ese componente delegue esas conversiones directamente en `AtralumeNativeDateAdapter`. Analizar el adaptador exportado no demuestra que todo el calendario aplique automáticamente sus políticas de normalización. La comprobación de un formulario concreto debe incluir su conversión en la frontera con el contrato externo.

## Sumar un mes no es sumar treinta días

La otra decisión importante se ve al llevar el último día de enero a febrero. El setter nativo `setMonth()` puede dejar el día de mes original y normalizar el resultado desbordado hacia marzo, aunque el usuario espere quedarse en febrero.

El adaptador de Atralume calcula primero el día 1 del mes destino. Después obtiene cuántos días tiene ese mes y selecciona el menor valor entre el día de origen y el máximo del destino. Para un año no bisiesto:

- El 31 de enero más un mes queda en el 28 de febrero.
- El 31 de marzo menos un mes queda también en el 28 de febrero.
- El 29 de febrero de 2024 más un año queda en el 28 de febrero de 2025.

La diferencia parece pequeña hasta que una aplicación maneja periodos recurrentes. Si añades un mes al 31 de enero y luego otro mes al resultado, acabas en el 28 de marzo. En cambio, si calculas dos meses desde el origen, llegas al 31 de marzo. Ambas salidas coinciden con la política implementada: cada operación utiliza el día del valor que recibe.

Para una interfaz que recorre meses, puede ser razonable utilizar el primer día de cada mes como estado visible y mantener por separado el día seleccionado. Para una recurrencia que debe suceder el último día de cada mes, guarda la regla de recurrencia, no solamente la fecha anterior. Si la regla significa el día 31 siempre que exista, conserva ese 31 como ancla aunque la ocurrencia de febrero se ajuste. Esto evita que un ajuste temporal cambie para siempre la intención original.

La suite pública de Atralume incluye [pruebas del adaptador](https://github.com/OsmanJimenez/Atralume/blob/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/calendar/src/lib/tests/date-adapter.spec.ts) sobre fechas inválidas, meses cortos y años bisiestos. El laboratorio de este artículo amplía esos controles con zonas, entradas ambiguas y operaciones repetidas.

## Los cambios de horario pueden alterar las horas transcurridas

Añadir un día civil no siempre agrega 24 horas. El método `addDays` delega en `create` con el día local desplazado, por lo que conserva la política del mediodía. En Nueva York, del mediodía del 7 de marzo de 2026 al mediodía del 8 de marzo de 2026 hay un cambio de horario de verano. En la ejecución que hicimos, la diferencia fue de 23 horas. El día civil resultante fue el esperado.

En Bogotá el mismo cálculo dio 24 horas. También dio 24 horas en Kiritimati. No hay contradicción: la fecha de destino se obtiene de los componentes del calendario y la duración depende de las reglas de la zona.

El mediodía es una decisión práctica para evitar muchos saltos horarios durante la madrugada. No constituye una demostración de que cada fecha histórica exista en todos los husos; ha habido cambios legales de zona que suprimen días completos. Tampoco soluciona el cambio de hora que un sistema de eventos deba representar de forma exacta. Para esa clase de problemas, hay que modelar la hora y la zona y decidir cómo resolver las horas ambiguas o inexistentes, como explicamos en la guía sobre [horas ambiguas y el atributo fold de Python](/posts/python-zoneinfo-fold-hora-ambigua/).

## Qué comprobamos y cómo repetirlo

Clonamos el repositorio público y copiamos el archivo `date-adapter.ts` sin modificar su implementación a un directorio temporal. Instalamos Angular Core 22.2.4 y TypeScript 6.0.3, versiones declaradas en el proyecto fijado al commit. Se transpiló el archivo fuente con `transpileModule`, objetivo ES2022, módulos ESNext y decoradores de TypeScript habilitados. Esto conserva el código funcional y usa el decorador real de Angular. No sustituimos las funciones de calendario por nuestro propio modelo.

Estos son los resultados observados con Node.js 24.24.0, ICU 78.3 y tzdb 2026e:

| Zona del proceso | Día local de Date a partir de la cadena ISO | Instante ISO del mediodía creado por el adaptador | `serialize` |
| --- | --- | --- | --- |
| America/Bogota | 2025-12-31 | 2026-01-01T17:00:00.000Z | 2026-01-01 |
| America/New_York | 2025-12-31 | 2026-01-01T17:00:00.000Z | 2026-01-01 |
| Pacific/Kiritimati | 2026-01-01 | 2025-12-31T22:00:00.000Z | 2026-01-01 |

Para reproducir una parte central de las comprobaciones en un entorno de terminal compatible con Bash, crea un laboratorio nuevo. No necesitas alojar una aplicación ni modificar el repositorio de Atralume:

```bash
mkdir atralume-date-lab
cd atralume-date-lab
npm init -y
npm install --save-exact @angular/core@22.2.4 typescript@6.0.3
curl -fL \
  https://raw.githubusercontent.com/OsmanJimenez/Atralume/e0e6b76445ca6aa65310a889386a3fa3b0d13b15/libs/angular/calendar/src/lib/adapters/date-adapter.ts \
  -o date-adapter.ts
```

```js title="compile.mjs"
import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync('date-adapter.ts', 'utf8');
const result = ts.transpileModule(src, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    experimentalDecorators: true
  },
  reportDiagnostics: true
});
if (result.diagnostics.length) throw Error('Error de transpilación');
writeFileSync('date-adapter.mjs', result.outputText);
```

El programa siguiente reproduce parte del conjunto de aserciones que ejecutamos, incluyendo tanto los resultados esperados como las diferencias que muestran las limitaciones de los métodos.

```js title="lab.mjs"
import assert from 'node:assert/strict';
import { AtralumeNativeDateAdapter } from './date-adapter.mjs';

const a = new AtralumeNativeDateAdapter('es-CO', 1);
const s = date => a.serialize(date);
const input = '2026-01-01';
const value = a.parse(input);
const east = process.env.TZ === 'Pacific/Kiritimati';

assert.equal(s(value), input);
assert.equal(value.getHours(), 12);

assert.equal(s(new Date(input)),
  east ? '2026-01-01' : '2025-12-31');
assert.equal(value.toISOString().slice(0, 10),
  east ? '2025-12-31' : input);

assert.equal(a.parse('2026-02-29'), null);
assert.equal(s(a.parse('2024-02-29')), '2024-02-29');

const january = a.create(2026, 0, 31);
assert.equal(s(a.addMonths(january, 1)), '2026-02-28');
assert.equal(s(a.addMonths(a.addMonths(january, 1), 1)), '2026-03-28');
assert.equal(s(a.addMonths(january, 2)), '2026-03-31');

const march7 = a.create(2026, 2, 7);
const march8 = a.addDays(march7, 1);
assert.equal(s(march8), '2026-03-08');
assert.equal(
  (march8 - march7) / 3_600_000,
  process.env.TZ === 'America/New_York' ? 23 : 24
);

assert.equal(s(a.parse('02/03/2026', 'es-CO')), '2026-03-02');
assert.equal(s(a.parse('02/03/2026', 'en-US')), '2026-02-03');

console.log(process.env.TZ, s(value), value.toISOString());
```

```bash
node compile.mjs
for z in America/Bogota America/New_York Pacific/Kiritimati; do
  TZ="$z" node lab.mjs
done
```

Completamos además las pruebas de fechas con mes fuera de rango, comparación de horas diferentes dentro del mismo día, comienzo de semana configurable, normalización de fechas inválidas con `create` y el formato de otros calendarios. No es un benchmark ni un resultado de compatibilidad universal: la zona que usa Node y la base de datos de zonas pueden ser diferentes de las de un dispositivo móvil real.

## Una fecha localizada no significa cualquier formato

En el caso del adaptador estudiado, `parse('2026-02-29')` devuelve `null`. Aunque `create(2026, 1, 29)` podría normalizar el día desbordado de febrero hacia marzo, `parse` vuelve a comprobar que coincidan los tres componentes. La validación funciona porque compara el resultado con la intención original. Invocar solamente `create` no hace esa validación: comprobamos que `create(2026, 1, 30)` acaba en `2026-03-02`.

Cuando el texto no coincide con su expresión regular ISO, el método busca tres grupos de dígitos y usa [Intl.DateTimeFormat.formatToParts](https://tc39.es/ecma402/2026/#sec-intl.datetimeformat.prototype.formattoparts) para deducir el orden de los campos de la configuración regional. Así, `02/03/2026` se interpreta como 2 de marzo para `es-CO` y como 3 de febrero para `en-US`.

Esa heurística concreta tiene dos límites que conviene verificar antes de reutilizarla en una aplicación. Primero, acepta separadores no numéricos bastante flexibles: en nuestra prueba, `abc 31 x 10 y 2026 z` se interpretó como 31 de octubre, no como error. No es adecuado si el contrato de entrada exige exactamente barras, dos dígitos por campo o ausencia de texto circundante.

Segundo, formato y aritmética no tienen por qué utilizar el mismo calendario. En las versiones de ICU probadas, al formatear el 31 de octubre de 2026 con `th-TH`, el resultado fue `31/10/2569`, correspondiente al calendario budista. Pasar esa cadena localizada otra vez al parser produjo el año civil gregoriano 2569. Los resultados demuestran que el adaptador actual no asegura una conversión reversible para cualquier configuración regional. El orden de los campos no sustituye la equivalencia de calendarios.

Una evolución razonable para un contrato estrictamente gregoriano sería fijar el calendario a `gregory` también en el formateo y la deducción del orden, definir las variantes de texto aceptadas y verificar cada una. Es una propuesta, no un cambio implementado ni probado en el repositorio. La alternativa de aceptar nativamente varios calendarios requiere diseñar conversiones y contratos que preserven su significado, no intercambiar solo el nombre de la configuración regional.

## Diseña la frontera sin convertir texto localizado en almacenamiento

Para una aplicación que ya utiliza un calendario con valores nativos de `Date`, la alternativa de menor impacto puede ser conservar ese tipo exclusivamente dentro del componente y convertirlo a fecha civil antes de guardarlo. Usa un tipo de dominio validado de año, mes y día o una cadena canónica validada y define cómo construir la fecha local cuando el usuario vuelva a editarla.

La siguiente variante del límite de persistencia es orientativa; no forma parte de Atralume. Su objetivo es evitar que un consumidor pueda entregar una hora o una cadena localizada como si fuera una fecha canónica.

```ts
export function asCivilDate(
  raw: string,
  adapter: AtralumeNativeDateAdapter,
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new Error('Se esperaba YYYY-MM-DD');
  }
  const date = adapter.parse(raw);
  if (!date || adapter.serialize(date) !== raw) {
    throw new Error('Fecha civil inválida');
  }
  return raw;
}
```

En el lado que envía datos al servidor, utiliza la salida de `serialize` para un valor de calendario válido. El ejemplo restringe conscientemente el contrato a años expresados con cuatro dígitos; si el producto admite otro rango, debe documentarlo y probarlo. Evita usar la fecha local del servidor para reinterpretar una fecha civil y verifica que el tipo de almacenamiento elegido no la convierta en un instante.

Otra posibilidad conceptual es un tipo que represente directamente una fecha sin hora ni zona, como [Temporal.PlainDate](https://tc39.es/proposal-temporal/docs/plaindate.html). Su separación explícita entre calendario e instante reduce las conversiones implícitas, pero introducirlo en una aplicación requiere evaluar soporte en los motores objetivo, dependencias y compatibilidad con los componentes que aún esperan `Date`. El laboratorio anterior no ejecutó Temporal ni comparó sus implementaciones.

Al revisar un PR donde aparece una fecha conviene buscar tres operaciones especialmente fáciles de confundir: `new Date(cadenaISO)`, `toISOString().slice(0, 10)` y aritmética de días a partir de milisegundos. Ninguna es incorrecta en sí misma. Cada una es incorrecta cuando el significado del dato exige otra representación. Esta revisión se puede combinar con pruebas de contratos de API como las descritas en [validar JSON en pruebas HTTP de Angular](/posts/angular-pruebas-contratos-http-validar-json/).

En el adaptador público de Atralume encontramos una separación concreta de las operaciones de calendario respecto a la presentación y una política explícita para los meses cortos. El punto clave al integrarlo no es normalizar todo al mediodía, sino mantener el día civil como dato independiente cuando cruza la frontera del componente, y tratar las limitaciones del parser y las políticas de recurrencia como parte del contrato.
