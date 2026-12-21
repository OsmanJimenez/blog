Ruff 0.17.8, publicado como versión estable el 17 de diciembre de 2026, puede hacer que una CI en modo `preview` empiece a señalar líneas que el día anterior pasaban. No hace falta que el código haya cambiado. En una comparación de 0.17.7 contra 0.17.8, el mismo fragmento pasó de cero avisos a tres: `E713`, `E714` y `RUF021`. Sin `preview`, el fragmento pasó con ambas versiones. Son resultados de una prueba aislada, no un recuento de lo que aparecerá en cualquier repositorio.

La distinción clave es que **una versión estable de la herramienta puede incluir cambios que solo afectan a su modo experimental**. Si en tu editor todo se ve bien pero CI empezó a fallar, comprueba tanto la versión como el modo y la selección efectiva de reglas antes de tocar el código.

## Qué cambió entre 0.17.7 y 0.17.8

Las [notas de Ruff 0.17.8](https://github.com/astral-sh/ruff/releases/tag/0.17.8) agrupan el cambio bajo *Preview features*: reclasifican 224 reglas; de ellas, algunas pasan a formar parte de la selección predeterminada y otras salen de ella. Para esta prueba escogimos tres fáciles de reconocer: `E713` para una negación de pertenencia, `E714` para una negación de identidad y `RUF021` para hacer explícita la precedencia en una expresión que mezcla `and` con `or`. Las tres ya existían: en la [versión anterior](https://github.com/astral-sh/ruff/releases/tag/0.17.7) pudieron activarse por código en el ensayo.

El ajuste importa si usas **los valores predeterminados de preview**, incluso cuando sumas reglas con `lint.extend-select`. No significa que debas añadir `E713` a mano para recibirla en ese escenario. Tampoco significa que un proyecto que eligió explícitamente `lint.select` vaya a recibir las mismas reglas. `select` determina la base y `extend-select` añade reglas a esa base; la [documentación del linter](https://docs.astral.sh/ruff/linter/#rule-selection) explica cómo intervienen además `ignore` y los argumentos de línea de comandos. Si seleccionas familias o categorías amplias, incluso una decisión explícita puede abarcar reglas nuevas o reclasificadas en otra actualización.

## El mismo código con dos versiones

Guarda este fragmento como `ejemplo.py`. No requiere paquetes Python adicionales y no consulta ningún servicio:

```python
def allowed(value, items, a, b, c):
    absent = not value in items
    missing = not value is None
    ready = a and b or c
    return absent, missing, ready
```

Ejecutamos las dos distribuciones fijadas de Ruff en Linux, con el fragmento por stdin, sin caché y sin cargar configuraciones locales. Estos comandos reproducen las dos variantes principales con `uvx`:

```bash
for version in 0.17.7 0.17.8; do
  uvx --from "ruff==${version}" ruff --version
  uvx --from "ruff==${version}" ruff check --no-cache --isolated --output-format concise - < ejemplo.py
  uvx --from "ruff==${version}" ruff check --no-cache --isolated --preview --output-format concise - < ejemplo.py
done
```

| Selección del ensayo | Ruff 0.17.7 | Ruff 0.17.8 |
| --- | --- | --- |
| Predeterminada, sin preview | Sin avisos | Sin avisos |
| Predeterminada, con preview | Sin avisos | E713, E714 y RUF021 |
| Preview con `--select E713,E714,RUF021` | E713, E714 y RUF021 | E713, E714 y RUF021 |
| Preview con `--select F` | Sin avisos | Sin avisos |

El proceso terminó con código 0 en los casos limpios y 1 al encontrar avisos. No corrimos `--fix`, no analizamos un proyecto real y no medimos rendimiento. El tercer renglón controla que no estemos confundiendo **existencia de la regla** con **activación predeterminada**. El cuarto muestra que en este ejemplo seleccionar solo `F` evita incorporar la base de reglas de preview, no que `F` sea una selección suficiente para todos los proyectos.

## Cómo leer las tres alertas

Las reglas [E713](https://docs.astral.sh/ruff/rules/not-in-test/) y [E714](https://docs.astral.sh/ruff/rules/not-is-test/) sugieren expresar la negación junto al operador: `value not in items` y `value is not None`. Ambas conservan lo que el código estaba preguntando. No sustituyas una comparación explícita con `None` por `if not value`: esa otra expresión también trataría como ausentes valores válidos como `0` y `""`.

[RUF021](https://docs.astral.sh/ruff/rules/unclear-boolean-precedence/) hace visible un agrupamiento que Python ya aplica. En el ejemplo, la forma equivalente es `(a and b) or c`, **no** `a and (b or c)`. Con `a=False`, `b=False` y `c=True`, la primera es verdadera y la segunda es falsa. Si tu intención de negocio era el segundo resultado, el cambio no es solo de estilo: escribe un caso de prueba y trátalo como un cambio de comportamiento independiente.

## Qué comprobar antes de actualizar tu CI

1. **Anota lo que ejecuta cada entorno.** Comprueba `ruff --version` en CI y en el editor o su entorno. Revisa `preview` y los argumentos reales; un `--select` del job tiene prioridad sobre lo que esperabas del TOML.
2. **Compara dos versiones sobre el mismo commit.** Ejecuta `ruff check` sin `--fix` con la configuración de proyecto, manteniendo iguales rutas y flags. Guarda el código de salida y los avisos por regla. Evita usar `--isolated` en este paso: sirve para explicar el cambio, pero omite precisamente la configuración que quieres evaluar.
3. **Decide si quieres seguir los valores predeterminados.** Si sí, conserva `extend-select` y trata los avisos nuevos al actualizar. Si necesitas que esas tres reglas sean una exigencia deliberada, añade sus códigos a la selección que ya has revisado y conserva el resto de comprobaciones. No reemplaces toda la lista por `F` solo porque el ensayo quedó limpio.
4. **Separa actualización y cambios semánticos.** Confirma primero los avisos, luego revisa los cambios y ejecuta los tests, en particular los casos límite de las condiciones booleanas. Si la CI debe ser reproducible, fija la versión de Ruff en la misma fuente que consulta el job y alinea el editor con ella.

No hace falta activar `preview` para todo el equipo a partir de esta noticia. El cambio útil es poder distinguir un aviso incorporado por el perfil de lint de un defecto nuevo introducido en el código. Una comparación con versiones fijadas y la misma configuración te da ese diagnóstico sin silenciar comprobaciones que el proyecto sí quería conservar.

## Fuentes y referencias

- [Ruff: versión 0.17.8](https://github.com/astral-sh/ruff/releases/tag/0.17.8)
- [Ruff: versión 0.17.7](https://github.com/astral-sh/ruff/releases/tag/0.17.7)
- [Ruff: selección de reglas](https://docs.astral.sh/ruff/linter/#rule-selection)
- [Ruff: E713](https://docs.astral.sh/ruff/rules/not-in-test/)
- [Ruff: E714](https://docs.astral.sh/ruff/rules/not-is-test/)
- [Ruff: RUF021](https://docs.astral.sh/ruff/rules/unclear-boolean-precedence/)
