Si buscas sustituir Cursor o la suscripción de pago de GitHub Copilot sin pagar 10 a 20 dólares mensuales, hoy existen tres caminos viables: **usar capas gratuitas alojadas** (como GitHub Copilot Free en VS Code, Windsurf o Gemini Code Assist), **adoptar clientes open source con modelo BYOK** (*Bring Your Own Key*) como Cline, Roo Code, Continue, OpenCode o Aider conectados a APIs gratuitas, o **ejecutar modelos locales** con Ollama o LM Studio para eliminar cualquier cuota externa.

La trampa habitual en la mayoría de listas sobre herramientas "gratuitas" consiste en mezclar productos con filosofías y costes ocultos muy distintos. Una extensión de código abierto no cuesta dinero por la licencia, pero si la conectas a una API de pago terminarás pagando por token; a la inversa, un IDE propietario con plan gratuito te permite empezar en dos minutos, pero impone techos mensuales, telemetría o cambios unilaterales de cuota.

Esta comparativa separa con precisión qué es gratuito de forma real, qué es *freemium* con límites medibles y qué combinación conviene según tu hardware, tu editor y tus requisitos de privacidad.

## Las tres categorías reales de "gratis" en programación asistida por IA

Antes de instalar una extensión o migrar de editor, conviene clasificar cualquier herramienta en una de estas tres categorías operativas:

1. **Software libre o gratuito bajo modelo BYOK (Bring Your Own Key).** El cliente, la extensión o el agente de terminal es abierto y sin suscripción obligatoria (Cline, Roo Code, Continue, Aider, OpenCode). El coste real depende del proveedor de inferencia que conectes: puede ser cero si apuntas a [modelos gratuitos mediante API sin suscripción](/posts/modelos-ia-gratuitos-mediante-api-sin-suscripcion/) o a un servidor local, o variable por consumo si usas claves comerciales.
2. **Planes *freemium* alojados con cuotas mensuales o diarias.** El proveedor regala una fracción de computación para captar usuarios (GitHub Copilot Free, Windsurf Free, Gemini Code Assist para uso individual). No exigen tarjeta de crédito al inicio, pero restringen el número de completados, mensajes de chat o peticiones agentivas.
3. **Ejecución local 100 % sin nube.** Combinas un cliente BYOK con un motor local en tu propia máquina. No hay límites de peticiones ni fuga de código fuente a terceros, aunque el coste se traslada a tu hardware (VRAM, RAM y consumo eléctrico).

:::note
Ningún proveedor comercial regala inferencia de modelos frontera sin límite de forma sostenible. Cuando una herramienta alojada ofrece un plan gratuito generoso, el intercambio suele ser una cuota estricta, modelos más pequeños, menor prioridad en cola o el uso de interacciones para mejorar el servicio.
:::

## Tabla comparativa de alternativas gratuitas a Cursor y GitHub Copilot

La siguiente matriz resume el modelo real de gratuidad, el entorno donde opera cada herramienta, su capacidad para editar múltiples archivos y el principal límite que debes conocer antes de adoptarla.

| Herramienta | Tipo de gratuidad | Entorno principal | Autocompletado inline | Edición multiarchivo / Agente | Privacidad y control del modelo | Principal limitación en uso gratuito |
|---|---|---|---|---|---|---|
| **VS Code + GitHub Copilot Free** | *Freemium* alojado | VS Code, JetBrains, otros IDEs | Sí (hasta 2.000/mes) | Sí (chat y Copilot Edits, 50/mes) | Código enviado a servidores de GitHub/Microsoft | Techo mensual bajo para jornadas intensivas |
| **Cline** | Open source (BYOK) | VS Code | No nativo (enfoque agente) | Sí, muy completo (archivos + terminal) | Total si usas Ollama/LM Studio; depende de API | Sin modelo incluido; el gasto de tokens escala rápido en repos grandes |
| **Roo Code** | Open source (BYOK) | VS Code | No nativo (enfoque agente) | Sí, con modos personalizables | Total con backend local; depende de API | Requiere configurar claves o inferencia local; mantenimiento activo variable frente a Cline |
| **Continue** | Open source (BYOK) | VS Code y JetBrains | Sí (FIM configurable) | Sí (chat y edición contextual) | Muy alta; diseñado para modelos locales y APIs | Exige elegir y mantener la configuración de modelos FIM y chat |
| **Windsurf** | *Freemium* alojado | IDE propio (fork de VS Code) | Sí | Sí (agente Cascade con créditos limitados) | Código procesado en nube propietaria | Créditos agentivos limitados en el plan gratuito; ecosistema propietario |
| **Zed** | Open source (editor) + BYOK / nube | Editor nativo en Rust (macOS, Linux, Windows) | Sí (según proveedor) | Sí (panel de asistente y protocolos de agente) | Alta en modo BYOK / local | Ecosistema de extensiones más reducido que VS Code |
| **OpenCode** | Open source (MIT, BYOK + modelos gratuitos) | Terminal (TUI) y app de escritorio | No (flujo terminal/agente) | Sí, completo con permisos granulares | Muy alta; agnóstico de proveedor y compatible con Ollama | Curva inicial para usuarios acostumbrados solo a GUI |
| **Aider** | Open source (BYOK) | Terminal (CLI) | No | Sí, con *commits* automáticos en Git | Muy alta; soporta APIs y modelos locales | Sin interfaz visual; requiere disciplina con el contexto y Git |
| **Gemini Code Assist** | *Freemium* alojado | VS Code y JetBrains | Sí | Sí (chat contextual y refactorizaciones) | Procesamiento en nube de Google | Cuotas sujetas a revisión y términos de privacidad distintos en planes individuales |

