Si todos los commits de tu PR cambiaron de SHA después de un rebase, no tienes que empezar la revisión desde cero. Guarda el extremo y la base de cada versión de la rama y ejecuta `git range-diff base-anterior..antes base-nueva..despues`. El resultado empareja parches parecidos y muestra cuáles se mantuvieron, cuáles se editaron y cuáles no encontraron pareja. A diferencia de un diff entre las puntas, la comparación no te obliga a separar a mano los cambios que llegaron desde la rama base.

Aquí comprobamos tres situaciones en un repositorio desechable con Git 2.56.1: dos parches que sobreviven a un rebase con SHA distintos, una modificación del tiempo de espera en uno de esos parches y un cambio ajeno a la funcionalidad que aparece al comparar directamente las puntas. No probamos el comportamiento de un cliente HTTP ni la interfaz de revisión de GitHub. El tiempo de espera es solo una forma visible de reconocer el cambio.

## Fija las cuatro referencias antes de que alguna se mueva

Supón que estás en `feature` y que el PR apunta a `origin/main`. Antes de actualizar la rama, guarda su punta. Conserva también el punto a partir del cual quieres considerar que comienzan tus cambios. Una variable te sirve durante la sesión; una rama local con un nombre específico permite repetir la revisión mañana desde otra terminal.

```bash
git branch audit/antes feature
git merge-base origin/main audit/antes
git branch audit/despues feature
git merge-base origin/main audit/despues
git range-diff BASE_ANTES..audit/antes BASE_DESPUES..audit/despues
```

`git merge-base` es una forma de encontrar el ancestro común para una rama lineal típica. No es una regla universal para elegir el límite de un PR: una rama apilada sobre otra funcionalidad puede requerir usar la punta de esa otra rama como base, y una base reescrita puede dejarte con un ancestro común más antiguo del esperado. Si el resultado incluye commits de tus compañeros que nunca pertenecieron al PR, comprueba los dos intervalos con `git log --oneline BASE..PUNTA` antes de tocar opciones de emparejamiento. La comparación solo es tan buena como los límites que le diste.

La forma corta con tres argumentos, `git range-diff base antes despues`, usa una base común para ambos conjuntos. No la tomes como abreviatura automática si avanzaste de una versión de `main` a otra. Una base única demasiado antigua puede incluir commits recién incorporados al upstream en la serie nueva; una base elegida por comodidad puede reducir el ruido hoy pero volver el resultado difícil de reproducir cuando `main` cambie otra vez. Los dos rangos explícitos dejan escrita la decisión.

## Laboratorio: mismo rebase, primero sin cambios y luego con un cambio

Hazlo en una terminal nueva. Este guion crea su propio repositorio temporal: no ejecuta el rebase sobre un proyecto real ni cambia configuración global. La rama de auditoría conserva la versión que hipotéticamente ya revisó otra persona.

```bash
set -eu
repo=$(mktemp -d)
cd "$repo"
git init -qb main
git config user.name Editor
git config user.email editor@example.invalid
git config commit.gpgsign false

printf 'version=1\n' >release.cfg
git add release.cfg
git commit -qm 'Base'

git switch -qc feature
printf 'timeout_ms=250\nretries=2\nbackoff_ms=100\nconnect_ms=100\npool_size=8\nproxy=no\nkeepalive_ms=1000\n' >client.cfg
git add client.cfg
git commit -qm 'Configura el cliente'
printf 'El cliente se configura en client.cfg.\n' >guide.txt
git add guide.txt
git commit -qm 'Documenta la configuración'
git branch audit/antes
base_antes=$(git merge-base main audit/antes)

git switch -q main
printf 'version=2\n' >release.cfg
git add release.cfg
git commit -qm 'Prepara la versión 2'
git switch -q feature
git rebase -q main
base_despues=$(git merge-base main feature)

git range-diff "$base_antes..audit/antes" "$base_despues..feature"

sed 's/timeout_ms=250/timeout_ms=500/' client.cfg >client.tmp
mv client.tmp client.cfg
git add client.cfg
git commit -q --fixup=HEAD~1
GIT_SEQUENCE_EDITOR=true git rebase -qi --autosquash main

git range-diff "$base_antes..audit/antes" "$base_despues..feature"
git diff --name-only audit/antes feature
git diff --name-only "$base_despues" feature
```

