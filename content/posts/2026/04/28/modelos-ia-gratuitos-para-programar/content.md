Elegir un modelo gratuito para programar ya no significa resignarse a sugerencias obsoletas ni a código roto. Hoy, **Qwen2.5-Coder y Qwen3-Coder** dominan el segmento de pesos abiertos para desarrollo general y flujos agentivos; **DeepSeek-V3 y DeepSeek-R1** ofrecen razonamiento profundo y resolución de bugs complejos a gran escala; **Devstral y Codestral** (Mistral AI) destacan en edición estructurada y completado *Fill-in-the-Middle*; y **Gemini 2.5 Flash/Pro** a través de Google AI Studio proporciona ventanas de contexto masivas sin pagar suscripción.

Sin embargo, el mayor error al seleccionar un modelo "gratuito" consiste en confundir dos conceptos que tienen implicaciones técnicas y económicas completamente distintas: **modelos de pesos abiertos (*open weights*)** e **inferencia gratuita alojada**. Un modelo con licencia Apache 2.0 o MIT puede requerir un clúster de GPUs si supera los 400.000 millones de parámetros, mientras que un modelo propietario cerrado puede ofrecerse gratis vía API con límites diarios generosos.

Esta investigación evalúa qué familias merece la pena utilizar hoy para programación real, cómo interpretar los *benchmarks* independientes sin dejarse engañar por cifras de marketing y qué modelo conviene asignar a cada tipo de tarea.

## Pesos abiertos frente a inferencia gratuita: la distinción fundamental

Antes de comparar puntuaciones, conviene separar las dos dimensiones que determinan si un modelo es realmente utilizable sin coste en tu entorno:

- **Disponibilidad de los pesos y licencia:** modelos como Qwen2.5-Coder, Qwen3-Coder, Devstral, DeepSeek-V3/R1 o Llama publican sus pesos. Puedes descargarlos, cuantizarlos y ejecutarlos en tu propia máquina o servidor privado. Pero "pesos abiertos" no equivale a "cabe en tu portátil": un modelo Mixture-of-Experts (MoE) de 671B de parámetros totales como DeepSeek-V3 es inviable en un PC doméstico aunque su licencia sea permisiva.
- **Inferencia gratuita alojada:** servicios como Google AI Studio, Groq, Cerebras, GitHub Models o las rutas `:free` de OpenRouter asumen el coste de GPU y te permiten consultar modelos grandes (tanto abiertos como propietarios) a cambio de límites por minuto o por día, menor prioridad o condiciones específicas sobre retención de datos.

:::note
La estrategia más eficaz en producción personal consiste en combinar ambos mundos: modelos de pesos abiertos de 7B a 32B en local para autocompletado y código privado, y modelos grandes vía API gratuita para análisis de repositorios extensos o depuración compleja.
:::

## Cómo leer los *benchmarks* de programación sin caer en trampas

Las tablas promocionales de los laboratorios suelen destacar la métrica que más les favorece. Para evaluar modelos de programación con rigor, conviene cruzar al menos tres *benchmarks* independientes que miden habilidades distintas:

1. **SWE-bench Verified (`swebench.com`):** evalúa si un modelo, integrado en un arnés agentivo (*scaffold*), logra resolver *issues* reales de repositorios open source explorando archivos, aplicando parches multiarchivo y pasando las pruebas unitarias existentes. Es el indicador más cercano a ingeniería de software real, pero depende mucho del arnés utilizado (OpenHands, SWE-agent, etc.): comparar dos puntuaciones obtenidas con arneses distintos no es riguroso.
2. **LiveCodeBench (`livecodebench.github.io`):** recopila problemas algorítmicos y de programación competitiva con fecha posterior al corte de entrenamiento para reducir la contaminación de datos (*data contamination*). Mide capacidad algorítmica pura y razonamiento paso a paso, aunque no captura el trabajo con arquitecturas complejas ni múltiples archivos.
3. **Aider Polyglot (`aider.chat/docs/leaderboards/`):** evalúa la capacidad de editar código correctamente en varios lenguajes (Python, JavaScript/TypeScript, Rust, C++, Go, Java) respetando formatos de *diff* y sin romper sintaxis. Es extremadamente útil para predecir si un modelo se comportará bien dentro de herramientas como Aider, Cline u OpenCode.

