Si corriges el mismo conflicto cada vez que vuelves a probar una integración, puedes pedirle a Git que recuerde la resolución. La configuración que usaría es `rerere.enabled=true` con `rerere.autoupdate=false`, en el repositorio que lo necesita. Git puede volver a escribir el archivo por ti, pero deja el conflicto abierto en el índice hasta que revises el resultado y lo añadas explícitamente. Ahorras la edición repetida sin convertir un cambio que toca código compartido en una aprobación automática.

En el laboratorio de esta guía se ejecutó Git 2.56.1 en un repositorio temporal sin remoto. Con el mismo conflicto de una línea, Git recuperó primero `timeout_ms=600` sin marcarlo como resuelto; al activar la actualización del índice para una sola operación, dejó exactamente ese cambio preparado. Después se olvidó la solución, se registró `650` y se comprobó que el siguiente intento recuperaba la nueva. Los valores no son recomendaciones de rendimiento. Se eligieron para que se pueda distinguir a simple vista qué lado, o qué decisión, terminó en el archivo.

## El conflicto es repetible; la decisión no tiene por qué serlo

Imagina que mantienes una rama sobre la que todavía se revisa un cambio de configuración. Main y tu rama han modificado el mismo valor. Quieres probar qué ocurre al juntar las dos ramas esta semana, pero no vas a publicar la integración todavía. Si luego repites la combinación, Git no necesita que vuelvas a tomar cada decisión textual desde cero. Eso es lo que aporta `rerere`: guarda una versión normalizada del conflicto y la resolución manual correspondiente. Si después encuentra un conflicto compatible con una resolución registrada, intenta aplicarla a los archivos actuales.

La distinción importante está entre *el archivo que ves*, *el índice que Git usaría para el siguiente commit* y *la validez de la regla que quedó*. Un archivo puede no contener separadores de conflicto y, aun así, seguir como `UU`. También puedes tener el caso opuesto: Git ya preparó una versión en el índice y el valor sigue siendo incorrecto para el criterio actual del equipo. Ni abrir el archivo, ni ver una salida limpia de `git ls-files -u`, ni obtener un merge sin marcadores reemplaza una prueba del comportamiento.

La caché es local. Un clon limpio no empieza con las resoluciones que ya aprendió tu copia. Eso explica una diferencia habitual entre tu máquina y la de un compañero, y también por qué no conviene presentar `rerere` como solución a un fallo de integración en CI. Lo que sí comparte el equipo es el resultado que se committea y sus pruebas, no el aprendizaje acumulado de tu clon.

## Construye un conflicto que puedas repetir

Ejecuta el ejemplo en Bash. El directorio temporal no tiene remoto, los commits son desechables y la configuración solo se aplica allí. Las dos ramas cambian sobre el mismo ancestro y hay un motivo simple para que Git se detenga: cada una reemplaza la misma línea por un valor distinto.

```bash
lab=$(mktemp -d)
cd "$lab"
git init -q -b main
git config user.name "Equipo Editorial"
git config user.email "editorial@example.test"
git config rerere.enabled true
git config rerere.autoupdate false
git config merge.conflictStyle merge

printf 'timeout_ms=300\n' > worker.conf
git add worker.conf
git commit -qm base

git switch -qc feature
printf 'timeout_ms=700\n' > worker.conf
git commit -qam feature

git switch -q main
printf 'timeout_ms=500\n' > worker.conf
git commit -qam main

git merge --no-commit feature
git rerere status
```

El primer merge debe informar de un conflicto. En el archivo verás `500` de main y `700` de feature rodeados por marcadores. El laboratorio ejecutó los merges que debían detenerse dentro de comprobaciones de error. Si vas a pegar comandos en una shell con `set -e`, ejecuta los bloques interactivamente o controla ese código de salida esperado en vez de interpretar la interrupción como un problema del ejemplo.