En la primera comparación se observaron dos líneas de correspondencia con `=`: los identificadores cambian porque los commits tienen otros padres, pero los parches comparados siguen iguales. En la segunda, el parche «Configura el cliente» aparece con `!` y «Documenta la configuración» conserva `=`. Los SHA de tu ejecución pueden ser distintos. La parte decisiva del resultado tiene esta forma:

```text
1:  … ! 1:  … Configura el cliente
    … timeout_ms=250
    … timeout_ms=500
2:  … = 2:  … Documenta la configuración
```

Los puntos suspensivos recortan la salida, no son caracteres que verás en la terminal. Los números a ambos lados son posiciones dentro de cada serie, no distancias a `main`. Un `!` muestra diferencias entre dos parches que Git emparejó; mira el detalle antes de atribuirlo a código nuevo. También pueden haber cambiado el mensaje del commit o líneas de contexto por una resolución de conflictos. En este caso conocemos por construcción que cambió una línea dentro de `client.cfg`. La revisión no puede deducir si 500 ms es correcto para un producto real.

La prueba de control comparó los archivos de dos maneras. Entre `audit/antes` y `feature` se vieron `client.cfg` y `release.cfg`; el segundo existe porque la base avanzó a la versión 2, no porque la funcionalidad lo haya editado. Entre la base nueva y `feature` se vieron `client.cfg` y `guide.txt`. Este último sí pertenece a la entrega, aunque no recibió modificaciones entre revisiones. Son tres respuestas válidas a tres preguntas distintas.

## Elige qué comparar según la revisión que te toca hacer

| Pregunta | Comando | Qué no responde |
| --- | --- | --- |
| ¿Qué se modificó en los parches que revisé? | `git range-diff BASE_ANTES..ANTES BASE_DESPUES..DESPUES` | Si toda la entrega funciona en la base nueva. |
| ¿Qué archivos y líneas aterrizarán sobre la base nueva? | `git diff BASE_DESPUES DESPUES` | Cuáles fueron editados desde mi revisión anterior. |
| ¿En qué difieren las dos instantáneas completas? | `git diff ANTES DESPUES` | Si cada diferencia procede del upstream o de la rama. |
| ¿Qué commits entraron en cada intervalo? | `git log --oneline BASE..PUNTA` | Si dos parches con distinto SHA hacen esencialmente lo mismo. |

La sintaxis también puede confundir si se traslada de un comando a otro. En `git diff A..B`, los dos puntos son equivalentes a pasar los dos extremos: el comando compara árboles. Con `git diff A...B` se compara el ancestro común con `B`; es una vista útil para revisar el cambio neto sobre una rama base, pero sigue sin comparar parches por parejas. En cambio, `git range-diff A..B C..D` trata cada rango como una lista de commits. Escoger la vista equivocada puede hacerte perseguir un archivo que llegó del upstream o pasar por alto que un parche se dividió en dos.

En el ejemplo, una revisión razonable empieza por la línea `!`, pregunta por qué cambió el tiempo de espera y comprueba qué prueba haría visible ese cambio. Después recorre el diff final sobre la base nueva, porque un parche idéntico también puede comportarse distinto si cambió el código que lo llama. Si el mismo PR además toca scripts de despliegue o migraciones, la comprobación debe incluirlos aunque `range-diff` pinte sus parches como iguales. La herramienta reduce lo que necesitas releer, no lo que necesitas probar.

## Cuando Git no reconoce la pareja