### Qué no mide ningún *benchmark* público

Ninguno de estos indicadores garantiza por sí solo que un modelo respete las fronteras de tu dominio, mantenga un diseño limpio o evite introducir deuda técnica silenciosa. Incluso un modelo con alta puntuación en SWE-bench puede degradar una base de código si trabaja sin reglas explícitas, como se analiza en [por qué los agentes de IA escriben código rápido pero destruyen la arquitectura](/posts/agentes-ia-escriben-codigo-rapido-pero-destruyen-arquitectura/).

## Radiografía de las familias que sí merece la pena usar

### 1. Familia Qwen: Qwen2.5-Coder y Qwen3-Coder (Alibaba)

La línea Qwen se ha consolidado como la referencia más equilibrada en pesos abiertos para programación por una razón práctica: cubre desde tamaños diminutos aptos para portátiles modestos hasta modelos frontera para flujos agentivos.

- **Qwen2.5-Coder (0.5B a 32B):** entrenado sobre más de 5,5 billones de tokens con soporte para 92 lenguajes y ventana de contexto de 128K tokens. Su variante **32B-Instruct** marcó un punto de inflexión al igualar el rendimiento de modelos comerciales como GPT-4o en tareas atómicas de generación y reparación de código (alcanzando 73,7 % en el *benchmark* de Aider en su informe técnico oficial). Las versiones de **7B y 14B** siguen siendo de las mejores opciones locales para autocompletado FIM (*Fill-in-the-Middle*) y asistencia en máquinas con 8 a 16 GB de VRAM.
- **Qwen3-Coder (incluyendo variantes MoE 480B-A35B y variantes compactas como Qwen3-Coder-Next):** entrenado explícitamente mediante aprendizaje por refuerzo agentivo (*Agentic RL*) sobre horizontes largos, con fuerte foco en llamadas a herramientas, navegación de repositorios y ciclos iterativos en terminal. En evaluaciones sobre **SWE-bench Verified**, las variantes mayores de Qwen3-Coder han situado a los pesos abiertos en el rango del **67 % al 70 %** según el arnés utilizado, cerrando gran parte de la brecha frente a modelos propietarios de pago.

**Cuándo elegirlo:** Qwen2.5-Coder (7B/14B/32B) es el estándar local más fiable para autocompletado y edición rápida; Qwen3-Coder (vía API gratuita o servidor con alta VRAM) es una de las mejores opciones abiertas para agentes multiarchivo.

### 2. Familia DeepSeek: DeepSeek-V3 y DeepSeek-R1

DeepSeek transformó la economía de los modelos de pesos abiertos al combinar arquitecturas Mixture-of-Experts muy eficientes (671B de parámetros totales con ~37B activos por token en V3) con entrenamiento por refuerzo orientado a razonamiento verificable en R1.

- **DeepSeek-V3 (y sus iteraciones V3.1/V3.2):** destaca en generación general de código, comprensión de bases de código extensas y seguimiento de instrucciones complejas. Mientras las primeras iteraciones se movían en torno al 45 % en SWE-bench Verified con arneses abiertos estándar, las actualizaciones posteriores han escalado hasta cifras cercanas al **66 %** bajo configuraciones agentivas optimizadas.
- **DeepSeek-R1:** introduce cadena de pensamiento explícita (*reasoning tokens*). No es el modelo ideal para autocompletado instantáneo por su mayor latencia, pero brilla al diagnosticar errores sutiles de concurrencia, diseñar algoritmos no triviales, revisar consultas SQL complejas o planificar refactorizaciones antes de escribir código.

**Cuándo elegirlo:** vía API gratuita (por ejemplo, rutas `:free` de OpenRouter o proveedores de inferencia abierta) para depuración difícil, diseño de pruebas y arquitectura; en local solo a través de versiones destiladas pequeñas cuando la privacidad manda, asumiendo que su calidad queda lejos del modelo completo de 671B.

### 3. Familia Mistral para ingeniería: Devstral y Codestral

Mistral AI divide su oferta de programación en dos especializaciones muy claras que conviene no mezclar:

