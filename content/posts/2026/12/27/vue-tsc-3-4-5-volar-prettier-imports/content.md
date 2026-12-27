Si después de actualizar `vue-tsc` Prettier sigue formateando tus componentes, pero deja de ordenar las importaciones y de eliminar las que no se usan, revisa la versión del servicio de lenguaje antes de reinstalar el editor. **Vue Language Tools 3.4.5, publicado el 26 de diciembre de 2026**, introduce un cambio de interfaz en Volar que afecta a `prettier-plugin-organize-imports`. La comprobación del tipo de una plantilla puede seguir funcionando aunque falle silenciosamente la organización de imports.

En nuestro laboratorio, con las versiones exactas 3.4.4 y 3.4.5 de `vue-tsc`, los archivos TypeScript convencionales se organizaron correctamente en ambos casos. Con los componentes `.vue`, la versión anterior eliminó un import innecesario y conservó el componente utilizado únicamente en la plantilla; la actualización conservó también el import innecesario, sin emitir un error. No se cambió la versión de Vue, de TypeScript, de Prettier ni del plugin.

La recomendación inmediata es concreta: si dependes de `prettier-plugin-organize-imports` para los componentes Vue, conserva temporalmente `vue-tsc` 3.4.4 y verifica el arreglo antes de actualizarlo. Si solo utilizas la extensión oficial de Vue o la comprobación de tipos independiente, no hay motivo para aplicar esa restricción de manera indiscriminada.

## Qué cambió y por qué una actualización menor puede afectar otra herramienta

