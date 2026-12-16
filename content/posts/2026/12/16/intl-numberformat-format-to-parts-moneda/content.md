Una tarjeta necesita mostrar el importe en grande y la moneda en un peso tipográfico más ligero. La solución no es recortar el último carácter de `Intl.NumberFormat().format()`: en Colombia el signo monetario puede ir antes de la cifra; en Alemania, después; en árabe, el texto puede incluir marcas de dirección que no se ven y que no conviene borrar. Usa `formatToParts()`, aplica un estilo únicamente a la parte `currency` y conserva el orden y el valor de todas las piezas, incluso las que parecen estar vacías.

La prueba de esta guía compara el mismo importe sintético en Node.js 24.24.0 con ICU 78.3. Comprueba que las partes reconstruyen exactamente el resultado de `format()` y que eliminar los literales cambia ese resultado. Comprueba texto y puntos de código, no cómo pronuncian la moneda los lectores de pantalla ni cómo se ve un entorno móvil. Esas dos pruebas siguen perteneciendo a la interfaz que integre el componente.

## El bug empieza al confundir texto con estructura

Imagina una tarjeta de saldo con el equivalente a 1.234,50 COP en negativo. El contrato recibe un importe y un código de moneda. La primera implementación para disminuir el tamaño del símbolo busca un espacio, divide la cadena en dos y aplica una clase al segundo fragmento. Funciona si la unidad queda al final y el separador es el espacio ASCII que buscó el código. En otra configuración, lo que termina más pequeño es la cifra; en una tercera, no se encuentra el separador. El parche suele consistir en aceptar más caracteres en la expresión regular. Aun si pasa la siguiente prueba, el código sigue adivinando algo que el formateador ya sabe.

La interfaz tiene en realidad tres decisiones separadas. La aplicación conoce **qué** representa la cantidad (COP, no «pesos» deducidos del símbolo). El formateador conoce **cómo** expresarla en un idioma y una región. El componente sabe **qué parte** quiere resaltar. Ninguno de los tres debería reconstruir lo que le corresponde al otro. La variante útil del requisito no dice «mueve la moneda a la derecha» sino «destaca la cifra manteniendo la convención local». Si el diseño exige una columna de códigos como en una tabla contable, ese es otro componente y tiene otro contrato.

