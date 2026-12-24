Una compilación de Vite puede acabar sin errores y, aun así, no entregar todos los archivos que esperaba el sistema que la consume. Un recurso pequeño puede tener dos usos: formar parte de un módulo JavaScript, donde una URL de datos resulta suficiente, y ser una entrada explícita de producción, donde necesitamos disponer del archivo físico. La decisión de incrustarlo no debería borrar el segundo uso.

[Vite 8.4.6](https://github.com/vitejs/vite/releases/tag/v8.4.6), publicado el 24 de diciembre de 2026 a las 05:12 UTC (00:12 de Colombia), corrige precisamente esa distinción. En una comparación con la versión 8.4.5, conseguimos que una entrada `note.txt?url` no generara el archivo en la versión anterior. Con el mismo recurso, configuración y orden de carga, la nueva versión sí lo emitió. No es un cambio general de los límites de tamaño: afecta a cómo se decide y se reutiliza el resultado de las peticiones de recursos.

Ejecutamos cuatro compilaciones aisladas con Node.js 24.24.0, npm 11.21.3 y las dos versiones exactas de Vite. Cambiamos el orden de carga del módulo de entrada y del módulo ordinario mediante un complemento mínimo. Diez aserciones comprobaron la URL de datos, la existencia de la salida y, cuando correspondía, su contenido. No evaluamos la carga en un navegador, la latencia de red, los complementos de frameworks concretos ni la totalidad de las correcciones de este lanzamiento.

## Una misma tarjeta puede necesitar dos formatos de entrega

La gestión de recursos estáticos de Vite convierte importaciones de imágenes, fuentes y otros archivos en referencias que pueden utilizarse desde una aplicación. Para archivos pequeños puede elegir una representación `data:` que contiene los datos directamente dentro de la URL. Para otros decide emitir un archivo con un nombre que incorpora una huella de su contenido.

Esa optimización funciona bien para un icono de una página o una textura pequeña que solo tiene sentido dentro de un componente. Pero un proceso editorial, una aplicación estática o un complemento de empaquetado también pueden declarar explícitamente un archivo como entrada independiente. Por ejemplo, una nota para descargar, un recurso auxiliar para un cliente que no carga el JavaScript principal o una imagen que un sistema de plantillas debe distribuir por separado.

Un ejemplo simplificado de una aplicación que solo necesita una URL es:

```js
import notaUrl from './note.txt?url';

const enlace = document.querySelector('a');
enlace.href = notaUrl;
```

Aunque el nombre de la consulta diga `url`, eso no implica necesariamente que Vite deba crear una ruta de archivo independiente. La importación solicita una URL utilizable. La decisión de incorporarla como datos o dejarla como una ruta de producción es otra cuestión.

Ahora imagina un complemento que declara `note.txt?url` como entrada del empaquetador, mientras otro módulo solicita el mismo archivo. En ese caso, hay una diferencia importante entre «construir una URL de este recurso» y «emitir este recurso como artefacto». La forma de entrega tiene que conservar el contrato de cada consumidor.

La propia [guía de recursos estáticos de Vite](https://vite.dev/guide/assets.html) explica cómo se transforman las referencias y cómo recurrir a políticas explícitas. Antes de intervenir en la configuración global, es útil distinguir si lo que falta realmente es el archivo, la referencia o una correspondencia entre el nombre original y el nombre de producción.

## Dos correcciones relacionadas

Las notas de lanzamiento incluyen dos reparaciones independientes pero complementarias:

- [PR #24278](https://github.com/vitejs/vite/pull/24278): conserva la identidad del módulo cargado para determinar si la entrada debe emitir un recurso. Una consulta utilizada para indicar que se quiere una URL puede desaparecer durante la obtención del identificador del archivo. El identificador original del módulo es necesario para saber si es una entrada.
- [PR #24384](https://github.com/vitejs/vite/pull/24384): divide la caché de URLs construidas según la política de incrustación. Si dos peticiones para el mismo recurso requieren resultados distintos, una no debe heredar indiscriminadamente lo que la otra consiguió antes.

La relación entre ambos cambios es un buen ejemplo de una caché que necesita representar una decisión de negocio. La clave no puede componerse únicamente de la identidad del recurso si el resultado también depende de cómo se pide. Una caché que conserva una versión incorporada y otra emitida por separado permite compartir resultados equivalentes sin mezclar los incompatibles.

La primera corrección se puede reproducir desde la API pública de compilación, sin modificar el código fuente de Vite. El laboratorio que sigue verifica el resultado observable de una entrada y una importación ordinaria, en dos órdenes. No aísla el efecto de cada cambio a nivel de commit ni ejecuta directamente las funciones internas que prueban todas las políticas de caché.

## Reproducir la diferencia con dos instalaciones

Crea una carpeta de pruebas nueva, fuera de cualquier repositorio de producción. Instala ambas versiones mediante alias de npm:

```bash
mkdir prueba-vite-assets
cd prueba-vite-assets
npm init -y
npm install --save-exact vite-old@npm:vite@8.4.5 vite-new@npm:vite@8.4.6
```

Los alias permiten comparar el mismo escenario sin sustituir una dependencia entre ejecuciones. Guarda este código como `lab.mjs`. El recurso contiene nueve bytes y la configuración establece explícitamente un límite de 4096 bytes para la incorporación automática. No hay una página HTML ni un framework que introduzca configuraciones adicionales.

```js title="lab.mjs"
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('fixture');
await mkdir(root,{recursive:true});
const asset = resolve(root, 'note.txt');
await writeFile(asset, 'hola vite');
const entry = asset+'?url';
for (const pkg of ['vite-old','vite-new']) {
  const {build,version} = await import(pkg);
  for (const entryFirst of [false,true]) {
    let imported;
    const capture = async function(id) {
      if (id === entry) imported=(await this.load({id:asset})).code;
    };
    const output = await build({
      root, configFile:false, logLevel:'silent',
      build:{write:false,assetsInlineLimit:4096,rolldownOptions:{input:entry}},
      plugins:[{name:'capture-normal-import',enforce:'pre',
        load:entryFirst?undefined:capture,
        transform:entryFirst?function(_,id){return capture.call(this,id)}:undefined
      }]
    });
    const assets=output.output.filter(x=>x.type==='asset' && x.originalFileNames.includes('note.txt'));
    assert.equal(imported, 'export default '+JSON.stringify('data:text/plain;base64,'+Buffer.from('hola vite').toString('base64')));
    assert.equal(assets.length, version==='8.4.6'?1:0);
    if (assets.length) assert.equal(Buffer.from(assets[0].source).toString(),'hola vite');
    console.log(version,entryFirst,JSON.stringify({imported, files:assets.map(x=>x.fileName)}));
  }
}
```

Ejecuta `node lab.mjs`. La opción `write: false` permite inspeccionar la colección de salidas generadas sin tener que limpiar una carpeta `dist` entre pruebas. No se publica ningún archivo en Internet.

El complemento captura el resultado de cargar el recurso ordinario antes o después de cargar la entrada. Los métodos `load` y `transform` representan fases distintas de la carga. El propósito no es recomendar que una aplicación utilice esos métodos para todos sus recursos, sino controlar el orden de un escenario que normalmente puede depender del grafo de módulos y los complementos.

Las pruebas comparan el contenido real, no una simple coincidencia de extensiones. Es posible emitir más clases de archivos en una compilación, por lo que filtramos las salidas de tipo `asset` que conservan `note.txt` entre sus nombres originales.

## Resultados

En las cuatro ejecuciones, el módulo ordinario devolvió `data:text/plain;base64,aG9sYSB2aXRl`, que corresponde al texto original. La diferencia apareció al revisar la lista de recursos físicos:

| Versión | Orden de carga | Importación ordinaria | Archivo emitido |
| --- | --- | --- | --- |
| 8.4.5 | Ordinario primero | URL de datos | No |
| 8.4.5 | Entrada primero | URL de datos | No |
| 8.4.6 | Ordinario primero | URL de datos | Sí |
| 8.4.6 | Entrada primero | URL de datos | Sí |

En la versión nueva, el nombre obtenido en los dos órdenes fue `assets/note-C8R8r3q7.txt`. Las dos salidas físicas contenían exactamente `hola vite`. Las diez comprobaciones pasaron: dos por compilación para la URL importada y el número de archivos, más una para el contenido de cada archivo generado en la versión nueva.

El nombre con huella se muestra como evidencia de esta compilación específica; no conviene convertirlo en una expectativa permanente de una prueba. El algoritmo, la configuración de rutas o una versión posterior del empaquetador pueden modificarlo aunque la entrega siga siendo correcta.

También hay un resultado negativo importante: incluso cuando la salida de la versión 8.4.5 estaba incompleta, la compilación no lanzó una excepción. Si la automatización solo verifica el código de salida del comando, puede aprobar una entrega que no cumple el contrato para un consumidor. Y si la prueba solo inspecciona la importación ordinaria, tampoco detectará el problema: esa importación funciona en ambas versiones.

## Aplicar la corrección a un proyecto real

Primero conviene identificar qué versión utiliza efectivamente el proyecto:

```bash
npm ls vite
```

Un framework puede resolver Vite como dependencia indirecta. Puede haber varias instalaciones simultáneas. La actualización debe llegar a la instancia que construye los recursos en cuestión, no simplemente añadir una versión nueva a otro lugar del árbol.

Después, revisa si existen entradas que son recursos estáticos, no solamente páginas HTML o archivos JavaScript. En Vite 8, las opciones de Rolldown permiten configurar entradas de compilación. También puede haber complementos que introduzcan entradas programáticamente. Busca estas configuraciones y las referencias a `?url` que coincidan con los archivos faltantes.

Si un archivo debería existir por contrato, añade una prueba sobre la salida. Por ejemplo, comprueba que la lista de artefactos contiene una entrada cuyo nombre de origen es el esperado y cuyos bytes corresponden a la fuente. Para una prueba con salida escrita en disco, comprueba además que el archivo aparece en el directorio generado por el proyecto y que el consumidor utiliza la URL que corresponde al nombre construido.

Cuando el archivo se distribuye a través de una CDN o un proveedor de alojamiento estático, añade una verificación separada después de desplegar. La presencia de un artefacto en la salida local no demuestra que el servicio lo haya publicado. Un error en el prefijo base, una regla del servidor o una exclusión durante la copia puede causar incidencias distintas a este fallo de compilación.

## ¿Actualizar o cambiar el modo de entregar el archivo?

Si la versión del framework no permite todavía consumir el parche, existen alternativas que dependen del contrato de la aplicación:

| Alternativa | Ventaja | Límite |
| --- | --- | --- |
| Actualizar a una versión compatible que incluya la corrección | Preserva las decisiones normales de compilación | Requiere validar el árbol de dependencias y los complementos |
| Solicitar una referencia con `?no-inline` | Expresa la necesidad del archivo independiente en el uso concreto | Cambia la referencia de ese consumidor; no garantiza por sí sola otros contratos de entrada |
| Usar el directorio público para un archivo con nombre estable | Permite entregar una ruta conocida sin importarla como módulo | Pierde el cambio automático de nombre por contenido y requiere una política de caché adecuada |
| Reducir globalmente `assetsInlineLimit` | Evita la incorporación automática de muchos recursos pequeños | Cambia el comportamiento de numerosos archivos no relacionados |

La documentación de [opciones de compilación](https://vite.dev/config/build-options) explica el umbral y su alcance. En modo biblioteca existen reglas diferentes: no debe asumirse que bajar el límite a cero produce el mismo resultado en todos los contextos. Tampoco basta con mover cualquier recurso al directorio público si su consumidor depende de la transformación o de la huella de contenido que proporciona el empaquetador.

Estas alternativas no se ejecutaron en el laboratorio. Son decisiones de integración, no resultados adicionales de las cuatro compilaciones.

La actualización tiene especial interés para equipos que combinan distintos tipos de entradas y complementos de compilación. Para una página que solo importa un icono desde un componente, el comportamiento normal puede no haber mostrado ningún defecto. El criterio para justificar el cambio no es el tamaño del archivo en sí mismo: es si además de representar sus bytes dentro de una URL, el proyecto se comprometió a entregar un artefacto independiente.
