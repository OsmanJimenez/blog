Si después de actualizar a Storybook 10.6.11 aparece un `storybook.lock` en el directorio de configuración, no lo confundas con un nuevo archivo de dependencias. El parche estable publicado el 17 de diciembre de 2026 añade un registro de operaciones de Storybook: puede conservar la versión observada al arrancar, la versión de una instalación o actualización y las decisiones tomadas durante la configuración. No reemplaza `package-lock.json`, `pnpm-lock.yaml` ni `yarn.lock`.

La comparación en Linux usó los paquetes publicados 10.6.10 y 10.6.11. En los archivos de lanzamiento del primero no encontramos la cadena `storybook.lock`; en el segundo estaba en el código y en sus declaraciones de tipos. Con Node.js 24.24.0 comprobamos además la escritura inicial con la implementación publicada: creó un registro válido, no cambió la observación al intentar escribirla de nuevo y señaló un cambio manual con `checksumMatch: false`. Esta fue una prueba de la pieza interna en un directorio temporal, no la actualización completa de un proyecto ni una validación de todos los frameworks.

## Qué puede aparecer en el archivo

Las [notas de 10.6.11](https://github.com/storybookjs/storybook/releases/tag/v10.6.11) anuncian el registro y el [cambio integrado](https://github.com/storybookjs/storybook/pull/38347) distingue las rutas que lo alimentan. En la primera observación desde un punto de ejecución como `storybook dev` o `storybook build`, puede crearse `firstSeen` si no hay archivo. El registro de instalación o actualización puede guardar `projectVersion` y decisiones. No esperes que todos los campos aparezcan en un proyecto que acaba de recibir el parche: dependen de qué comandos se ejecutaron y de lo que cada uno pudo observar.

Una consecuencia es que la versión de ese archivo y la declarada en `package.json` pueden no coincidir. Cambiar una línea en el manifiesto expresa una intención sobre dependencias; el registro de operaciones documenta otra cosa. Añadir una dependencia, actualizar el lockfile del gestor o cambiar de rama no equivalen a ejecutar una actualización de Storybook. Cuando el diagnóstico sea «¿qué versión corre en CI?», comprueba el binario realmente instalado y el comando ejecutado, además de leer el registro.

El valor `firstSeen` tampoco es automáticamente la fecha de creación de la biblioteca. Es la primera observación registrada; un proyecto antiguo que abre por primera vez con 10.6.11 puede mostrar una marca reciente. El código prevé información adicional sobre la antigüedad de la configuración si puede obtenerla. Si falta, no deduzcas que la biblioteca se creó ese día.

## Qué demostraron los controles

Usamos un directorio vacío y fechas inventadas. La primera lectura devolvió `missing`. La primera creación devolvió `true`; una segunda que proponía otra hora devolvió `false`. La lectura devolvió `ok` con la primera hora y `checksumMatch: true`. Como control separado modificamos únicamente la hora en esa copia temporal. El archivo conservó una forma válida, pero el lector devolvió `checksumMatch: false`.

Eso distingue un archivo comprensible de uno que coincide con el contenido que escribió la herramienta. El checksum no certifica quién creó el archivo: el código puede recalcularlo y no equivale a una firma de distribución. Para integrarlo en un proyecto no uses las funciones internas del laboratorio ni generes el archivo con un script. El propio archivo generado indica que lo escriben los comandos de Storybook, que se debe conservar bajo control de versiones y que no se debe alterar manualmente.

## Cómo verificarlo en una biblioteca existente

Antes de actualizar, parte de una copia limpia y confirma cuál directorio de configuración usa realmente el comando. Esto importa si el monorepo ejecuta Storybook desde una ruta distinta de `.storybook`. Conserva tanto el manifiesto como el lockfile habitual en el diff: son la evidencia de las dependencias seleccionadas. Si tu repositorio fija un comando específico para arrancar o construir Storybook, utiliza ese comando y la versión elegida por el proyecto en lugar de invocar una CLI global.

Ejecuta una vez tu comando habitual en un entorno desechable y revisa si apareció `storybook.lock` junto a la configuración. Anota qué versión se resolvió y si el registro apareció al instalar, al actualizar o durante el arranque. Si se generó un archivo nuevo, revisa su diff y repite el mismo comando sin tocarlo. No uses su mera existencia para dar por hecha una migración: confirma que las historias siguen construyendo y que las verificaciones de la biblioteca siguen pasando. Si el archivo no aparece, comprueba primero la versión efectiva, la ruta y los permisos; no fabriques uno para que el árbol se parezca al de otro repositorio.

En CI, haz una corrida con el mismo checkout limpio, el gestor fijado y tus comprobaciones reales de historias. Si el árbol de trabajo debe quedar intacto, compara los archivos antes y después. Esta es una verificación propuesta para tu proyecto: el laboratorio de esta nota no midió arranque, bloqueos ni comportamiento en Windows. La decisión útil es mantener separadas tres pruebas: qué dependencias se resolvieron, qué registró Storybook y si la biblioteca sigue funcionando.

## Fuentes

- [Storybook: publicación estable 10.6.11](https://github.com/storybookjs/storybook/releases/tag/v10.6.11)
- [Storybook: cambio integrado que introduce storybook.lock](https://github.com/storybookjs/storybook/pull/38347)
- [Registro npm: metadatos de Storybook 10.6.11](https://registry.npmjs.org/storybook/10.6.11)