## Análisis técnico herramienta por herramienta

### 1. VS Code + GitHub Copilot Free: la línea base sin fricción

GitHub incorporó un plan gratuito permanente para cuentas individuales de GitHub que no requiere tarjeta de crédito. Según la documentación oficial de GitHub, **Copilot Free** incluye **2.000 completados de código al mes** y **50 peticiones de chat al mes** (lo que abarca el chat lateral, el chat en línea y las ediciones guiadas), con acceso a modelos seleccionados que GitHub actualiza periódicamente. Además, estudiantes verificados, docentes y mantenedores de proyectos open source populares siguen teniendo acceso gratuito al plan completo.

¿Para quién funciona realmente? Para desarrolladores que programan a tiempo parcial, consultan documentación esporádicamente o solo necesitan asistencia puntual en un repositorio pequeño. En una jornada laboral completa de ocho horas, 2.000 completados y 50 interacciones de chat se agotan en pocos días. Cuando eso ocurre, el servicio se pausa hasta el siguiente ciclo mensual.

Su ventaja principal es la integración nativa con VS Code y la ausencia total de configuración. Su desventaja es obvia: sigues dentro de una cuota cerrada y sin control sobre el modelo subyacente.

### 2. Cline y Roo Code: agentes multiarchivo reales dentro de VS Code

Si lo que echas de menos de Cursor es su capacidad para leer varios archivos, proponer un plan, editar código, ejecutar pruebas en la terminal y corregir errores iterativamente, **Cline** es el referente open source más sólido dentro de VS Code.

Cline no intenta reemplazar el autocompletado línea a línea; opera como un agente autónomo con aprobación paso a paso. Antes de modificar un archivo o lanzar un comando en tu shell, te muestra el *diff* o el comando exacto para que lo apruebes. Al ser BYOK, puedes conectarlo a OpenRouter usando modelos etiquetados como `:free`, a Google AI Studio, a Groq o a una instancia local de Ollama.

**Roo Code** nació como un *fork* de Cline con énfasis en modos personalizables (arquitecto, depuración, escritura de código) y perfiles diferenciados por tarea. Aunque ha contado con una comunidad muy activa y flujos interesantes para separar roles, su evolución de extensión ha tenido cambios de dirección que conviene vigilar antes de estandarizarlo en un equipo. Para la mayoría de usuarios individuales que buscan estabilidad a largo plazo en VS Code, Cline suele ser el punto de partida más predecible.

:::warning
Los agentes autónomos en IDE envían grandes volúmenes de contexto en cada turno (árbol de archivos, definiciones, salidas de terminal). Si conectas Cline a una API gratuita con límites bajos por minuto (TPM), chocarás con errores `429 Too Many Requests` si no acotas qué archivos incluyes en el contexto.
:::

### 3. Continue: el reemplazo modular para autocompletado FIM y chat

Mientras Cline se centra en el modo agente, **Continue** destaca por cubrir la otra mitad de la experiencia de Copilot y Cursor: el **autocompletado *inline*** (*Fill-in-the-Middle* o FIM) junto con un panel de chat y edición directa en VS Code y JetBrains.