En [ECMA-402](https://tc39.es/ecma402/2026/#sec-intl.numberformat.prototype.formattoparts), el resultado de `formatToParts()` es una secuencia de pares `type` y `value`. Puede haber varios componentes `integer` separados por `group`: el millar no es una sola pieza reconocible por índice. `decimal` y `fraction` representan otros subcomponentes; `minusSign` no tiene por qué ser el primer elemento; `literal` puede contener un espacio no separable o información de dirección. Para dar estilo al código o símbolo basta con identificar `currency`; no hace falta conocer de antemano todos los tipos.

## Reproduce el caso con cuatro configuraciones

Guarda el siguiente bloque como `moneda.mjs` y ejecuta `node moneda.mjs`. Se fijan dos decimales para comparar separadores sin que la escala implícita del formato monetario interfiera en el ejemplo. El negativo ayuda a encontrar los puntos de código que no aparecen al probar únicamente importes positivos.

```js title="moneda.mjs"
import assert from 'node:assert/strict';

const amount = -1234.5;
const locales = ['de-DE', 'es-CO', 'ar-EG', 'en-US'];

console.log(process.version, process.versions.icu);

for (const locale of locales) {
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const parts = formatter.formatToParts(amount);
  assert.equal(parts.map(part => part.value).join(''), formatter.format(amount));
  assert.notEqual(
    parts.filter(part => part.type !== 'literal').map(part => part.value).join(''),
    formatter.format(amount)
  );

  console.log(formatter.resolvedOptions().locale,
    formatter.resolvedOptions().numberingSystem,
    parts.map(({ type, value }) => type === 'literal'
      ? [type, [...value].map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase())]
      : [type, value]));
}
```

| Configuración resuelta | Dónde está la moneda | Literales observados | Dígitos |
| --- | --- | --- | --- |
| `de-DE` | Después, `COP` | `U+00A0` entre cifra y código | Latinos |
| `es-CO` | Antes, `$` | `U+00A0` entre símbolo y cifra | Latinos |
| `ar-EG` | Después, `COP` | `U+061C`, `U+200F` y `U+00A0` | Arábigo-índicos |
| `en-US` | Antes, `COP` | `U+00A0` entre código y cifra | Latinos |

Las dos aserciones pasaron para los cuatro casos. El primer literal de `ar-EG` fue una marca de letra árabe (`U+061C`); entre el signo menos y la cifra apareció una marca de derecha a izquierda (`U+200F`). El espacio del resto de la tabla no es `U+0020`. Por eso `split(' ')` no encuentra la frontera, y reemplazarlo por un patrón que borre todos los blancos tampoco conserva el resultado. Estas observaciones corresponden a las versiones del laboratorio. No son un catálogo universal de lo que devuelve cada navegador, servidor o actualización de datos regionales.

## Un componente que modifica estilo, no significado

En el DOM, construye un único tramo de texto con un nodo interno para la moneda. `bdi` aísla el importe como conjunto respecto de la oración circundante. No conviene aislar cada trozo del número por separado: el orden lógico y las marcas forman parte del importe completo. Usa el idioma de presentación conocido por la aplicación y añade cada pieza como texto, no como HTML analizado.

```js title="precio.js"
export function precio(amount, locale, currency) {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const label = document.createElement('bdi');
  label.lang = format.resolvedOptions().locale;
  for (const { type, value } of format.formatToParts(amount)) {
    if (type === 'currency') {
      const unit = document.createElement('span');
      unit.className = 'precio-moneda';
      unit.textContent = value;
      label.append(unit);
    } else {
      label.append(document.createTextNode(value));
    }
  }
  return label;
}
```

La implementación DOM es una propuesta de integración: el laboratorio anterior no probó su render. Para darle estilo empieza por `font-weight` o `font-size` en `.precio-moneda`, sin convertir el importe en un contenedor flex con un `gap`. El espacio visual no está ausente: lo aporta el literal. Un `gap` adicional altera también el caso en que la convención no inserta separación. Si no debe partirse en dos líneas por necesidad de diseño, evalúa la regla sobre el conjunto y revisa que las cifras largas sigan cabiendo a 320 px en lugar de ocultarlas. En interfaces densas también importa que el tamaño menor continúe siendo legible.

No escondas la moneda con `aria-hidden` solo por haberle aplicado estilo. Si la ocultas, el lector puede quedarse con una cifra sin unidad. Tampoco dupliques todo el texto en una etiqueta accesible sin probarlo: según el elemento que la reciba, no necesariamente sustituye el contenido como esperas. Verifica cómo se recorre la tarjeta con las tecnologías de asistencia que tu producto soporte. Si el estado negativo también tiene color, conserva su señal textual; no hagas del rojo la única forma de distinguir un saldo a favor de una deuda.

## Qué elegir cuando la interfaz necesita algo distinto

Si solo vas a mostrar una etiqueta o una celda sin estilos internos, **usa `format()`**: un único texto reduce el marcado y es más fácil de mantener. Usa `formatToParts()` cuando una decisión de presentación depende del papel de un fragmento, no para preparar todos los números de la aplicación «por si acaso». Para una tabla con muchas filas, reutiliza el formateador por combinación de idioma, moneda y opciones; una sola instancia puede formatear todos los importes que compartan esas decisiones. Mantén acotada una posible caché si las combinaciones vienen de entradas libres.

Si el producto permite comparar COP con USD, el símbolo puede ser ambiguo aun cuando la posición sea perfecta. El formato con `currencyDisplay: 'code'` es una elección explícita: puede expresar la moneda como código, sin forzarlo a ir a la derecha. Si la columna de unidad es realmente un campo distinto, construye la cifra con un formateador decimal y coloca la moneda del contrato en una celda propia con encabezado «Moneda». En ese diseño debes fijar la escala de la cifra según los requisitos del dato. No extraigas el importe filtrando la parte monetaria y luego limpiando el texto con `trim()`: los paréntesis de contabilidad, signos y espacios no constituyen una gramática fiable para ello.

Un campo editable es otro problema más. La salida de `formatToParts()` no convierte automáticamente texto libre en un importe válido. El resultado puede afectar las cifras de visualización por redondeo y no está diseñado para recuperar el valor original. Mantén el valor canónico separado del texto mostrado; valida la escala, el signo y la moneda antes de formatear. En flujos monetarios, decide con el contrato cómo preservar precisión, por ejemplo unidades menores enteras o un tipo decimal. La prueba usa 1234,5 porque permite aislar el problema de presentación, no porque `Number` sea la solución para cualquier operación monetaria.

## Verifica el contrato antes de hacer snapshots

El primer criterio automatizable es que el texto del nodo final sea exactamente igual al obtenido con el mismo formateador. Úsalo tanto para un negativo como para cero y positivo. Que la parte estilizada sea justamente la devuelta como `currency` es un segundo criterio independiente: detectar el símbolo por una cadena fija puede funcionar en la primera región y fallar cuando se cambie a `currencyDisplay: 'code'`. Incluye al menos una región con el símbolo antes y otra después, más un importe en un sistema de escritura de derecha a izquierda dentro de una página de izquierda a derecha. En un chequeo visual añade signos negativos, cantidades de muchos dígitos y el código de moneda de mayor longitud que admita la interfaz.

Evita que todas las pruebas dependan de un snapshot byte a byte del símbolo o espacio de una versión de ICU. Distingue invariantes del componente (reconstrucción, atribución, ausencia de reordenamiento manual) de contratos visuales concretos que justifican fijar versiones y revisar cambios. Si el servidor difiere del navegador, registra ambos resultados de `resolvedOptions()` y verifica la configuración regional explícita, las opciones de redondeo y los datos ICU antes de retocar el DOM. Un problema entre render inicial e hidratación no siempre procede del framework: la misma llamada sin idioma explícito puede elegir configuraciones predeterminadas distintas.

La decisión cabe en una regla: si solo necesitas mostrar, usa el texto completo; si necesitas vestir una pieza, usa las partes; y si necesitas guardar, calcular o interpretar una entrada, trabaja con el valor fuente y su moneda, no con el texto formateado.

### Qué registrar si el bug solo aparece en el dispositivo de otra persona

Pide una reproducción con un importe inventado y captura el idioma solicitado, el idioma que devolvió el formateador y el sistema de numeración resuelto. Un listado de partes con puntos de código vale más que una captura aislada: permite saber si el símbolo llegó en el sitio correcto y la interfaz lo movió, o si se escogió otra configuración antes de pintar. Si la parte es correcta pero el dibujo no, prueba la misma cadena en un nodo sin estilos y compara ambos resultados en el contexto de dirección original. Así puedes decidir si la corrección corresponde al contrato de datos, al formato regional o a la composición visual, sin tocar los tres a la vez. Tampoco necesitas guardar saldos reales ni datos del usuario en los registros para investigar este problema.


## Fuentes

- [MDN: Intl.NumberFormat](https://developer.mozilla.org/es/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat)
- [WHATWG: El elemento bdi](https://html.spec.whatwg.org/multipage/text-level-semantics.html#the-bdi-element)
