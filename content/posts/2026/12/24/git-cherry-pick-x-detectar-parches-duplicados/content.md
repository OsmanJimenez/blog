Una corrección ya está en la rama principal, pero el equipo necesita llevarla a una versión que aún mantiene en producción. El problema es que la rama principal incluye, además, una funcionalidad experimental. Hacer un merge únicamente para trasladar la corrección podría introducir trabajo que todavía no debe salir. Y buscar el identificador del commit original en la rama de mantenimiento puede resultar engañoso: quizás alguien ya aplicó el mismo parche bajo otro identificador.

En esta situación, `git cherry-pick -x` permite trasladar el cambio seleccionado y registrar su procedencia en el mensaje de un nuevo commit cuando se aplica sin conflictos. Antes de hacerlo, conviene comparar los parches mediante `git cherry`, no solo los hashes. Después, hay que comprobar el comportamiento de la versión de destino y evitar traer dependencias incompletas.

Probamos este recorrido con Git 2.56.1 en un repositorio sintético local, sin servidor remoto ni integración con plataformas de despliegue. Reprodujimos tanto una copia exitosa como un intento redundante y un conflicto; verificamos que abortar preservara el estado previo y contrastamos el resultado con un merge real. Los identificadores concretos cambian si se repite el laboratorio, pero las relaciones verificadas son reproducibles.

## El problema tiene dos tipos de identidad

Un commit no identifica solamente las líneas cambiadas. Representa un punto del historial que referencia un árbol de archivos, padres y metadatos, incluido el mensaje. Dos commits con modificaciones equivalentes pueden tener identificadores distintos porque pertenecen a ramas con padres diferentes. Incluso si los árboles finales coincidieran, ese hecho no demostraría que se trata del mismo objeto.

Cuando Git aplica un cherry-pick a una rama divergente, intenta reproducir el cambio que introdujo el commit elegido sobre el estado de la rama receptora. Por defecto registra un commit nuevo; no mueve el original de sitio. Tampoco convierte al commit original en ancestro del nuevo. Existe una excepción explícita con `--ff` cuando la punta actual coincide con el padre del commit seleccionado. No es la situación que probaremos aquí.

El resultado tiene dos preguntas de revisión distintas:

- ¿Está este objeto concreto en el historial de la versión de destino? Es una pregunta de ancestralidad.
- ¿Existe allí otro commit que introdujo un parche equivalente? Es una comparación de cambios, no de objetos.

Ambas son útiles. Si la revisión solo compara identificadores, puede repetir contenido que ya se trasladó. Si solo compara parches, puede perder de vista que el historial nunca se integró mediante un merge y tomar decisiones equivocadas sobre las relaciones entre ramas.

## Construir un historial reproducible

Usaremos un archivo de configuración de ejemplo con un parámetro de tiempo de espera, evitando asociarlo a un servicio real. La rama de mantenimiento tendrá también una modificación propia. La rama principal recibirá una corrección y otra funcionalidad que no deseamos distribuir todavía. Todos los comandos están pensados para un directorio temporal vacío; no uses un repositorio de producción como espacio de ensayo.

```bash title="crear-laboratorio.sh"
set -eu
cd "$(mktemp -d)"
git init -q -b main
git config user.name "Equipo"
git config user.email editorial@example.invalid
git config commit.gpgsign false
git config rerere.enabled false

printf 'timeout=10\n' > settings.ini
git add settings.ini
git commit -qm base
git branch release

printf 'timeout=20\n' > settings.ini
git commit -qam 'fix: ampliar timeout'
fix=$(git rev-parse HEAD)

printf 'experimental=1\n' > feature.ini
git add feature.ini
git commit -qm 'feat: modo experimental'

git switch -q release
printf 'release=1\n' > release.ini
git add release.ini
git commit -qm 'release: ajuste propio'

git log --oneline --all --graph
```