La fortaleza de Continue es su arquitectura modular: permite asignar un modelo distinto a cada función. Por ejemplo, puedes configurar un modelo local pequeño y veloz (como `qwen2.5-coder:7b` corriendo en Ollama) exclusivamente para autocompletado instantáneo mientras escribes, y reservar un modelo remoto más capaz (vía API gratuita de Gemini o DeepSeek) para explicar código o refactorizar módulos completos.

El inconveniente es el mantenimiento: debes revisar el archivo de configuración cuando cambian los identificadores de modelos o cuando un proveedor modifica sus límites. Además, el proyecto ha experimentado reorganizaciones en sus repositorios, por lo que conviene consultar siempre su documentación oficial antes de copiar configuraciones antiguas.

### 4. Windsurf: el IDE propietario con sabor a Cursor

**Windsurf** (desarrollado por el equipo detrás de Codeium) sigue la misma estrategia de producto que Cursor: un *fork* completo de VS Code diseñado alrededor de la IA, con autocompletado rápido y un flujo agentivo llamado Cascade.

Su plan gratuito ofrece acceso inicial sin coste a autocompletado y a una bolsa limitada de créditos para operaciones de agente. Para quien busca una experiencia pulida "lista para usar" similar a Cursor sin configurar claves ni servidores locales, Windsurf reduce la fricción a cero durante las primeras pruebas.

Sin embargo, sufre exactamente el mismo riesgo estructural que Cursor: dependencia de un IDE propietario, migración de extensiones o configuraciones específicas y exposición a cambios frecuentes en el sistema de créditos del nivel gratuito. Si tu prioridad es no volver a depender de una suscripción que puede cambiar de precio o condiciones mañana, un cliente abierto te ofrece mayor soberanía.

### 5. Zed: velocidad nativa y arquitectura abierta

**Zed** es un editor de código escrito en Rust, de código abierto y con un rendimiento sensiblemente superior al de editores basados en Electron como VS Code, Cursor o Windsurf.

En el terreno de la IA, Zed combina funciones alojadas opcionales con soporte directo para BYOK, servidores locales y protocolos de agentes externos. Esto significa que puedes utilizar Zed de forma completamente gratuita conectando tus propias claves de API gratuitas o un servidor local compatible con la API de OpenAI, disfrutando de edición en línea y chat sin pagar una licencia mensual.

El punto débil de Zed no es la IA, sino el ecosistema: si tu trabajo diario depende de extensiones muy específicas de VS Code (depuradores propietarios, integraciones empresariales o herramientas de frameworks concretos), conviene validar primero si existe soporte equivalente en Zed.

### 6. OpenCode: el agente de terminal agnóstico de proveedor

**OpenCode** representa el giro más relevante en herramientas de desarrollo asistido por IA: sacar al agente del editor y llevarlo directamente a la terminal (TUI) o a una aplicación ligera independiente.

Publicado bajo licencia MIT, OpenCode no te ata a un único laboratorio de IA ni a un IDE concreto. Puedes usarlo junto a Neovim, VS Code, IntelliJ o Zed indistintamente. Soporta múltiples proveedores, incluye acceso a modelos gratuitos seleccionados, permite conectar Ollama o LM Studio, lee instrucciones del repositorio desde `AGENTS.md` y ofrece un sistema de permisos (`allow`, `ask`, `deny`) para controlar qué comandos y escrituras puede ejecutar el agente.

Si quieres profundizar en su puesta en marcha real, tienes la guía paso a paso en [cómo instalar y configurar OpenCode para programar con inteligencia artificial](/posts/instalar-configurar-opencode-programar-ia/).

### 7. Aider: rigor con Git desde la línea de comandos

**Aider** es una de las herramientas open source más maduras para programación en pareja desde la terminal. Su rasgo distintivo es la disciplina con Git: cada cambio aprobado que genera Aider se registra como un *commit* limpio y descriptivo en tu repositorio local, lo que permite revisar `git diff` o revertir con `git reset` sin miedo a destrozar el árbol de trabajo.

Aider funciona de maravilla con modelos abiertos potentes y también con modelos locales para tareas acotadas. Además, su equipo mantiene uno de los *benchmarks* políglotas más citados del sector para medir qué modelos editan código con menos errores de sintaxis y formato. Como contrapartida, no ofrece autocompletado *inline* ni interfaz gráfica; exige sentirse cómodo en la terminal y gestionar explícitamente qué archivos entran en la sesión.

