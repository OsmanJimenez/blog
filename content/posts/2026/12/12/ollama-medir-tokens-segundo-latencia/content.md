En Ollama, **velocidad de generación** y **tiempo hasta que aparece la primera respuesta** contestan preguntas diferentes. Para la primera, divide `eval_count` por `eval_duration` expresado en segundos. Para la segunda, cronometra desde el cliente hasta el primer contenido no vacío en una respuesta por streaming. Si la primera va bien y la segunda va mal, cambiar a otro modelo sin medir carga y tamaño del prompt puede empeorar la calidad sin arreglar la espera.

Este protocolo sirve para elegir un modelo local para un flujo concreto, por ejemplo clasificar incidencias de un agente de código antes de que otro modelo redacte una solución. No demuestra qué modelo es mejor en general, ni añade un benchmark de hardware: se comprobó con un fixture sintético la conversión de nanosegundos y la distinción entre primer contenido y fin de la respuesta; los valores ilustrativos no son inferencia medida en este artículo.

## Separa las fases antes de comparar

| Medición | Qué pregunta responde | Fuente |
| --- | --- | --- |
| Carga del modelo | ¿La primera llamada paga por cargar pesos u otros recursos? | `load_duration` del servidor |
| Lectura del prompt | ¿Qué cambia al pasar de un fragmento corto a un contexto largo? | `prompt_eval_count` y `prompt_eval_duration`; registra conteo cacheado si está disponible |
| Espera del primer texto | ¿Cuándo ve el usuario texto de respuesta? | reloj monotónico del cliente y primer `response` con contenido |
| Generación | ¿A qué ritmo produce tokens una vez que genera? | `eval_count * 1e9 / eval_duration` |
| Fin de la tarea | ¿Cuándo puedo usar la salida completa? | reloj de cliente; añade la validación posterior si forma parte del trabajo |

No dividas los tokens generados por `total_duration` si lo que anuncias es rendimiento de decodificación: meterías en el denominador fases que no generan salida. En cambio, para una cola de tareas sí interesa cuánto tarda cada unidad **antes de que llegue la siguiente**, incluido cualquier tiempo fuera del servidor. Son dos medidas válidas con nombres diferentes. Tampoco confundas primer evento del stream con primer texto: puede haber un evento sin respuesta visible o un campo `thinking` independiente. Si la interfaz muestra ese razonamiento como estado, mide ese primer evento aparte.

## Mide desde el mismo cliente que usará el modelo

Este ejemplo usa Python y la API local, con un nombre de modelo que debes cambiar por uno ya instalado. No manda archivos fuera del equipo. Con un backend local compartido, confirma que no haya otras llamadas durante la comparación. Ajusta el límite y el contexto a tu tarea, dejándolos iguales entre intentos comparables.

```python
import json
import sys
from time import monotonic
from urllib.request import Request, urlopen

def resumen(ultimo, primero, final):
    tokens = ultimo.get("eval_count")
    ns = ultimo.get("eval_duration")
    def ms(campo):
        n = ultimo.get(campo)
        return n / 1e6 if isinstance(n, (int, float)) else None
    return {
        "primer_texto_ms": primero * 1000 if primero is not None else None,
        "fin_ms": final * 1000,
        "carga_ms": ms("load_duration"),
        "prompt_ms": ms("prompt_eval_duration"),
        "tokens_prompt": ultimo.get("prompt_eval_count"),
        "tokens_prompt_cache": ultimo.get("prompt_eval_cached_count"),
        "tokens_salida": tokens,
        "tokens_s_generacion": tokens * 1e9 / ns
            if isinstance(tokens, int) and isinstance(ns, int) and ns > 0
            else None,
        "fin_motivo": ultimo.get("done_reason"),
    }

def muestra(modelo):
    payload = {
        "model": modelo,
        "prompt": "Clasifica como interfaz, datos o despliegue: una tabla se corta en móvil.",
        "stream": True,
        "keep_alive": "5m",
        "options": {"temperature": 0, "num_predict": 80, "num_ctx": 2048},
    }
    req = Request(
        "http://127.0.0.1:11434/api/generate",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    inicio = monotonic()
    primero = None
    ultimo = None
    partes = []
    with urlopen(req, timeout=120) as respuesta:
        for linea in respuesta:
            evento = json.loads(linea)
            if evento.get("error"):
                raise RuntimeError(evento["error"])
            texto = evento.get("response") or ""
            if primero is None and texto.strip():
                primero = monotonic() - inicio
            partes.append(texto)
            if evento.get("done") is True:
                ultimo = evento
                break
    if ultimo is None:
        raise RuntimeError("El stream terminó sin evento final")
    fin = monotonic() - inicio
    return resumen(ultimo, primero, fin), "".join(partes)

if __name__ == "__main__":
    for _ in range(7):
        metricas, texto = muestra(sys.argv[1])
        print(json.dumps({"metricas": metricas, "respuesta": texto}, ensure_ascii=False))
```

Con una salida sintética de 120 tokens generados en 4.000.000.000 nanosegundos, el cálculo correcto es **30 tokens/s**. Si el servidor no reporta duración, no se puede calcular esa velocidad; devuelve un valor ausente, no cero, infinito ni el tiempo de pared. Si no aparece texto, conserva ese dato como ausencia y no conviertas el final del stream en un tiempo al primer token. El ejemplo mantiene la salida para que el lector compruebe la calidad; en uso real no almacenes prompts ni textos sensibles en logs de rendimiento, y separa claramente la telemetría de cualquier conjunto de evaluación.

## Compara dos modelos sin premiar el caso más fácil

