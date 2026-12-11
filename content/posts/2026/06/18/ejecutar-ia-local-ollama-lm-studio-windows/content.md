Para ejecutar modelos de inteligencia artificial en tu propio PC con Windows sin enviar datos a la nube ni pagar suscripciones, las dos herramientas más sólidas son **Ollama** (ideal como servicio en segundo plano, CLI y backend para editores o agentes) y **LM Studio** (ideal si prefieres una interfaz gráfica para explorar modelos GGUF, ajustar capas en GPU y controlar visualmente el uso de memoria). Con **16 GB de RAM y una GPU de 8 GB de VRAM** ya puedes correr con fluidez modelos de 7B a 8B cuantizados en `Q4_K_M`, suficientes para autocompletado, redacción técnica y asistencia de código offline.

Ambas herramientas comparten el mismo motor de inferencia subyacente (**`llama.cpp`**) y trabajan sobre archivos en formato **GGUF**, pero están pensadas para perfiles de uso distintos. Comprender cuánta memoria real exige cada modelo, cómo afecta la cuantización a la calidad del código y por qué la VRAM marca la diferencia entre una respuesta instantánea y una espera frustrante te evitará horas de pruebas a ciegas.

## Ollama frente a LM Studio: cuál conviene instalar primero

No son excluyentes —puedes tener ambos instalados en Windows sin conflicto siempre que no compitan por la misma VRAM al mismo tiempo—, pero cada uno resuelve mejor un flujo concreto:

| Criterio | Ollama | LM Studio |
|---|---|---|
| **Interfaz principal** | Terminal (CLI) + servicio en segundo plano en la bandeja de Windows | Aplicación de escritorio visual + herramienta CLI oficial (`lms`) |
| **Gestión de GPU y capas** | Automática (detecta NVIDIA CUDA / AMD ROCm o Vulkan y reparte capas) | Control manual granular (deslizadores de capas GPU, estimación previa) |
| **Descarga de modelos** | Biblioteca curada con nombres cortos (`ollama pull qwen2.5-coder:7b`) | Buscador integrado directo sobre Hugging Face (cualquier GGUF) |
| **API local compatible con OpenAI** | Activa en `http://127.0.0.1:11434/v1` | Activable bajo demanda o vía `lms server start` en `http://127.0.0.1:1234/v1` |
| **Mejor caso de uso** | Integración con OpenCode, Cline, Continue, scripts y automatización | Exploración interactiva, chat local, ajuste fino de parámetros y contexto |

:::tip
Si tu objetivo principal es conectar un modelo local a herramientas de programación como VS Code, Continue u [OpenCode](/posts/instalar-configurar-opencode-programar-ia/), empieza por **Ollama**. Si quieres probar distintas cuantizaciones de Hugging Face y ver en pantalla exactamente cuánta VRAM consume el contexto, empieza por **LM Studio**.
:::

## La física de la IA local en Windows: VRAM, RAM y KV Cache

Antes de descargar un archivo de 15 GB, hay una regla física que determina toda la experiencia local: **la inferencia de LLMs está limitada por el ancho de banda de memoria**, no solo por la capacidad de cálculo.

Una tarjeta gráfica dedicada moderna (NVIDIA RTX o AMD Radeon) ofrece anchos de banda de entre 250 y 1.000 GB/s en su VRAM. La memoria RAM DDR4 o DDR5 del sistema suele moverse entre 35 y 90 GB/s. Por eso:

- **100 % en VRAM (GPU):** el modelo cabe entero en la tarjeta gráfica junto con su contexto. Obtienes entre 30 y 100+ tokens por segundo; el texto fluye más rápido de lo que puedes leer.
- **Carga mixta (GPU + RAM):** cuando el modelo excede tu VRAM, `llama.cpp` coloca las capas sobrantes en la RAM del sistema. El rendimiento cae drásticamente porque cada token exige mover datos por el bus PCIe y esperar a la CPU.
- **Solo CPU (RAM):** viable para modelos pequeños (3B a 8B) en procesadores modernos con RAM en doble canal, útil para consultas puntuales, pero lento (3 a 12 tokens/s) para flujos interactivos intensivos.

### El factor olvidado: el tamaño del contexto (KV Cache)

El tamaño del archivo en disco **no es toda la memoria que necesitarás**. Al abrir una conversación larga o pasar varios archivos de código, el motor reserva memoria adicional para la caché de atención (*KV Cache*), que crece linealmente con la longitud de contexto (`num_ctx`). Un modelo de 8B que ocupa 5 GB en disco puede saltar fácilmente a **6,5–8 GB reales en VRAM** en cuanto subes el contexto de 4.096 a 16.384 o 32.768 tokens.

## Cuantización GGUF explicada sin jerga innecesaria

Los modelos se entrenan normalmente en precisión de 16 bits por parámetro (FP16/BF16). Un modelo de 8B en 16 bits necesitaría ~16 GB solo para sus pesos. La **cuantización GGUF** comprime esos pesos a menos bits (8, 6, 4 o incluso 2 bits) para que quepan en hardware doméstico.