Conserva las variables y ejecuta los siguientes bloques en la misma sesión; así `fix` seguirá apuntando al commit de la corrección. Inicialmente, la rama principal conoce dos cambios que no están en mantenimiento. La rama de mantenimiento tiene una configuración particular que tampoco existe en principal.

Antes de trasladar nada, inspecciona el cambio seleccionado:

```bash
git status --short
git show --stat "$fix"
git show "$fix"
git cherry -v release main
```

El orden de los argumentos importa: `release` es la rama donde se buscan equivalencias y `main` la rama cuyos commits se examinan. En este punto deben aparecer dos entradas con signo positivo, porque ni la corrección ni el archivo experimental tienen aún un parche equivalente en la rama de destino.

La inspección previa evita una equivocación común: copiar el último commit de una rama pensando que corresponde a un arreglo específico. El último commit de nuestro ejemplo añade la función experimental. Si se ejecutara `git cherry-pick main`, se introduciría el cambio equivocado.

## Trasladar una corrección y conservar su procedencia

En el laboratorio, la rama actual ya es `release`. Verificarlo explícitamente antes de aplicar cambios resulta útil, incluso en un flujo automatizado. Ejecuta:

```bash
git branch --show-current
git cherry-pick -x "$fix"
copied=$(git rev-parse HEAD)

git log -1 --format=%B
test "$copied" != "$fix"
test "$(cat settings.ini)" = "timeout=20"
test ! -e feature.ini
```

El mensaje de la nueva confirmación incluye una referencia textual al commit original. Esta referencia ayuda a un futuro mantenedor a localizar la modificación que motivó el backport y comparar el contexto de las dos versiones. No es una prueba criptográfica de equivalencia: el mensaje puede editarse y no impide posteriores modificaciones.

En nuestra ejecución, la corrección original y su copia tuvieron identificadores distintos. El archivo de configuración pasó de 10 a 20, el archivo experimental no apareció y la rama conservó su ajuste propio. Es una selección puntual, no una integración de todo el historial.

La documentación de cherry-pick recomienda `-x` especialmente cuando ambas ramas son visibles para los receptores del cambio. Si los usuarios de una rama no pueden acceder al historial de origen, la referencia podría no resultar útil. Además, el manual solo garantiza la inclusión automática de esta referencia para operaciones sin conflictos. Si adaptas el cambio a una versión antigua y debes resolver diferencias, revisa el mensaje final y registra el origen de manera explícita según la política del equipo.

## Comprobar si el cambio ya fue trasladado

Una búsqueda por hash no basta. El comando siguiente muestra si el commit original es ancestro de la rama de mantenimiento:

```bash
if git merge-base --is-ancestor "$fix" release; then
  echo "Commit original alcanzable"
else
  echo "Commit original no alcanzable"
fi

git cherry -v release main
```

En la prueba obtuvimos que el objeto original no era alcanzable desde `release`, pero la salida de `git cherry` tenía esta estructura (los hashes son abreviaturas ilustrativas):

```text
- <hash original> fix: ampliar timeout
+ <hash funcionalidad> feat: modo experimental
```

El signo menos indica que existe un cambio equivalente en la rama indicada como destino. El positivo indica que no se encontró tal equivalencia en el conjunto comparado. No significa automáticamente que sea correcto aplicar ese cambio: la funcionalidad experimental sigue excluida por decisión del equipo.

Para estudiar el resultado de los dos commits de forma más directa, podemos calcular un identificador basado en su diff:

```bash
p1=$(git show "$fix" | git patch-id --stable | cut -d' ' -f1)
p2=$(git show "$copied" | git patch-id --stable | cut -d' ' -f1)
test "$p1" = "$p2"
printf '%s\n%s\n' "$p1" "$p2"
```

Ambos identificadores de parche coincidieron. El modo estable de `git patch-id` permite calcular una huella del cambio que ignora los espacios en blanco y no depende del orden en el que se presentan los diffs de archivos. Esta propiedad ayuda a comparar modificaciones copiadas entre ramas. No se debe interpretar como igualdad semántica universal.