**Empieza por un resultado que se pueda aprobar o rechazar.** Para clasificación, usa etiquetas permitidas y un conjunto de entradas con respuesta conocida. Para resumir, define qué hechos no se pueden perder. Si un modelo siempre responde con una frase muy corta, su tiempo al final puede ser el menor incluso siendo inútil para tu aglutinador de tareas. Puntúa calidad y tasa de respuestas aceptables junto con latencia. La guía de [evaluación de extracción JSON local](/posts/evaluar-extraccion-documentos-json-llm-local/) muestra cómo separar forma válida de hechos realmente respaldados si ese es tu caso.

**Distingue residente, caché de contexto y hardware.** Un modelo en memoria no garantiza que tenga parte de tu prompt en caché; un prompt idéntico repetido tampoco representa una cola de peticiones diferentes. Registra el modelo y su revisión o digest, el hardware, la versión de Ollama, la cuantización, el contexto, el límite de salida y cuántos tokens entraron y salieron. Consulta `/api/ps` para comprobar residencia y memoria reportada. Si simulas arranque en frío, descarga el modelo entre muestras con el mecanismo documentado de `keep_alive: 0` y confirma que ya no sigue residente. Eso no obliga al sistema operativo a olvidar sus propios archivos cacheados: escribe «modelo no residente», no «disco en frío».

**Prueba contextos y orden sin sesgo.** Alterna modelos en bloques de prueba; cada bloque residente requiere volver a comprobar residencia. Mide por separado un caso de contexto corto y otro largo. En la prueba residente con llamadas independientes, cambia entradas dentro de un conjunto equilibrado para no convertir todo en medición de caché. Fija temperatura y límites, revisa si el servidor detuvo la salida por longitud y evita filtrar esos fallos al interpretar el rendimiento. Los tokenizadores pueden producir distintos conteos para el mismo texto: si el objetivo es tiempo por tarea, mira también reloj de pared y calidad, no solo tokens/s.

Una tabla útil para decidir incluye mediana del primer texto, mediana al final, rango observado, número de muestras y porcentaje de respuestas utilizables. Siete repeticiones ayudan a encontrar una diferencia obvia y no sostienen un p99 fiable. Si tienes una aplicación de trabajo real, ejecuta un segundo ciclo con concurrencia representativa. No extrapoles desde un modelo local sin otras cargas a un portátil editando vídeo y ejecutando un IDE.

Un agente orquestador puede delegar la clasificación a un modelo pequeño solo si la combinación ahorra tiempo **después** de contar validación y reintentos. En un flujo que llama al modelo una sola vez al día, puede pesar más la carga que la velocidad residente; en una cola con prompts largos, quizá gane recortar contexto repetido antes que reemplazar el modelo. La decisión se puede defender cuando dices en cuál fase apareció el ahorro y qué precisión se mantuvo.

## Un ejemplo de decisión sin inventar un benchmark

Supón que estás escogiendo el primer paso de un flujo de revisión que recibe un error breve, emite una etiqueta y entrega esa etiqueta al agente que inspecciona el código. La salida útil es una sola etiqueta, de modo que no necesitas un límite para una explicación de dos párrafos. En el corpus usa etiquetas de ejemplo, añade errores ambiguos donde la respuesta permitida sea «requiere revisión» y deja fuera repos, claves y trazas reales. Antes de correr el benchmark, decide cómo vas a juzgar un resultado: misma etiqueta en una salida parseable, o abstención válida. Un error de timeout o un JSON inválido cuenta como fallo del intento, no como un dato que debes eliminar para mejorar la mediana.

Para ver dónde se va el tiempo, construye tres comparaciones separadas:

1. **Misma tarea y hardware; cambia solo el modelo.** Guarda qué entradas resuelve cada uno y dónde se equivoca. Si ambos sirven, compara sus tiempos en los ejemplos que les pediste en condiciones parejas; conserva también los fallos.
2. **Mismo modelo; cambia el tamaño del contexto.** Prueba un fragmento solo y otro con información auxiliar realmente necesaria. Si la clasificación ya era correcta con inputs cortos, añadir un documento largo puede consumir tiempo en preparación sin mejorar precisión. Compara `prompt_eval_count` y `prompt_eval_duration`, teniendo presentes los tokens cacheados, sin inventar una equivalencia con caracteres.
3. **Misma tarea; usa el flujo final.** Mide el camino completo con modelo local más validación y posible escalamiento frente al que llama al agente principal de entrada. Si el resultado local se descarta a menudo, un buen valor de tokens/s no alcanza para justificar el paso extra.

### Señales de que debes cambiar el experimento, no el modelo

Si todas las respuestas terminan por longitud y ninguna sigue el formato, el tope puede ser demasiado corto para esa tarea. Si obligas el mismo formato a dos modelos y solo uno admite la opción con esa revisión, estás comparando dos configuraciones distintas; regístralo o ajusta el diseño. Si el sistema comienza a intercambiar memoria con el disco, documenta esa condición: un modelo rápido en una máquina dedicada puede ser impracticable con el resto de las herramientas abiertas. No des por hecho que GPU y CPU se usan de la misma manera en dos configuraciones: revisa qué reporta el runtime y confirma los recursos mientras se ejecuta la tarea.

La elección que demostraría la prueba no es «el modelo A es el más rápido», sino «para estas entradas y este hardware, A cumple el umbral de calidad y mi flujo termina antes en estas condiciones». Esa frase conserva los límites aunque cambies posteriormente de equipo, cuantización o aplicación. También establece qué volver a medir si el comportamiento deja de parecerse al ensayo.

Referencias: [API de generación y duraciones](https://docs.ollama.com/api/generate), [respuestas por streaming](https://docs.ollama.com/api/streaming) y [modelos en ejecución](https://docs.ollama.com/api/ps).