### 8. Gemini Code Assist: cuota individual respaldada por infraestructura de Google

Google ofrece **Gemini Code Assist** como extensión para VS Code y JetBrains con un nivel gratuito orientado a desarrolladores individuales, respaldado por los modelos Gemini con ventanas de contexto amplias.

Es una alternativa cómoda si ya trabajas con cuentas de Google y quieres chat contextual y completados sin configurar múltiples claves. No obstante, al igual que ocurre con Copilot Free o Windsurf, las cuotas diarias o mensuales del nivel individual han sufrido ajustes con el tiempo y los términos de privacidad de los niveles gratuitos difieren de los planes corporativos *Standard* y *Enterprise*. Antes de usarlo en repositorios de clientes, revisa siempre la configuración de telemetría y los términos de uso de datos vigentes.

## El coste oculto que casi nadie evalúa: arquitectura y calidad del código

Cambiar una herramienta de pago por una alternativa gratuita resuelve el problema de la factura mensual, pero no resuelve el problema principal del desarrollo asistido por IA: **la degradación silenciosa de la arquitectura**.

Con modelos gratuitos más pequeños o agentes sin reglas claras, es muy fácil generar código que compila y pasa una prueba superficial mientras duplica lógica de negocio, rompe límites entre capas o introduce dependencias innecesarias. Este fenómeno es independiente del precio de la herramienta y se analiza en detalle en [por qué los agentes de IA escriben código rápido pero destruyen la arquitectura](/posts/agentes-ia-escriben-codigo-rapido-pero-destruyen-arquitectura/).

Por eso, independientemente de si eliges Cline, OpenCode, Continue o Aider, tres prácticas marcan la diferencia en la calidad final:

- **Documentar las fronteras del proyecto** en un archivo de reglas (`AGENTS.md` o equivalente) indicando capas, comandos de verificación y convenciones de tipos.
- **Usar diffs pequeños y verificables**, ejecutando `tsc`, el *linter* y las pruebas unitarias tras cada bloque de cambios.
- **Separar el modelo de autocompletado del modelo de razonamiento**, evitando pedirle a un modelo local de 7B que refactorice doce archivos a la vez.

## Qué combinación gratuita elegir según tu perfil

En lugar de buscar una única herramienta "ganadora", conviene ensamblar un conjunto mínimo que encaje con tu hardware y tu flujo de trabajo real:

| Perfil de desarrollador | Combinación gratuita recomendada | Por qué encaja mejor |
|---|---|---|
| **Usuario de VS Code que quiere cero configuración** | GitHub Copilot Free + Gemini Code Assist (cuando se agote cuota) | Instalación en dos minutos, sin claves API ni consumo de GPU local |
| **Desarrollador que busca experiencia tipo Cursor sin suscripción** | VS Code + **Continue** (autocompletado) + **Cline** (agente) + APIs gratuitas (Google AI Studio / OpenRouter `:free`) | Combina completado *inline* con agente multiarchivo bajo software abierto |
| **Equipo o profesional con requisitos estrictos de privacidad** | **OpenCode** o **Aider** + **Ollama** / **LM Studio** (GPU con 12–24 GB VRAM) | Ningún fragmento de código sale de la máquina local |
| **Perfil minimalista o amante de la terminal / Neovim** | **OpenCode** o **Aider** + APIs gratuitas sin tarjeta | Flujo rápido, sin sobrecarga de Electron y con control total sobre Git y permisos |
| **Equipo con portátil modesto (8–16 GB RAM, sin GPU dedicada)** | **Zed** o VS Code + **Cline** / **OpenCode** conectado a Groq, Cerebras o Google AI Studio | Evita bloquear la CPU local con inferencia lenta y aprovecha inferencia remota gratuita |

## Siguiente paso práctico

Una herramienta de edición es solo la mitad de la ecuación; la calidad real de tus sugerencias y refactorizaciones depende del modelo que pongas detrás y de cómo gestiones su contexto. Si ya elegiste tu cliente favorito de esta tabla, el siguiente paso lógico es decidir qué modelo conectar revisando [qué modelos de IA gratuitos para programar merece la pena utilizar](/posts/modelos-ia-gratuitos-para-programar/), o bien montar tu propio entorno privado siguiendo la guía para [ejecutar inteligencia artificial localmente con Ollama y LM Studio](/posts/ejecutar-ia-local-ollama-lm-studio-windows/).