Por ejemplo, una versión antigua podría contener un intérprete de configuración distinto. Aunque reproduzcamos literalmente la misma edición del archivo, un valor de 20 podría tener una unidad diferente. Por otra parte, dos correcciones implementadas de distintas maneras podrían resolver el mismo defecto y no compartir identificador de parche. También puede faltar el parche equivalente como commit independiente si otra persona lo combinó con cambios adicionales.

La decisión de software, por tanto, no debe depender exclusivamente de un signo ni de una huella. Examina el contexto de la versión de mantenimiento y, cuando exista, la prueba de regresión que reproduce el defecto.

## Intentar de nuevo y encontrar un commit vacío

Un proceso de publicación que perdió la confirmación de una ejecución anterior no debería volver a copiar un commit a ciegas. En el laboratorio intentamos aplicar de nuevo el arreglo elegido después de que ya estuviera en `release`. Git detuvo la operación porque el resultado no agregaba contenido:

```bash
before=$(git rev-parse HEAD)
if git cherry-pick -x "$fix"; then
  echo "Se creó otra confirmación"
else
  git status
fi
```

En la configuración probada, el código de salida fue distinto de cero, el árbol estaba limpio y Git informó que el cherry-pick había quedado vacío. No se había creado otra confirmación. El estado del secuenciador seguía activo: árbol limpio no equivale a operación concluida.

Luego de comprobar que el contenido deseado ya estaba allí, omitimos el parche:

```bash
git cherry-pick --skip
test "$(git rev-parse HEAD)" = "$before"
test -z "$(git status --porcelain)"
```

El hash de la punta no cambió. Las versiones recientes admiten opciones para decidir qué hacer con commits que se vuelven vacíos, como `--empty=drop`, pero automatizar su omisión indiscriminadamente es una mala política si el equipo necesita investigar por qué una operación terminó sin contenido. La opción `--allow-empty` tampoco debe emplearse como tratamiento genérico de los intentos redundantes: hay distinciones entre commits originalmente vacíos y parches que pierden su efecto al aplicarse.

Una estrategia conservadora consiste en comprobar la equivalencia antes de iniciar la operación, resolver las dudas cuando el secuenciador se detiene y registrar un resultado verificable sin fabricar una confirmación para cada reintento.

## Un conflicto no es una autorización para sobrescribir

Crearemos ahora otra rama, desde el ancestro común, en la que el mismo archivo tiene un valor distinto. Evitamos deliberadamente alterar la rama de mantenimiento que acabamos de probar:

```bash
git switch -qc collision "$(git merge-base release main)"
printf 'timeout=30\n' > settings.ini
git commit -qam 'fix: otro timeout'
before=$(git rev-parse HEAD)

if git cherry-pick -x "$fix"; then
  echo "No se reprodujo el conflicto esperado"
else
  git status
  git ls-files -u settings.ini
  git rev-parse CHERRY_PICK_HEAD
fi
```

Aquí Git no puede decidir entre el cambio de mantenimiento a 30 y el cambio de origen a 20. Observamos tres entradas del índice para el archivo conflictuado y la referencia `CHERRY_PICK_HEAD` al commit seleccionado. La punta de la rama permaneció en la última confirmación válida.

En un sistema real, la elección requiere conocer el significado de los valores. Elegir siempre el cambio entrante puede destruir una adaptación necesaria para la versión antigua. Elegir siempre el local podría descartar la corrección. Una resolución manual puede incluso producir un parche distinto y perder la coincidencia que anteriormente habría mostrado `git cherry`.

Para comprobar que podemos cancelar con seguridad en este ejemplo, usamos:

```bash
git cherry-pick --abort
test "$(git rev-parse HEAD)" = "$before"
test "$(cat settings.ini)" = "timeout=30"
test -z "$(git status --porcelain)"
```

Las tres comprobaciones pasaron. Si decides continuar en vez de cancelar, edita el archivo con conocimiento del requisito, añade la resolución al índice y ejecuta `git cherry-pick --continue`. No confundas `--skip`, que omite el cambio en curso, con `--abort`, que cancela la secuencia y vuelve al estado anterior. En una secuencia de varios commits, esta diferencia resulta especialmente importante.