`range-diff` usa similitud para construir el emparejamiento; no funciona como un registro que recuerde la identidad de un commit. Si una corrección reescribe casi todo el archivo, una versión puede aparecer con `<` (solo en la serie anterior) y la otra con `>` (solo en la nueva), aunque para ti sean dos versiones de la misma idea. Si se hizo squash de tres commits, tampoco esperes que tres entradas puedan corresponder a una sola pareja de la salida. Una desaparición no demuestra pérdida de código: puede quedar absorbido en un parche más grande.

Primero inspecciona la lista de commits y el diff final. Si encuentras dos parches que esperabas ver emparejados, prueba `--creation-factor` más alto en una segunda lectura: la documentación de Git explica que aumenta el coste de preferir un borrado y una creación separados. No es una puntuación de confianza ni una forma de conseguir un gráfico más tranquilizador; un valor más alto puede forzar parejas poco útiles. Si necesitas saber si un bloque concreto sobrevivió al squash, compara sus archivos en ambos extremos y revisa también los tests pertinentes. Una pareja visual no es evidencia suficiente.

Por defecto se omiten los commits de merge. En ramas lineales es lo habitual, pero si el PR conserva merges o lleva un rebase que los recrea, inspecciona explícitamente sus resoluciones. La documentación de Git ofrece `--remerge-diff` para mostrar cómo se resolvieron conflictos en merges de dos padres; no lo probamos en este laboratorio. Cuando el historial del PR no tiene una relación limpia con los dos rangos, resulta más fácil acordar con quien revisa cómo estaban delimitadas ambas versiones que compensar a ciegas con un parámetro.

Por último, la salida de `range-diff` es para personas: Git no promete un formato estable para consumirla como contrato en CI. Las comprobaciones del ejemplo validan una observación local para la versión indicada. En una regla de integración, usa consultas de Git adecuadas para verificar el historial y pruebas del proyecto para verificar el comportamiento. Un `=` no es un sello automático de aprobación.

Si olvidaste guardar la punta y la operación fue reciente, puedes recuperar un candidato con el reflog local, verificarlo con `git show` y crear una rama de auditoría antes de hacer la comparación. No supongas que `ORIG_HEAD` todavía corresponde al rebase que te interesa: una operación posterior pudo reemplazarlo. Si necesitas mantener otra revisión abierta mientras inspeccionas la nueva base, [un worktree separado](/posts/git-worktree-trabajar-varias-ramas/) evita mover tu directorio de trabajo principal. Para el siguiente PR, el hábito más barato sigue siendo conservar dos referencias y registrar con qué base comparaste cada una.

## Qué conviene dejar escrito en el PR

El resultado completo no tiene por qué terminar pegado en el comentario del PR. Es más útil registrar desde qué versión se viene, qué decisión cambió y cuál sigue sin verificar. Para el laboratorio, una nota suficiente diría: «La base pasó a la versión 2; el parche de documentación no cambió. El único cambio de la funcionalidad respecto de la revisión anterior fue subir el tiempo de espera de 250 a 500 ms. La comparación del historial no prueba que ese tiempo de espera funcione bajo carga». Si quien revisa necesita comprobarlo, añade los cuatro SHA que delimitan los rangos. Los nombres de ramas son prácticos para ti; para otra persona solo son reproducibles si puede resolverlos en su repositorio.

Un caso menos limpio: trasladar una validación del segundo commit al primero puede producir dos `!` aunque el árbol final sea idéntico. Si los commits solo se integrarán como un squash, ese traslado quizá no cambie la entrega. Si preservas los commits porque necesitas poder revertirlos por separado o mantener cada uno compilable, sí merece una revisión: el cambio neto no te cuenta si creaste una versión intermedia rota. Para comprobarlo, inspecciona primero el parche que recibió la validación y luego ejecuta la prueba relevante en ese punto, en un directorio separado. El historial y el producto final son dos superficies de revisión; decide cuál de ellas importa antes de descartar una diferencia.