La siguiente operación registra una solución diferente de ambos lados. Esto permite demostrar que, en el segundo intento, el resultado no se obtuvo eligiendo sin más la versión de main o de feature. `git rerere diff` muestra el cambio respecto a lo registrado como conflicto. Al invocar `git rerere` con el archivo ya corregido se guarda el resultado para reutilizarlo. El commit de integración conserva además un punto al que se puede volver para iniciar el ensayo desde su primer padre.

```bash
printf 'timeout_ms=600\n' > worker.conf
git rerere diff
git rerere
git add worker.conf
git commit -qm integracion

git switch -qc ensayo HEAD^1
git merge --no-commit --no-rerere-autoupdate feature
cat worker.conf
git status --short
git ls-files -u -- worker.conf
```

En el ensayo reapareció el mensaje de conflicto y también un mensaje indicando que se recuperó la resolución anterior. Ambas cosas son compatibles. `cat` devolvió `timeout_ms=600`; `git status --short` mostró `UU worker.conf`; y `git ls-files -u` seguía mostrando entradas para ese archivo. El resultado útil es esa combinación, no el orden exacto de las líneas que imprime Git.

## Decide después de inspeccionar el árbol y el índice

Cuando veas un archivo corregido y un estado `UU`, todavía puedes comparar qué proponían ambos lados. Durante un merge como el de la prueba, `git show :1:worker.conf` enseña la base, `git show :2:worker.conf` el lado de la rama actual y `git show :3:worker.conf` el otro lado. Un conflicto que no tenga las tres versiones, como ciertas altas o borrados, no ofrecerá necesariamente las mismas etapas. Si vienes de un rebase, identifica cada versión por su contenido en lugar de trasladar las etiquetas de este merge a ciegas.

La revisión que conviene hacer depende del archivo. Para un valor de configuración, empieza por comprobar que la unidad y el intervalo permitido no cambiaron. En una función, comprueba también la firma a la que llama y el comportamiento en el borde afectado. Si la rama inicial solucionaba que un worker abandonara demasiado pronto y la rama base añade una política de reintentos, conservar el mismo número puede producir un tiempo total muy distinto aunque ambas líneas antiguas coincidan. No hace falta desactivar `rerere` para detectar esto; hace falta que la sugerencia no llegue al índice antes de revisar.

Cuando hayas confirmado el resultado, prepara solo el archivo que revisaste con `git add -- worker.conf`. A continuación, `git diff --cached -- worker.conf` te enseña lo que saldrá de ese archivo en el commit respecto a HEAD. Si el cambio era parte de una integración real, completa las pruebas del proyecto y usa el comando de continuación que corresponda a la operación. En el ejemplo puedes seguir al siguiente bloque sin hacer ese `git add`; se va a abortar el intento para comparar los dos modos.

## La opción que cambia lo que queda preparado

La diferencia se ve sin modificar otra vez la configuración del repositorio. Aborta solo el merge del laboratorio y repite la misma operación con `--rerere-autoupdate`. Git volverá a reconocer la resolución, pero esta vez también actualizará el índice. En el ejemplo ambos merges se detuvieron y exigieron continuar: que el índice quede preparado no equivale a que exista un commit nuevo.

```bash
git merge --abort
git merge --no-commit --rerere-autoupdate feature
git ls-files -u -- worker.conf
git diff --cached -- worker.conf
```

La primera de esas dos inspecciones no imprimió entradas sin resolver. La segunda mostró que el valor preparado pasaba de `500` a `600`. No tomes el silencio de `git ls-files -u` como prueba de que el cambio quedó revisado, ni el mensaje de merge como prueba de que toda la resolución anterior fue reutilizada. En ramas con varios archivos, puedes tener algunos resueltos y otros no. Usa `git rerere remaining` como ayuda para distinguir los pendientes y `git status` para comprobar el estado completo de la operación.

En un repositorio donde cada ensayo tiene una prueba relevante para el conflicto, activar la actualización del índice puede resultar razonable, sobre todo si el siguiente paso es revisar todo lo preparado. En uno con cambios heterogéneos o comprobaciones parciales, deja la actualización desactivada. La diferencia son unos segundos al añadir archivos frente a la posibilidad de revisar un commit creyendo que ciertas líneas nunca se prepararon. No es una decisión que tenga que ser global para todos tus repositorios.