Las variantes que debes conocer en la práctica son tres:

- **`Q4_K_M` (4 bits, equilibrio medio):** ocupa aproximadamente **0,55 a 0,60 GB por cada mil millones de parámetros** (un modelo de 8B ronda los 4,8–5 GB). Es el punto óptimo universal entre velocidad, memoria y preservación de calidad, y el formato que Ollama descarga por defecto en la mayoría de modelos.
- **`Q6_K` / `Q8_0` (6 a 8 bits):** `Q8_0` consume cerca de **1,0 a 1,1 GB por mil millones de parámetros** (un 8B ocupa ~8,5 GB). Ofrece calidad prácticamente indistinguible del modelo original en 16 bits, recomendable solo si te sobra VRAM.
- **`Q2_K` / `Q3_K` (2 a 3 bits):** reducen mucho el tamaño, pero degradan visiblemente la sintaxis de programación y el seguimiento de instrucciones. En tareas de código, casi siempre es mejor usar un modelo más pequeño en `Q4_K_M` (por ejemplo, 7B en `Q4_K_M`) que un modelo más grande comprimido a 2 bits.

## Tabla orientativa de requisitos en Windows

La siguiente tabla incluye un margen realista para la caché de contexto en sesiones de trabajo normales (4K–8K tokens). Si vas a trabajar con ventanas de 32K tokens en agentes de código, añade entre 2 y 4 GB adicionales de margen.

| Tamaño del modelo | Memoria total aprox. (`Q4_K_M`) | Memoria total aprox. (`Q8_0`) | Hardware recomendado en Windows | Rendimiento esperado |
|---|---|---|---|---|
| **3B** (ej. Llama 3.2 3B, Qwen2.5-Coder 3B) | ~2,5 – 3 GB | ~4 – 4,5 GB | 8 GB RAM o GPU de 4 GB VRAM | Muy rápido incluso en portátiles sin GPU dedicada |
| **7B / 8B** (ej. Qwen2.5-Coder 7B, Llama 3.1 8B) | ~5,5 – 6,5 GB | ~9,5 – 10,5 GB | **GPU 8 GB VRAM** (Q4) / **12 GB VRAM** (Q8) o 16 GB RAM | Fluido en 8 GB VRAM; aceptable en CPU moderna |
| **14B** (ej. Qwen2.5-Coder 14B) | ~10 – 11,5 GB | ~16 – 17 GB | **GPU 12 a 16 GB VRAM** (Q4) o 24–32 GB RAM | Excelente equilibrio para programación local |
| **24B / 32B** (ej. Devstral, Qwen2.5-Coder 32B) | ~16 – 24 GB | ~28 – 36 GB | **GPU 24 GB VRAM** (RTX 3090/4090) o 32–64 GB RAM | Nivel muy alto en local; exige GPU de 24 GB para velocidad óptima |

## Instalación y puesta en marcha con Ollama en Windows

### 1. Instalación rápida vía PowerShell

Puedes descargar el instalador gráfico desde `ollama.com/download/windows` o instalarlo directamente desde PowerShell:

```powershell title="Instalar Ollama en Windows"
irm https://ollama.com/install.ps1 | iex
```

Al finalizar, Ollama queda ejecutándose en segundo plano (verás su icono en la bandeja del sistema de Windows) y registra el comando `ollama` en tu terminal.

### 2. Comandos esenciales y verificables

Descarga un modelo especializado en programación sin iniciar aún el chat:

```powershell title="Descargar un modelo y listar los instalados"
ollama pull qwen2.5-coder:7b
ollama list
```

Ejecuta una sesión interactiva en la terminal:

```powershell title="Ejecutar una sesión interactiva"
ollama run qwen2.5-coder:7b
```

Mientras el modelo está cargado (puedes abrir una segunda pestaña de PowerShell), verifica en tiempo real si realmente está usando tu tarjeta gráfica o si cayó a CPU:

```powershell title="Comprobar uso real de GPU y VRAM"
ollama ps
```

Fíjate en la columna **`PROCESSOR`**: si muestra `100% GPU`, toda la inferencia corre en tu VRAM a máxima velocidad. Si ves algo como `65% GPU / 35% CPU`, el modelo superó tu memoria de vídeo y parte de las capas están en RAM.

### 3. Ajustar la ventana de contexto en Ollama

Por defecto, Ollama suele iniciar con una ventana de 4.096 tokens para ahorrar memoria. Dentro de una sesión interactiva puedes ampliarla temporalmente:

```text
/set parameter num_ctx 16384
```

O configurarla de forma global en Windows definiendo la variable de entorno `OLLAMA_CONTEXT_LENGTH` (por ejemplo, `16384`) y reiniciando la aplicación Ollama desde la bandeja del sistema.

## Instalación y uso avanzado con LM Studio en Windows

