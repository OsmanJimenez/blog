pnpm 12.30 añade `--save-tool` para declarar paquetes que el proyecto usa como comandos, no como librerías. Con el enlazador aislado, una herramienta puede seguir funcionando desde `pnpm exec` aunque el código del proyecto ya no pueda importarla por nombre. La distinción importa si tu equipo quiere separar lo que ejecuta durante el desarrollo de lo que realmente consume su código. **Con el enlazador hoisted, esa separación no se aplica del mismo modo.**

La función llegó en la versión estable 12.30.0 del 16 de diciembre de 2026. El parche 12.30.1 salió al día siguiente: conserva la función y, entre otros cambios, corrige cómo se escribe una referencia a runtimes en el formato v13 del archivo de bloqueo. Probamos el cambio con un paquete local que tiene tanto un ejecutable como una API: la CLI siguió funcionando, pero el acceso a la API dependió del modo de instalación. No medimos velocidad, seguridad ni consumo de disco.

## Qué cambió respecto a una dependencia de desarrollo

Con una instalación convencional mediante `pnpm add -D`, un paquete que declara un comando puede ofrecer dos superficies: un ejecutable para scripts y un módulo que resuelve Node al importar su nombre. Que esté en `devDependencies` expresa que se requiere para desarrollar o construir, pero no distingue entre esas superficies.

`pnpm add --save-tool` conserva el paquete en `devDependencies` y escribe `dependenciesMeta.<nombre>.tool: true`. Según las [notas de 12.30.0](https://github.com/pnpm/pnpm/releases/tag/v12.30.0), con el enlazador aislado se enlazan los comandos en `node_modules/.bin` sin exponer el paquete al proyecto como un módulo directo. La herramienta conserva su propio árbol de dependencias: no le hace falta que el proyecto importe su código para ejecutar el comando.

No confundir esa frontera con un entorno de seguridad. Cuando ejecutas el comando, sigue siendo código que se ejecuta con los permisos del proceso. Tampoco es una promesa universal de que ningún archivo podrá acceder al paquete. Por ejemplo, otro workspace podría declararlo como dependencia normal, o tu proyecto podría usar el enlazador hoisted. El comportamiento que se quiere verificar es más concreto: la resolución por nombre desde el proyecto que lo declaró solo como herramienta.

## Una prueba que distingue ejecutar de importar

En Linux con Node.js 24.24.0 empaquetamos una herramienta local de prueba. Tenía la siguiente estructura:

```text
fixture/
  package.json
  cli.cjs
  index.cjs
```

En `package.json` declaramos las dos superficies, una para el comando, otra para el módulo:

```json
{
  "name": "mini-tool",
  "version": "1.0.0",
  "bin": { "mini-tool": "cli.cjs" },
  "main": "index.cjs"
}
```

`cli.cjs` comienza con `#!/usr/bin/env node` y tiene una línea: `console.log('CLI_OK')`. `index.cjs` contiene `module.exports = 'IMPORT_OK'`. Marca el ejecutable con `chmod +x fixture/cli.cjs` y crea el archivo empaquetado con `npm pack ./fixture`. Usa directorios cliente distintos, cada uno con un `package.json` privado y sin otras dependencias.

Instala el mismo archivo en cada cliente con la versión indicada; verifica primero `pnpm --version` en cada directorio. En el tercer cliente, antes de instalar, escribe `nodeLinker: hoisted` en `pnpm-workspace.yaml`, o utiliza `pnpm config set node-linker hoisted --location project`. No actives hoisted en los otros dos.

| Versión y modo | Comando de instalación | `pnpm exec mini-tool` | `require('mini-tool')` desde el cliente |
| --- | --- | --- | --- |
| 12.29.0, aislado | `pnpm add -D ../mini-tool-1.0.0.tgz` | `CLI_OK` | `IMPORT_OK` |
| 12.30.1, aislado | `pnpm add --save-tool ../mini-tool-1.0.0.tgz` | `CLI_OK` | `MODULE_NOT_FOUND` |
| 12.30.1, hoisted | `pnpm add --save-tool ../mini-tool-1.0.0.tgz` | `CLI_OK` | `IMPORT_OK` |

La tercera fila es el control que evita la interpretación equivocada: el metadato por sí solo no garantiza que el paquete desaparezca de la resolución del proyecto. En 12.29.0 también comprobamos que intentar `add --save-tool` devuelve un error de argumento desconocido. En 12.30.1, la instalación aislada sí guardó el metadato y conservó el comando bajo `node_modules/.bin`. Los resultados corresponden a estos tres clientes con el mismo archivo local; no cubren Windows, gestores alternativos ni monorepos con dependencias homónimas.

## Qué convertir y qué dejar igual

Un buen primer candidato es un binario de generación que solo aparece como comando en scripts del repositorio. Antes de moverlo, comprueba que nadie lo carga desde pruebas, configuraciones, transformadores, scripts de Node o plugins. No basta con buscar un `import` sencillo: un archivo de configuración podría resolver dinámicamente un paquete. Si alguien usa a la vez el comando y la API, conserva una dependencia de desarrollo normal.

Para probar el cambio en un repositorio real, separa la actualización del gestor de otras actualizaciones de dependencias. Fija una versión del gestor coherente con el mecanismo de arranque de tu proyecto, comprueba que el entorno de CI la usa y conserva el diff del manifiesto y del archivo de bloqueo. Ejecuta los scripts desde una instalación limpia y repite la instalación con el archivo de bloqueo congelado. Si el cambio iba a excluir la API de un paquete, añade una comprobación de resolución desde el workspace afectado; de lo contrario solo sabrás que la CLI siguió funcionando.

La [documentación del enlazador](https://pnpm.io/settings#nodelinker) ayuda a identificar la configuración antes de probar. Si tu equipo usa hoisted por un requisito de empaquetado o del entorno, no lo cambies solo para lograr que un import falle. Puedes expresar la frontera con una regla de revisión o lint mientras conservas la topología de instalación que necesita el proyecto. Ese enfoque no modifica cómo resuelve módulos Node, pero sí hace explícita la política sin alterar toda la instalación.

## Qué aporta el parche y dónde mirar si algo cambia

Las [notas de 12.30.1](https://github.com/pnpm/pnpm/releases/tag/v12.30.1) describen una corrección para proyectos que ya usan el formato v13 del archivo de bloqueo: un especificador de runtime del proyecto se escribe como `tool:` en lugar de `runtime:` en el registro correspondiente; pnpm lee ambas grafías. Esa corrección no es lo que hace que desaparezca el import en el laboratorio: aquí instalamos un paquete npm sintético y no declaramos un runtime. Si mantienes un runtime declarado por el proyecto, revisa su sección en el diff por separado y verifica el comando y la versión efectiva en CI.

En resumen, decide por el uso: **si tu código importa el paquete, usa una dependencia normal; si solo ejecuta sus comandos, prueba `--save-tool` y verifica el enlazador**. La mejora útil no es una etiqueta nueva en el manifiesto, sino poder comprobar las dos mitades del contrato con una instalación limpia: el comando funciona y, cuando así lo requiere la configuración, el módulo no se expone al proyecto.

## Fuentes

- [pnpm: notas de la versión 12.30.0](https://github.com/pnpm/pnpm/releases/tag/v12.30.0)
- [pnpm: notas de la versión 12.30.1](https://github.com/pnpm/pnpm/releases/tag/v12.30.1)
- [pnpm: configuración de nodeLinker](https://pnpm.io/settings#nodelinker)
