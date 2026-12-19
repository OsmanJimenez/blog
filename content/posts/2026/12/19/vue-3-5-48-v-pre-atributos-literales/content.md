Si utilizas Vue para documentar componentes, mostrar fragmentos de plantillas o conservar atributos literales, **Vue 3.5.48 corrige un detalle observable de `v-pre`**: el compilador deja de eliminar el separador `:` de determinadas directivas escritas dentro de una zona que no debe interpretarlas. El parche estable se publicó el 18 de diciembre de 2026, quince días después de la 3.5.47.

No necesitas migrar a la rama 3.6 para recibir esta corrección. Es un cambio de mantenimiento en la serie 3.5, no una nueva API ni una razón para reescribir tus componentes. En una prueba realizada con las versiones exactas del compilador de ambas publicaciones, dos variantes que perdían los dos puntos en 3.5.47 conservaron su nombre original en 3.5.48. Los otros tres controles mantuvieron su comportamiento.

## El problema que resuelve la actualización

La directiva `v-pre` permite saltar la interpretación de la sintaxis especial de Vue en un elemento y sus descendientes. Si estás creando un catálogo de ejemplos, puedes querer presentar `{{ label }}` sin obtener el valor de una variable del componente. Es una necesidad diferente de renderizar una expresión una sola vez.

Imagina una plantilla de documentación con este fragmento:

```html
<span v-pre v-bind:title="value">{{ label }}</span>
```

La expectativa no es que Vue calcule el atributo `title` a partir de `value`, sino conservar `v-bind:title` como nombre literal. Tampoco debe sustituir el texto entre llaves. El detalle es relevante cuando se consulta el código generado, se examinan los nodos que produce el compilador o se prueban transformaciones de plantillas.

En la versión anterior, cuando `v-pre` aparecía antes de esa forma larga de la directiva, el compilador construía un atributo llamado `v-bindtitle`. El texto entre llaves continuaba intacto. No era un fallo general de la interpolación, y tampoco ocurría necesariamente cuando se escribían los mismos atributos en otro orden.