1. Descarga el instalador oficial para Windows (x64 o ARM) desde `lmstudio.ai` y ejecútalo.
2. En la pestaña de búsqueda (icono de lupa), busca un modelo como `Qwen2.5-Coder-7B-Instruct` o `Devstral`. LM Studio muestra un indicador visual que te avisa de si la cuantización elegida cabe completamente en tu GPU, parcialmente o solo en CPU antes de descargarla.
3. Carga el modelo y revisa el panel derecho de configuración: ahí puedes ajustar **GPU Offload** (número de capas en tarjeta gráfica) y **Context Length** de forma exacta.

### Aprovechar la CLI oficial `lms` en Windows

Muchos usuarios desconocen que LM Studio incluye la utilidad de línea de comandos **`lms`**, muy práctica para automatizar cargas y estimar memoria sin abrir menús:

```powershell title="Estimar memoria y gestionar modelos con lms"
lms load --estimate-only qwen2.5-coder-7b-instruct
lms load qwen2.5-coder-7b-instruct --gpu max
lms ps
lms server start
```

En esa secuencia, `--estimate-only` evalúa si el modelo cabe en tu hardware antes de cargarlo, `--gpu max` descarga todas las capas posibles en la tarjeta gráfica, `lms ps` confirma los modelos activos en memoria y `lms server start` levanta el servidor local compatible con OpenAI en el puerto `1234`.

Si en algún momento necesitas forzar ejecución solo en CPU (por ejemplo, mientras juegas o renderizas vídeo con la GPU), basta con usar `--gpu off`, o un reparto intermedio como `--gpu 0.5`.

## Conectar tu IA local a herramientas y aplicaciones web

Tanto Ollama (`http://127.0.0.1:11434/v1`) como LM Studio (`http://127.0.0.1:1234/v1`) exponen un *endpoint* compatible con la API de chat de OpenAI. Puedes verificar que el servidor local responde correctamente desde PowerShell antes de conectarlo a tu IDE:

```powershell title="Verificar endpoint local de Ollama"
Invoke-RestMethod -Uri "http://127.0.0.1:11434/v1/models"
```

Este estándar permite conectar tu máquina local en segundos a Cline, Continue, Zed, OpenCode o Aider sin modificar el código cliente. Y si estás construyendo utilidades web que priorizan privacidad y ejecución sin infraestructura externa, este enfoque complementa bien las arquitecturas descritas en [cómo construir aplicaciones web útiles sin backend ni base de datos](/posts/aplicaciones-web-utiles-sin-backend-ni-base-de-datos/).

## Solución de problemas frecuentes en Windows

| Problema | Diagnóstico rápido | Cómo resolverlo |
|---|---|---|
| **Generación extremadamente lenta (1–3 tokens/s) teniendo GPU dedicada** | `ollama ps` muestra porcentaje en CPU o `100% CPU` | Actualiza los controladores oficiales de NVIDIA (CUDA) o AMD; si el modelo es muy grande, baja a `Q4_K_M` o a un modelo de 7B/8B |
| **Error *Out of Memory* (OOM) al subir el contexto** | La suma de pesos + KV Cache supera tu VRAM disponible | Reduce `num_ctx` (de 32K a 8K o 16K), cierra pestañas de navegador con aceleración por hardware o usa una cuantización más compacta |
| **El disco `C:` se llena al descargar varios modelos** | Los pesos GGUF se guardan por defecto en `%USERPROFILE%\.ollama\models` | Define la variable de entorno `OLLAMA_MODELS` apuntando a otra unidad SSD (ej. `D:\ollama-models`) y reinicia Ollama |
| **El cliente de programación devuelve *Connection Refused*** | El servicio local no está escuchando o el puerto es distinto | Comprueba que Ollama está activo en la bandeja del sistema (puerto `11434`) o ejecuta `lms server start` en LM Studio (puerto `1234`) |
| **Respuestas repetitivas o código cortado en tareas de programación** | Modelo demasiado pequeño o cuantización inferior a 4 bits (`Q2_K`) | Cambia a un modelo entrenado específicamente para código (`qwen2.5-coder` o `devstral`) en `Q4_K_M` como mínimo |

:::caution
Mantener un modelo cargado en VRAM de forma indefinida consume memoria gráfica incluso en reposo. Ollama descarga automáticamente el modelo tras 5 minutos de inactividad por defecto (`OLLAMA_KEEP_ALIVE`), y en LM Studio puedes expulsarlo manualmente con `lms unload --all` cuando termines tu sesión.
:::

Ejecutar IA en local en Windows ha dejado de ser un experimento de laboratorio: con una GPU de gama media y un modelo bien elegido puedes trabajar sin conexión, con latencia predecible y con control absoluto sobre tu código. Si todavía dudas sobre qué modelo descargar según tu VRAM, consulta la comparativa en [modelos de inteligencia artificial gratuitos para programar](/posts/modelos-ia-gratuitos-para-programar/).