La [publicación oficial de Vue Language Tools 3.4.5](https://github.com/vuejs/language-tools/releases/tag/v3.4.5) enumera correcciones en la interpretación de plantillas, metadatos de componentes, tipos de `defineModel` y el servidor de lenguaje. Su cambio transversal es la transición de Volar.js 2.4 a 2.5, implementada en el [PR 6537](https://github.com/vuejs/language-tools/pull/6537).

No estamos ante una nueva versión del motor que ejecuta los componentes en el navegador. `vue-tsc` permite analizar tipos con conocimiento de los componentes de archivo único de Vue. La [guía oficial de Vue y TypeScript](https://vuejs.org/guide/typescript/overview.html) distingue esta herramienta de la transformación del código que realizan los sistemas de construcción. El servicio de lenguaje también interviene en las ayudas del editor: inferencia, diagnósticos, referencias y transformaciones asistidas.

Prettier, en cambio, tiene la responsabilidad inicial de producir una representación formateada del código. Organizar importaciones es una operación distinta: no basta con ajustar espacios y comillas para saber si un símbolo se utiliza. El [plugin de organización de imports](https://github.com/simonhaenisch/prettier-plugin-organize-imports) emplea el servicio de lenguaje de TypeScript para determinar los cambios, y obtiene el conocimiento adicional de Vue mediante los paquetes que instala `vue-tsc`.

En el registro de npm comprobamos que el paquete 3.4.5 ya estaba publicado a las 09:02 UTC del 26 de diciembre, mientras que el tag de GitHub muestra el lanzamiento a las 09:11. Es una versión de `vue-tsc` sin sufijo de prepublicación, pero una de sus dependencias, `@volar/typescript`, está fijada a `2.5.0-alpha.3`. No hay que presentar esa dependencia como una versión estable de Volar 2.5. La versión 3.4.4 fija `@volar/typescript` a 2.4.35. Esta diferencia se puede verificar en los manifiestos del [paquete anterior](https://registry.npmjs.org/vue-tsc/3.4.4) y del [nuevo](https://registry.npmjs.org/vue-tsc/3.4.5).

| Pieza | Responsabilidad | Versión en la prueba anterior | Versión en la prueba nueva |
| --- | --- | --- | --- |
| Vue | Ejecución y compilación de componentes | 3.5.48 | 3.5.48 |
| TypeScript | Tipos y operaciones del servicio de lenguaje | 5.9.3 | 5.9.3 |
| Prettier | Formato de código | 3.6.2 | 3.6.2 |
| Plugin de imports | Solicitar cambios en las importaciones | 4.3.0 | 4.3.0 |
| vue-tsc | Conocimiento de los componentes Vue | 3.4.4 | 3.4.5 |
| @volar/typescript | Integración con el servicio de lenguaje | 2.4.35 | 2.5.0-alpha.3 |

Si una actualización modifica el contrato que usa otra dependencia, ambas herramientas pueden estar instaladas de forma válida desde el punto de vista del gestor de paquetes y aun así no colaborar correctamente. Es una dependencia de comportamiento, no necesariamente una dependencia de ejecución de tu aplicación.

## El mecanismo del fallo silencioso

El plugin 4.3.0 selecciona un servicio diferente según el tipo de archivo. Para un `.ts` convencional, utiliza el servicio de lenguaje de TypeScript; para un `.vue`, lo adapta con los componentes de Vue y Volar. La actualización de `vue-tsc` no altera ese primer camino, por lo que organizar los imports de un archivo `.ts` puede dar una falsa sensación de normalidad.

En las instalaciones examinadas, la implementación de Volar 2.4 recibe un objeto de lenguaje al inicializar el proxy. La 2.5 necesita funciones que permitan resolver el código de servicio y sus diagnósticos. También modifica la interfaz utilizada al decorar el host del servicio de lenguaje. El plugin instalado sigue ofreciendo los argumentos del diseño anterior.

El [PR 165 del propio plugin](https://github.com/simonhaenisch/prettier-plugin-organize-imports/pull/165) identifica estas diferencias y propone adaptar las dos llamadas a las interfaces de Volar 2.5. Al escribir este artículo, seguía abierto: no es correcto anunciar un arreglo publicado simplemente porque existe código propuesto. Esa distinción importa si tu CI instala versiones desde el registro, no desde una rama de desarrollo.

El síntoma resulta especialmente confuso porque un componente puede recibir los espacios, las comillas y los puntos y coma que esperabas. Solo faltan las ediciones de importaciones. Una prueba que se limite a verificar el código de salida de Prettier no demuestra que el plugin haya realizado su trabajo, y una comprobación de tipos exitosa tampoco es suficiente.

## Reproduce el caso con dos instalaciones aisladas

Realizamos las pruebas en Linux con Node.js 24.24.0 y npm 11.21.3. Los ejemplos son sintéticos y no contienen datos ni código de una aplicación real. Crearemos dos directorios, cada uno con su propio manifiesto y lockfile. Así evitamos que una resolución compartida de dependencias esconda qué versión de Volar está utilizando cada prueba.

```bash
mkdir vue-tsc-lab
cd vue-tsc-lab
for version in 3.4.4 3.4.5; do
  mkdir "$version"
  (
    cd "$version"
    npm init -y
    npm install --save-exact --ignore-scripts --no-audit --no-fund \
      vue@3.5.48 typescript@5.9.3 prettier@3.6.2 \
      prettier-plugin-organize-imports@4.3.0 \
      "vue-tsc@$version"
    npm ls vue-tsc @volar/typescript
  )
done
```

Las opciones de instalación se utilizaron en este laboratorio desechable para fijar el conjunto de dependencias y no introducir scripts de instalación en la prueba. No representan una obligación de desactivarlos en proyectos reales que los necesiten. Comprueba que el árbol instalado coincide con la tabla anterior y conserva ambos lockfiles si quieres repetir el resultado posterior a otro lanzamiento.

Crea los mismos archivos en los dos directorios. En `Demo.vue`, el valor `doubled` depende de `computed` y de `ref`, pero nunca utiliza `watch`.

```vue title="Demo.vue"
<script setup lang="ts">
import {watch, ref, computed} from 'vue'
const count = ref(1)
const doubled = computed(() => count.value * 2)
</script>
<template><p>{{ doubled }}</p></template>
```

Prepara un control equivalente que no requiera interpretar una plantilla Vue. Exportamos `doubled` para que exista un uso observable del valor calculado.

```ts title="control.ts"
import {watch, ref, computed} from 'vue'
const count = ref(1)
export const doubled = computed(() => count.value * 2)
```

El tercer caso protege contra una corrección demasiado agresiva. En `Badge.vue`, crea una plantilla que muestre un indicador fijo. En `TemplateOnly.vue`, `Badge` solo aparece en el template y `watch` no tiene ningún uso.

```vue title="Badge.vue"
<template><span>ready</span></template>
```

```vue title="TemplateOnly.vue"
<script setup lang="ts">
import { watch } from 'vue'
import Badge from './Badge.vue'
</script>
<template><Badge /></template>
```

También necesitamos un proyecto de TypeScript mínimo, sin cargar tipos de otros paquetes del sistema ni exigir reglas de estilo para los imports no utilizados. Esto permite aislar el objetivo de la prueba sin confundirlo con una regla del compilador.

```json title="tsconfig.json"
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "skipLibCheck": true,
    "types": []
  },
  "include": ["*.vue", "*.ts"]
}
```

Desde el directorio superior, una ejecución sin plugin actúa como control de la parte puramente estética. Una segunda solicita explícitamente la organización. La salida se guarda fuera de cada proyecto y no modifica los archivos de entrada.

```bash
for version in 3.4.4 3.4.5; do
  (
    cd "$version"
    for file in Demo.vue control.ts TemplateOnly.vue; do
      ./node_modules/.bin/prettier "$file" \
        > "../$version-$file-plain.out"
      ./node_modules/.bin/prettier \
        --plugin prettier-plugin-organize-imports "$file" \
        > "../$version-$file-plugin.out"
    done
    ./node_modules/.bin/vue-tsc --noEmit
  )
done
```

La [documentación de plugins de Prettier](https://prettier.io/docs/plugins) describe cómo cargarlos desde la CLI. Declarar `--plugin` reduce el riesgo de que la comparación pruebe solamente el formateador por no haber configurado correctamente la extensión.

## Resultados: el código de salida no revela la diferencia

Todas las ejecuciones de formato de los tres archivos terminaron con código 0 y salida de error vacía. En los dos proyectos, `vue-tsc --noEmit` terminó correctamente antes y después de sumar el caso de un componente importado solo en la plantilla. El cambio apareció al examinar el contenido producido:

| Caso | 3.4.4 + plugin | 3.4.5 + plugin |
| --- | --- | --- |
| Demo.vue | Elimina watch, ordena y conserva computed y ref | Mantiene los tres imports sin ordenarlos |
| control.ts | Elimina watch y ordena computed y ref | Elimina watch y ordena computed y ref |
| TemplateOnly.vue | Elimina watch y conserva Badge | Conserva watch y Badge |
| Comprobación de tipos | Éxito | Éxito |

En 3.4.4, el primer componente contenía esta importación después del formato:

```ts
import { computed, ref } from "vue";
```

En 3.4.5, permanecía la secuencia original, aunque las comillas y espacios sí reflejaban el formato de Prettier:

```ts
import { watch, ref, computed } from "vue";
```

Para los dos casos `.vue`, el resultado con el plugin en 3.4.5 era idéntico al generado sin él. En el archivo `.ts` se mantuvo el comportamiento anterior. Las 40 aserciones del laboratorio comprobaron las salidas, los archivos de error, la diferencia frente al control, la conservación de los imports utilizados y los comprobantes de tipos.

Para comprobar el efecto sobre una CI, añadimos cuatro aserciones a partir de una copia que ya había pasado por Prettier sin plugin. Crea el archivo `FormatCheck.vue` a partir de esa salida en cada directorio y solicita una comprobación sin escritura:

```bash
cp "../3.4.4-Demo.vue-plain.out" FormatCheck.vue
./node_modules/.bin/prettier --plugin prettier-plugin-organize-imports \
  --check FormatCheck.vue
```

Repite en el otro directorio, cambiando el origen a `../3.4.5-Demo.vue-plain.out`. En la versión anterior, la comprobación devolvió código 1 porque todavía faltaba organizar el import. En la nueva devolvió código 0, indicando que el archivo cumplía el formato; `watch` seguía presente antes y después de la comprobación. En total, los 44 controles del laboratorio se cumplieron. El proceso de CI puede, por tanto, aceptar código que habría rechazado antes, aunque sus comandos no hayan cambiado.

Se trata de una pérdida de funcionalidad específica, no de una prueba de que el compilador de Vue o todo Volar estén dañados. Tampoco se midió memoria en el editor, se probó la extensión de VS Code o se ejecutaron las aplicaciones en un navegador.

## Qué hacer según tu proyecto

Si el plugin forma parte de tu flujo para los archivos Vue, fija temporalmente la versión compatible. En un proyecto que utiliza npm, una modificación explícita sería la siguiente:

```bash
npm install --save-dev --save-exact vue-tsc@3.4.4
npm ls vue-tsc @volar/typescript
npm run type-check
```

El último comando presupone que existe un script con ese nombre; si tu proyecto lo llama de otra forma, utiliza su comprobación habitual. Revisa el diff de `package.json` y `package-lock.json` y confirma que no haya cambios ajenos. No recomendamos modificar directamente una versión anidada de Volar para intentar encajar dos contratos distintos, ya que el resto de `vue-tsc` puede requerir precisamente la interfaz nueva.

Si no dependes de la organización de imports en `.vue`, evalúa el lanzamiento en un entorno aislado y continúa con tu flujo. Puedes aprovechar los arreglos de inferencia de plantillas o metadatos si se relacionan con tu aplicación. El equipo de Vue Language Tools advierte, además, incompatibilidades de resolución con algunos paquetes que todavía declaran Volar 2.4, entre ellos `rolldown-plugin-dts` y `vue-sfc-transformer`. Es una incidencia diferente: un gestor de paquetes puede rechazar el árbol antes de ejecutar Prettier.

La documentación del lanzamiento contempla omitir las restricciones de dependencias pares como medida provisional para determinados paquetes. No lo conviertas en una configuración global del proyecto, porque omite comprobaciones que también podrían representar incompatibilidades auténticas. Si una instalación rechaza el árbol, lee qué paquete solicita qué rango, comprueba si existe una combinación publicada y evalúa su prueba de integración. No se comprobó aquí el comportamiento de esos otros plugins ni la generación de declaraciones de tipos.

Otra opción es separar el formato de la organización. Prettier podría encargarse del primero mientras el equipo adopta una herramienta que analice los componentes. Eso requiere comprobar que las reglas seleccionadas cubren los imports en el template, evitar que dos herramientas produzcan transformaciones contradictorias y acordar qué operaciones pueden eliminar declaraciones. Cambiar de herramienta por un parche transitorio puede provocar más modificaciones que esperar una versión compatible.

Si necesitas mantener un plugin propio para Volar o un editor integrado, el problema afecta a otro nivel. El PR de migración describe las funciones que sustituyen argumentos anteriores y nuevas responsabilidades para los plugins que dependen de opciones de compilación. Evalúa el tipo y la firma efectiva instalada, no solo el nombre de cada función. El ejemplo de esta guía pertenece a un consumidor existente, no verifica una adaptación personalizada.

## Convierte el síntoma en una prueba de actualización

El valor duradero de este incidente es disponer de un archivo de prueba cuyo resultado esperas conocer en todas las actualizaciones. El caso mínimo debe incluir al menos un símbolo sin utilizar y un componente que solo se utiliza desde la plantilla. El primero comprueba que la herramienta sigue eliminando lo innecesario; el segundo comprueba que entiende el contexto de Vue y no borra aquello que sí necesitas.

Una prueba de integración puede comparar el resultado de formatear esos archivos con un texto esperado, o analizar las importaciones que sobreviven si prefieres no acoplarla a la posición exacta de los puntos y coma. Un control `.ts` permite distinguir fallos específicos de Vue de fallos que afectan a todo el servicio TypeScript. No uses una condición tan débil como verificar que el proceso terminó: en este caso pasaría con ambas versiones.

Al actualizar nuevamente, comprueba primero el registro publicado del plugin, sus notas y el estado del [PR de compatibilidad](https://github.com/simonhaenisch/prettier-plugin-organize-imports/pull/165). Instala las versiones candidatas en otra carpeta y repite los tres casos, el análisis de tipos y las pruebas reales de tu aplicación. En CI, [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) permite reproducir la resolución guardada en el lockfile. No sustituye las aserciones de comportamiento, pero evita que se comparen árboles distintos sin advertirlo.

Un precedente útil en otro contexto es [Vue 3.5.48 y la conservación de atributos literales con v-pre](/posts/vue-3-5-48-v-pre-atributos-literales/): allí comparamos versiones del compilador; aquí medimos un consumidor del servicio de lenguaje. Son dos capas diferentes que pueden cambiar de manera independiente. La decisión de actualizar no debería depender solo de que una versión sea más reciente, sino de que el flujo específico que utilizas siga produciendo las transformaciones correctas.