El [cambio exacto del compilador](https://github.com/vuejs/core/commit/c38f697f17840716c2ce6cdaba26ed7853b1c1e3) resuelve la discrepancia conservando la porción completa del texto fuente al finalizar el nombre de un atributo literal. En lugar de construirlo concatenando por separado el nombre, el argumento y los modificadores, toma el nombre tal como está escrito. El mismo cambio añade pruebas de atributos con argumentos, modificadores, distintos órdenes y duplicados. Fuera de `v-pre`, el parser sigue tratando las directivas como instrucciones.

## Reproduce la diferencia sin crear una aplicación

Para decidir si el parche te afecta, no hace falta montar todo un entorno de desarrollo de Vue. La corrección está en el compilador de plantillas. Puedes comparar directamente los árboles sintácticos que produce y el JavaScript que genera.

En el laboratorio aislado se utilizó Node.js 24.24.0, npm 11.21.3 y dos versiones de `@vue/compiler-dom`. Utiliza una carpeta vacía y los alias de npm para que convivan sin modificar las dependencias de tu proyecto:

```bash
npm init -y
npm install --save-exact --no-audit --no-fund \
  old@npm:@vue/compiler-dom@3.5.47 \
  new@npm:@vue/compiler-dom@3.5.48

npm ls old new @vue/compiler-core
```

El último comando es importante: comprueba la versión efectiva del compilador común detrás de cada paquete. En la ejecución editorial, el alias `old` utilizó `@vue/compiler-core` 3.5.47 y `new` utilizó la 3.5.48.

Guarda este archivo como `prueba.cjs`:

```js
const assert = require('node:assert/strict');

const casos = [
  ['orden', '<span v-pre v-bind:title="value">{{ label }}</span>'],
  ['orden inverso', '<span v-bind:title="value" v-pre>{{ label }}</span>'],
  ['descendiente', '<div v-pre><span v-on:click="open">{{ label }}</span></div>'],
  ['abreviatura', '<span v-pre :title="value">{{ label }}</span>'],
  ['normal', '<span v-bind:title="value">{{ label }}</span>'],
];

for (const alias of ['old', 'new']) {
  const compiler = require(alias);
  for (const [name, source] of casos) {
    const root = compiler.parse(source);
    const element = name === 'descendiente'
      ? root.children[0].children[0] : root.children[0];
    const prop = element.props[0];
    const attribute = prop.rawName ?? prop.name;
    const kind = prop.rawName ? 'directiva' : 'literal';
    const code = compiler.compile(source, { mode: 'module' }).code;
    if (name !== 'normal') {
      assert.equal(element.children[0].content, '{{ label }}');
      assert.ok(code.includes(JSON.stringify(attribute)));
    } else {
      assert.ok(code.includes('title: _ctx.value'));
      assert.ok(code.includes('_toDisplayString(_ctx.label)'));
    }
    console.log(alias, name, attribute, kind);
  }
}
```

Ejecuta `node prueba.cjs`. El script inspecciona un elemento o su descendiente y verifica la naturaleza de la propiedad y el texto generado. La comparación no depende de los nombres de los ayudantes internos ni de la posición de cada línea de la función renderizada.

### Resultados observados

| Variante | Vue 3.5.47 | Vue 3.5.48 |
| --- | --- | --- |
| `v-pre` antes de `v-bind:title` | `v-bindtitle` literal | `v-bind:title` literal |
| `v-pre` después de `v-bind:title` | `v-bind:title` literal | `v-bind:title` literal |
| Descendiente con `v-on:click` | `v-onclick` literal | `v-on:click` literal |
| `v-pre` con `:title` | `:title` literal | `:title` literal |
| `v-bind:title` sin `v-pre` | Directiva | Directiva |

Las diez iteraciones terminaron sin errores de aserción. En las ocho que contenían `v-pre`, el contenido `{{ label }}` permaneció literal; las dos iteraciones normales generaron el acceso dinámico a `_ctx.value` y la interpolación de `_ctx.label`. La diferencia de nombres de atributo también quedó reflejada en el código generado por cada versión.

El resultado permite identificar dos variantes afectadas, no afirmar que todos los usos de `v-pre` estaban rotos. El orden inverso y la abreviatura sirvieron de controles negativos: cambiar la versión no debía inventar una diferencia donde no la había.

La prueba se centró en el compilador de plantillas y no ejecutó una aplicación completa en navegador, ni midió tiempos de renderizado o consumo. Tampoco prueba la serialización final de cualquier combinación de atributos HTML o SVG. Para un componente real, conserva las pruebas de integración que ya cubran el DOM que necesita tu aplicación.

## Cuándo usar v-pre y cuándo otro mecanismo

Hay una diferencia entre preservar la sintaxis de una plantilla y mostrar su código fuente. Si las etiquetas de tu ejemplo deben verse como texto, la solución suele ser una cadena escapada que se presenta con interpolación dentro de `code` o `pre`. La directiva `v-pre` no transforma las etiquetas HTML en texto: evita que Vue interprete su sintaxis especial. Una página de documentación que necesite copiar un ejemplo entero debería probar no solo el aspecto del ejemplo, sino también el contenido que llega al portapapeles.

Por otra parte, `v-once` permite renderizar el resultado inicial de una expresión y conservarlo en actualizaciones posteriores. No sirve para mostrar las llaves de interpolación literalmente. Y si el valor del fragmento debe actualizarse con otras variables, la interpolación normal es la opción más sencilla.

No utilices `v-pre` como sustituto de un mecanismo de escape o saneamiento de HTML proporcionado por terceros. El hecho de que Vue no compile las directivas de una zona no convierte automáticamente su marcado en datos de texto.

## Cómo incorporar el parche a tu proyecto

El [registro de cambios fijado en v3.5.48](https://raw.githubusercontent.com/vuejs/core/v3.5.48/CHANGELOG.md) incluye también correcciones de hidratación, Suspense, compatibilidad y tipos; por ejemplo, restaura el estado de visualización de `v-show` tras la hidratación y evita reasignar ciertos valores de contenido cuando no cambian. El ajuste de `v-pre` es solo uno de sus cambios. No usamos el pequeño laboratorio anterior para certificar esos demás comportamientos.

Si mantienes una aplicación Vue 3.5, verifica primero qué versión instalaste realmente:

```bash
npm ls vue @vue/compiler-sfc @vue/compiler-dom
```

La dependencia declarada con un rango compatible puede no coincidir con la que está fijada en el archivo de bloqueo. Para una aplicación gestionada con npm que declare `vue` directamente, una actualización exacta se puede preparar en una rama de mantenimiento mediante `npm install --save-exact vue@3.5.48`. Respeta las restricciones y convenciones de tu proyecto si las dependencias forman parte de un framework superior, como un metaframework que gestione sus propias versiones de Vue. No añadas dependencias directas de compilador solo porque las usaste en este experimento.

Compara el cambio del archivo de bloqueo y ejecuta la compilación de producción y las pruebas. Si tienes ejemplos literales, incluye explícitamente una forma larga antes de `v-pre`, una después y una en un descendiente. Conserva además un control sin `v-pre` para detectar la pérdida accidental de comportamiento dinámico. Si trabajas con renderizado en servidor, añade una comprobación de hidratación de las rutas afectadas; la prueba estática no sustituye esa verificación.

Si alguna de las pruebas falla tras la actualización, reproduce el problema en una dependencia aislada como en este artículo. Así podrás distinguir un cambio del núcleo de los problemas de integración de tu aplicación. La ventaja de usar versiones exactas en el laboratorio es que otra persona puede repetir la investigación mañana sin instalar por accidente una revisión distinta.

**Decisión práctica:** una plantilla que usa `v-pre` para conservar nombres literales con argumentos tiene un motivo concreto para probar Vue 3.5.48. Si no usa esta directiva, revisa el resto del parche según las necesidades de tu proyecto. No hace falta perseguir una versión preliminar para recibir la reparación ni aplicar soluciones de orden de atributos cuando la versión corregida esté disponible.

## Fuentes

- [Vue Core: publicación estable v3.5.48](https://github.com/vuejs/core/releases/tag/v3.5.48)
- [Vue Core: changelog fijado en v3.5.48](https://raw.githubusercontent.com/vuejs/core/v3.5.48/CHANGELOG.md)
- [Commit de la corrección de v-pre](https://github.com/vuejs/core/commit/c38f697f17840716c2ce6cdaba26ed7853b1c1e3)
- [Vue: directivas integradas, referencia de v-pre](https://vuejs.org/api/built-in-directives)
- [Registro npm: @vue/compiler-dom 3.5.48](https://registry.npmjs.org/@vue%2fcompiler-dom/3.5.48)