- **Codestral (~22B):** optimizado para baja latencia, completado *inline* (FIM) y soporte multilingüe rápido. Su licencia no es Apache 2.0 estándar (utiliza licencia específica de Mistral para uso no comercial en ciertos pesos), pero su API experimental y su velocidad lo han convertido en favorito para editores como Continue.
- **Devstral (colaboración con All Hands AI):** diseñado desde cero como modelo **agentivo de ingeniería de software** bajo licencia permisiva **Apache 2.0**. En su lanzamiento oficial, Devstral alcanzó un **46,8 % en SWE-bench Verified** usando el arnés abierto OpenHands, superando a modelos abiertos mucho más grandes de generaciones previas con un tamaño desplegable en hardware local de gama alta (24B en su línea Small). Su mayor fortaleza es la fiabilidad al invocar herramientas JSON y aplicar parches precisos sin alucinar rutas de archivo.

**Cuándo elegirlo:** Devstral es la elección natural si quieres correr un agente local con OpenCode, Cline o OpenHands en una única GPU de 24 GB VRAM (o un Mac con 32–64 GB de memoria unificada) priorizando precisión de herramientas sobre charla genérica.

### 4. Gemini 2.5 Flash y Pro en Google AI Studio

Aunque no son modelos de pesos abiertos, los modelos **Gemini 2.5** accesibles de forma gratuita mediante Google AI Studio (y sin tarjeta de crédito) representan probablemente la opción de mayor capacidad bruta gratuita del mercado para desarrolladores individuales.

Su ventaja diferencial no es solo la calidad de código, sino la **ventana de contexto nativa de 1 millón de tokens**. Esto permite cargar especificaciones largas, registros completos de errores, esquemas de bases de datos y decenas de módulos relacionados sin truncar información crítica. Además, su soporte multimodal resulta muy práctico para depurar interfaces a partir de capturas de pantalla o convertir diagramas en código base.

El intercambio es igualmente claro: **en el nivel gratuito de Google AI Studio los datos enviados pueden utilizarse para mejorar los modelos de Google**. Por tanto, es extraordinario para proyectos personales, aprendizaje, código open source y prototipos, pero inadecuado para código propietario confidencial o datos personales regulados.

### 5. Familia Llama (Meta): el comodín ultrarrápido en inferencia remota

Los modelos generales **Llama 3.3 70B** (y las generaciones recientes de Llama) no están especializados exclusivamente en código como Qwen-Coder o Devstral, pero cuentan con una ventaja operativa difícil de ignorar: **están optimizados en aceleradores de inferencia ultrarrápida como Groq y Cerebras**, donde ofrecen cientos de tokens por segundo de forma gratuita.

Para tareas auxiliares de ingeniería —generar *mocks*, escribir documentación técnica, redactar mensajes de *commit*, traducir tipos JSON a interfaces TypeScript o actuar como `small_model` en OpenCode— la combinación de Llama 70B + Groq/Cerebras ofrece una velocidad que hace que el flujo de trabajo sea casi instantáneo.

## Matriz comparativa por tipo de tarea de programación

| Modelo / Familia | Licencia / Acceso | Contexto típico | Autocompletado (FIM) | Edición multiarchivo / Agente | Razonamiento / Depuración | Mejor vía gratuita |
|---|---|---|---|---|---|---|
| **Qwen2.5-Coder (7B / 14B / 32B)** | Apache 2.0 (pesos abiertos) | 32K–128K | Excelente | Buena (32B) / Básica (7B) | Buena | Local (Ollama / LM Studio) |
| **Qwen3-Coder (MoE / Next)** | Pesos abiertos (Apache 2.0) | 128K–256K | Muy buena | Sobresaliente (~67–70 % SWE-bench Verified) | Muy alta | API gratuita (OpenRouter `:free`) o servidor dedicado |
| **DeepSeek-V3 / R1** | MIT (pesos abiertos) | 64K–128K | Media (no es su foco) | Muy alta (V3.1/V3.2) | Sobresaliente (R1) | API gratuita / OpenRouter `:free` |
| **Devstral (Mistral)** | Apache 2.0 (pesos abiertos) | 128K | Básica (no es su foco) | Muy alta para su tamaño (~46,8 % SWE-bench Verified en lanzamiento) | Alta | Local (GPU 24 GB VRAM) o Mistral Experiment |
| **Codestral (Mistral)** | Licencia Mistral (no comercial en ciertos pesos) | 32K–256K | Excelente | Media | Media | Mistral La Plateforme (Experiment) |
| **Gemini 2.5 Flash / Pro** | Propietario (API gratuita) | Hasta 1M tokens | Buena | Muy alta | Muy alta | Google AI Studio (sin tarjeta) |
| **Llama 3.3 70B** | Licencia Llama Community | 128K | Básica | Media | Buena | Groq / Cerebras / GitHub Models |