## Cambia una respuesta memorizada sin borrar todas las demás

Supón ahora que la resolución anterior dejó de ser válida. En este ejemplo todavía se reutiliza `600`, pero queremos corregir la asociación para el mismo conflicto. Usa el modo que deja el índice sin resolver: tras recuperar la sugerencia, puedes reconstruir los marcadores desde las entradas que el índice conserva, y luego pedir que se olvide la resolución de ese archivo. El comando que reconstruye marcadores sobrescribe el contenido actual de ese archivo; úsalo solo si no hay ediciones manuales que quieras preservar. No lo ejecutes con un directorio entero por comodidad.

```bash
git merge --abort
git merge --no-commit --no-rerere-autoupdate feature
git checkout --conflict=merge -- worker.conf
git rerere forget -- worker.conf

printf 'timeout_ms=650\n' > worker.conf
git rerere
git add worker.conf
git merge --abort

git merge --no-commit --no-rerere-autoupdate feature
cat worker.conf
git merge --abort
```

Tras olvidar la respuesta, Git informó que había actualizado la imagen del conflicto y olvidado la resolución de `worker.conf`. El siguiente intento mostró `timeout_ms=650`. Se comprobó en ese mismo repositorio descartable, no en un clon distinto. Abortar devuelve la integración a su estado anterior, pero no convierte en inexistente una resolución que ya registraste; el último intento demuestra precisamente esa diferencia. Cuando no recuerdes si una corrección quedó aprendida o solo escrita en el archivo, esa prueba de repetición en una rama desechable vale más que adivinar a partir de los mensajes del merge.

## Cuándo automatizar y cuándo reducir la causa del conflicto

Si el conflicto es aislado y estás resolviendo la única integración que harás entre esas dos ramas, resolverlo a mano es más sencillo. No hay que conservar una caché para cada incidente. En cambio, si cada ensayo de una rama de larga duración reproduce la misma combinación, habilitar el aprendizaje local con actualización del índice desactivada tiene poco costo y evita la parte mecánica. Eso también deja espacio para tratar de forma distinta una resolución nueva y una recuperada durante la revisión.

Si el mismo archivo aparece en todos los conflictos porque dos equipos editan grandes bloques de configuración con propósitos independientes, la caché alivia el síntoma pero no mejora el diseño del archivo. Puede convenir separar configuración base y ajustes por feature, o cortar los PR en cambios más pequeños. Esa reorganización tiene un costo: conviene validar que mantiene el orden de precedencia de la configuración, no solo que reduce conflictos textuales. Si lo que necesitas es comparar qué cambió en los parches después de reorganizar commits, la guía sobre [revisar un rebase con Git range-diff](https://blog.osmanjimenez.dev/posts/git-range-diff-revisar-rebase/) complementa esta técnica. `range-diff` revisa series; `rerere` propone ediciones para conflictos reconocibles.

El laboratorio no cubre conflictos de submódulos o archivos binarios, ni mide la frecuencia con que se reutilizaría un cambio en un repositorio real. Tampoco prueba rebase ni todas las estrategias de merge. La comprobación que sí puedes llevarte es concreta: antes de confirmar una resolución recuperada, separa el estado del archivo del estado del índice y valida la conducta que importa. Si cambió la decisión y reconoces el mismo conflicto, actualiza esa entrada con `forget`; si cambió el conflicto, vuelve a resolverlo y deja que Git aprenda el caso nuevo.

## Fuentes y referencias

- [Git: documentación de git-rerere](https://git-scm.com/docs/git-rerere)
- [Git: formato y normalización de conflictos de rerere](https://git-scm.com/docs/rerere)
- [Git: opciones de merge y actualización del índice](https://git-scm.com/docs/git-merge.html)
- [Pro Git en español: Rerere](https://git-scm.com/book/es/v2/Herramientas-de-Git-Rerere)