## Cuándo un merge es la operación adecuada

Para contrastar ambas estrategias, creamos una rama de integración que parte de la versión donde copiamos la corrección.

```bash
git switch -qc integrate release
git merge --no-ff --no-edit main
test -f feature.ini
git merge-base --is-ancestor "$fix" HEAD
```

La integración real terminó sin conflictos en el repositorio sintético. El archivo experimental apareció, tal como era de esperar: ahora incluimos también los cambios restantes de la rama principal. El commit original pasó a ser ancestro de `integrate`.

Esto no equivale a que un merge posterior al cherry-pick siempre sea limpio. Si ambos lados continúan modificando las mismas líneas, pueden existir conflictos aunque anteriormente hayan compartido modificaciones equivalentes. Tampoco el cherry-pick garantiza que el merge posterior vaya a repetir materialmente cada edición. El resultado depende del ancestro común, los árboles y las modificaciones de ambas ramas.

| Necesidad | Operación preferible | Límite |
| --- | --- | --- |
| Llevar una corrección puntual a una versión paralela | Cherry-pick con referencia de procedencia | Puede depender de otros commits |
| Incorporar toda la evolución de otra rama | Merge | Incluye los cambios que aún no están integrados |
| Comparar parches ya trasladados | Cherry y patch-id | No prueban equivalencia de comportamiento |
| Comprobar integración del historial | Merge-base con is-ancestor | No reconoce por sí solo copias de parches |

Si la intención consiste en integrar versiones completas que evolucionan juntas, elegir sistemáticamente cherry-pick aumenta el trabajo de reconciliación. En cambio, para líneas de soporte que permanecen separadas durante meses, transportar correcciones específicas puede evitar que una versión estable reciba cambios incompatibles.

## Una revisión de backport que evita falsas certezas

Antes de abrir una propuesta de integración, revisa estas condiciones en la rama de origen y la de destino, con referencias actualizadas y desde un árbol limpio:

1. Identifica el commit que corrige el defecto, su padre y el conjunto de archivos afectados. Si modifica interfaces que dependen de otra evolución, define también las dependencias.
2. Consulta la ancestralidad del original y la equivalencia de parches. Si ambos métodos discrepan, explica el motivo antes de copiar.
3. Crea una rama de trabajo a partir de la versión receptora; evita modificar directamente una rama compartida.
4. Reproduce la modificación y compara la diferencia respecto de la versión receptora, no solo respecto de la rama de origen. Si hubo una adaptación, explica qué se cambió y por qué.
5. Ejecuta pruebas para el defecto original y para las diferencias de la rama de destino. Un cambio sintácticamente idéntico puede resultar incorrecto en otro entorno.
6. Presenta la modificación mediante el mecanismo habitual de revisión. Conserva la referencia del original en el mensaje o en la descripción cuando sea accesible al equipo.

La verificación del punto cuatro merece atención: revisa la diferencia entre la punta previa y el resultado del cherry-pick. El árbol de la rama receptora puede tener configuraciones, formatos y dependencias que nunca existieron en principal. Comparar únicamente los mensajes puede dejar esos problemas invisibles.

En nuestro laboratorio, el comportamiento fue observable porque todo se redujo a tres archivos de texto. En una aplicación real, deben añadirse pruebas de integración y de compatibilidad de la versión. No medimos tiempos de ejecución, ni sometimos el flujo a protecciones de ramas o despliegues. La evidencia permite explicar los mecanismos de Git, no concluir que un commit es seguro para cualquier producto.

El criterio final es sencillo: utiliza cherry-pick cuando necesitas transferir un cambio y mantener independientes las líneas de historial. Utiliza merge cuando necesitas integrar las ramas. Y para saber si un cambio ya existe, separa identidad de commit, equivalencia de parche y equivalencia funcional; ninguna de ellas sustituye a las otras.