## Cómo decidir qué modelo usar: guía práctica por escenario

En lugar de casarte con un único modelo para todo, asigna cada familia al trabajo donde realmente brilla:

### Escenario A: Autocompletado *inline* mientras escribes código
Aquí manda la **latencia** (menos de 300–500 ms) y el soporte nativo de *Fill-in-the-Middle*. Un modelo gigante de razonamiento empeora la experiencia porque tarda demasiado.
- **Mejor opción local:** `qwen2.5-coder:7b` (8 GB VRAM) o `qwen2.5-coder:1.5b` / `3b` si solo dispones de CPU/RAM.
- **Mejor opción remota:** Codestral o planes gratuitos nativos del IDE.

### Escenario B: Agente autónomo que lee, edita y ejecuta pruebas
Aquí mandan la **fiabilidad en llamadas a herramientas (*tool calling*)**, el seguimiento estricto de formato *diff* y una ventana de contexto de al menos 32K–128K tokens.
- **Mejor opción gratuita en nube:** Gemini 2.5 Flash/Pro (código no confidencial) o Qwen3-Coder / DeepSeek-V3 vía rutas gratuitas compatibles con OpenAI.
- **Mejor opción local privada:** Devstral (en GPU de 24 GB VRAM) o Qwen2.5-Coder 32B / 14B cuantizado en `Q4_K_M`.

### Escenario C: Depuración compleja y decisiones de diseño
Cuando un error lleva horas resistiéndose o necesitas evaluar alternativas de arquitectura, la velocidad importa menos que la profundidad analítica.
- **Mejor opción:** DeepSeek-R1 o Gemini 2.5 Pro, suministrando únicamente los archivos relevantes, el *stack trace* real y las restricciones del sistema.

### Escenario D: Tareas auxiliares de alta frecuencia
Resúmenes de PR, generación de *commits*, refactorizaciones mecánicas o conversión de datos.
- **Mejor opción:** Llama 3.3 70B en Groq o Cerebras por su altísima velocidad de salida, configurado como modelo secundario en herramientas como [OpenCode](/posts/instalar-configurar-opencode-programar-ia/).

## Trampas habituales al evaluar modelos gratuitos por tu cuenta

1. **Probar un modelo local con cuantización demasiado agresiva.** Bajar de `Q4_K_M` a `Q2_K` ahorra memoria, pero destruye precisamente lo más frágil en programación: el cierre de llaves, los tipos estrictos y el JSON válido para llamadas a herramientas.
2. **Evaluar con *prompts* de juguete.** Pedir "haz una función de Fibonacci en Python" no distingue un modelo de 3B de uno frontera. Evalúa siempre sobre un bug real de tu repositorio o una refactorización de 3 archivos con pruebas unitarias existentes.
3. **Ignorar el límite de contexto real configurado en tu motor.** Un modelo puede soportar 128K tokens en teoría, pero si Ollama lo carga por defecto a 4.096 tokens, el agente olvidará las instrucciones iniciales y empezará a alucinar código a los dos minutos.

## Cómo llevar estos modelos a tu flujo diario

Una vez identificado el modelo adecuado para tu caso de uso, solo necesitas elegir el canal de ejecución:

- Si priorizas privacidad y dispones de un equipo con 16 GB de RAM o GPU dedicada en Windows, sigue la guía para [ejecutar inteligencia artificial localmente con Ollama y LM Studio](/posts/ejecutar-ia-local-ollama-lm-studio-windows/).
- Si prefieres no sobrecargar tu hardware y conectar estos modelos mediante código o agentes de terminal sin tarjeta de crédito, consulta el directorio de [modelos de IA gratuitos mediante API sin suscripción](/posts/modelos-ia-gratuitos-mediante-api-sin-suscripcion/).
