**OpenCode** es un agente de programación open source (licencia MIT) desarrollado por Anomaly (`anomalyco/opencode`) que corre directamente en tu terminal —y también dispone de aplicación de escritorio— sin atarte a un proveedor de inteligencia artificial ni a un editor específico. Para instalarlo y empezar a programar en pocos minutos basta con ejecutar su instalador oficial o `npm i -g @opencode/cli@latest`, lanzar `opencode` dentro de tu repositorio, conectar un proveedor con `/connect` y definir reglas del proyecto en `opencode.json` y `AGENTS.md`.

A diferencia de agentes propietarios acoplados a una sola plataforma, OpenCode trata a los modelos como configuración intercambiable: puedes alternar en segundos entre modelos gratuitos integrados, APIs compatibles con OpenAI (Google AI Studio, OpenRouter, Groq) o modelos ejecutados localmente en tu equipo con Ollama o LM Studio.

En este tutorial verás cómo instalarlo correctamente en macOS, Linux y Windows, cómo estructurar `opencode.json` para controlar costes y seguridad, cómo escribir un `AGENTS.md` que realmente mejore las respuestas del agente y cómo resolver los fallos más habituales al ponerlo en marcha.

## Requisitos previos antes de empezar

Antes de instalar OpenCode, conviene verificar tres elementos básicos en tu entorno:

- **Terminal moderna con soporte Unicode y colores de 24 bits** (Windows Terminal, WezTerm, Ghostty, Kitty o iTerm2). La interfaz TUI de OpenCode aprovecha paneles y resaltado de *diffs* que se degradan en terminales antiguas como `cmd.exe` clásico.
- **Git inicializado en tu proyecto.** Trabajar con un agente que edita archivos sin control de versiones limpio dificulta revisar cambios y deshacer errores.
- **Al menos un proveedor de modelos disponible:** puede ser un modelo gratuito ofrecido desde OpenCode, una clave de API gratuita sin tarjeta de crédito o una instancia local de Ollama.

## Paso 1: instalar OpenCode según tu sistema operativo

OpenCode ofrece distintos métodos de instalación según tu plataforma. Elige el que mejor encaje con tu flujo habitual.

### macOS y Linux

El instalador oficial descarga el binario directamente y lo añade a tu `PATH`:

```bash title="Instalación oficial en macOS y Linux"
curl -fsSL https://opencode.ai/v2/install | bash
```

Si prefieres gestionar herramientas de terminal con Homebrew:

```bash title="Instalación con Homebrew"
brew install anomalyco/tap/opencode-v2
```

En Arch Linux también existe paquete comunitario en AUR (`paru -S opencode-beta`).

### Instalación multiplataforma con Node.js (npm / pnpm / bun)

Si ya trabajas con Node.js y prefieres mantener la herramienta bajo tu gestor de paquetes:

```bash title="Instalación global vía npm"
npm install -g @opencode/cli@latest
```

### Windows: WSL frente a instalación nativa

En Windows, la experiencia más estable para cualquier agente de terminal sigue siendo **WSL (Windows Subsystem for Linux)**, porque evita discrepancias en rutas, permisos de ejecución de scripts y comandos POSIX que muchos modelos asumen al invocar herramientas de shell.

```powershell title="Opción recomendada en Windows (PowerShell como Administrador)"
wsl --install
```

Una vez dentro de tu distribución Ubuntu en WSL, instala OpenCode con el script de Linux (`curl -fsSL https://opencode.ai/v2/install | bash`) y abre tu repositorio preferiblemente dentro del sistema de archivos Linux (`~/projects/...`) para evitar la latencia de I/O sobre `/mnt/c/`.

Si necesitas trabajar de forma nativa en Windows sin WSL, tienes dos rutas:

1. Instalar el CLI globalmente con `npm install -g @opencode/cli@latest` desde PowerShell (asegurándote de que la carpeta global de npm esté en tu `PATH`).
2. Descargar el instalador de escritorio nativo (`opencode-desktop-win-x64.exe`) desde la página oficial de descargas de OpenCode.

:::tip
Tras la instalación, abre una nueva pestaña de terminal y verifica que el binario responde con `opencode --version`. Si aparece "command not found", recarga el perfil de tu shell (`source ~/.bashrc` o `source ~/.zshrc`) o reinicia Windows Terminal.
:::

## Paso 2: primer arranque y conexión de proveedores (`/connect`)

Sitúate en la raíz de un proyecto con Git y lanza la interfaz interactiva:

```bash title="Iniciar OpenCode en un repositorio"
cd mi-proyecto
opencode
```

Una vez dentro de la TUI, ejecuta el comando de conexión:

```text
/connect
```

El asistente interactivo te permitirá seleccionar el proveedor deseado:

- **Modelos gratuitos disponibles en el catálogo integrado:** útiles para validar el flujo de trabajo de inmediato sin crear claves externas.
- **Proveedores con clave API (Anthropic, OpenAI, Google Gemini, OpenRouter, Groq, DeepSeek):** OpenCode guarda las credenciales de forma segura fuera del repositorio para que no las subas por accidente a Git.
- **Modelos locales (Ollama, LM Studio, vLLM):** ideales si buscas privacidad total y cero límites de cuota.

Una vez conectado al menos un proveedor, puedes cambiar el modelo activo en cualquier momento sin cerrar la sesión:

```text
/models
```

## Paso 3: configurar `opencode.json` con criterio

OpenCode busca configuración en dos niveles, aplicando precedencia de lo general a lo específico:

1. **Configuración global del usuario:**
   - Linux / macOS: `~/.config/opencode/opencode.json`
   - Windows: `%USERPROFILE%\.config\opencode\opencode.json`
2. **Configuración del proyecto:** `opencode.json` (o `opencode.jsonc` si prefieres comentarios) en la raíz del repositorio.

Esta separación es clave en equipos: en tu archivo global defines tus proveedores y preferencias personales, mientras que en el `opencode.json` del repositorio versionas los permisos de seguridad y el comportamiento esperado para todos los colaboradores.

Aquí tienes una configuración equilibrada de ejemplo usando formato JSONC:

```json title="opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "model": "google/gemini-2.5-flash",
  "small_model": "groq/llama-3.3-70b-versatile",
  "permission": {
    "edit": "ask",
    "bash": "ask"
  },
  "providers": {
    "ollama": {
      "api_base_url": "http://127.0.0.1:11434/v1",
      "api_key": "ollama"
    }
  }
}
```

### Qué hace cada bloque importante

- **`$schema`:** habilita autocompletado y validación en tiempo real si editas el archivo desde VS Code o Zed.
- **`model`:** define el modelo principal que razona sobre tu código, planifica cambios y genera ediciones.
- **`small_model`:** asigna un modelo más rápido y ligero para tareas auxiliares internas (resúmenes de sesión, generación de títulos o pasos breves). Configurar un `small_model` distinto ahorra cuota diaria en APIs gratuitas.
- **`providers`:** permite declarar *endpoints* compatibles con el formato OpenAI, incluyendo servidores locales como Ollama (`http://127.0.0.1:11434/v1`) o LM Studio (`http://127.0.0.1:1234/v1`).

:::warning
Nunca escribas claves reales de API dentro del `opencode.json` que subes a Git. Guarda las claves en tu configuración global, en el gestor de credenciales de `/connect` o mediante variables de entorno del sistema.
:::

## Paso 4: configurar permisos de seguridad sin frenar el flujo

Un agente de programación potente puede ejecutar comandos de terminal y modificar múltiples archivos en segundos. Dejar todos los permisos en aprobación automática (`allow`) es peligroso, pero aprobar cada lectura inocua destruye la productividad.

En OpenCode puedes trabajar con tres efectos claros: `allow` (ejecuta sin preguntar), `ask` (muestra confirmación previa) y `deny` (bloquea siempre). En las versiones actuales (v2), las reglas granulares permiten aplicar patrones sobre acciones y recursos:

```json title="Reglas granulares de permisos en opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "permissions": [
    {
      "action": "bash",
      "resource": "rm -rf *",
      "effect": "deny"
    },
    {
      "action": "bash",
      "resource": "git push*",
      "effect": "deny"
    },
    {
      "action": "bash",
      "resource": "pnpm test*",
      "effect": "allow"
    },
    {
      "action": "bash",
      "resource": "pnpm run check*",
      "effect": "allow"
    },
    {
      "action": "file:write",
      "resource": "src/**",
      "effect": "ask"
    }
  ]
}
```

Este patrón ofrece un equilibrio muy práctico: el agente puede lanzar pruebas y verificación de tipos de forma autónoma para autocorregirse, tiene terminantemente prohibido borrar directorios de forma destructiva o hacer `git push`, y siempre solicita confirmación antes de sobrescribir código fuente.

## Paso 5: conectar modelos gratuitos y locales

Si no quieres pagar una suscripción mensual, OpenCode se integra de forma natural con dos estrategias complementarias:

1. **APIs gratuitas sin tarjeta:** puedes conectar OpenRouter (seleccionando modelos con sufijo `:free`), Google AI Studio o Groq. Es la opción más ágil si trabajas en un portátil sin GPU dedicada. Revisa las cuotas y *endpoints* actualizados en [cómo utilizar modelos de IA gratuitos mediante API sin pagar una suscripción](/posts/modelos-ia-gratuitos-mediante-api-sin-suscripcion/).
2. **Inferencia local con Ollama:** si dispones de una GPU con al menos 8 a 16 GB de VRAM y trabajas con código confidencial, puedes levantar un modelo local de programación (`ollama pull qwen2.5-coder:14b`) y apuntar OpenCode al *endpoint* local `http://127.0.0.1:11434/v1`. Tienes la puesta a punto completa en [cómo ejecutar inteligencia artificial localmente con Ollama y LM Studio](/posts/ejecutar-ia-local-ollama-lm-studio-windows/).

:::note
Si utilizas un modelo local en Ollama con OpenCode, asegúrate de aumentar la ventana de contexto (`num_ctx` a 16384 o 32768 si tu VRAM lo permite). El valor por defecto de 4096 tokens en Ollama suele quedarse corto para agentes que leen varios archivos y esquemas de herramientas.
:::

## Paso 6: crear un `AGENTS.md` útil con `/init`

Instalar el agente es solo el comienzo. Sin contexto explícito sobre cómo está diseñado tu repositorio, cualquier LLM tiende a inventar convenciones, instalar dependencias redundantes o mezclar responsabilidades entre capas.

OpenCode lee automáticamente el archivo **`AGENTS.md`** en la raíz de tu proyecto al iniciar una sesión. Para generar un borrador inicial basado en la estructura real de tu código, ejecuta dentro de la TUI:

```text
/init
```

Después, refina el archivo manualmente. Un buen `AGENTS.md` debe ser breve, verificable y orientado a restricciones concretas, no un ensayo genérico. Por ejemplo:

```markdown title="AGENTS.md"
## Reglas del repositorio para agentes

### Stack y estructura
- TypeScript estricto, Astro estático, Tailwind CSS y Vitest.
- `src/domain/`: lógica pura sin importar UI, Node.js ni red.
- `src/infrastructure/`: adaptadores, validación Zod y acceso a archivos.
- `src/presentation/`: componentes visuales que solo consumen datos tipados.

### Comandos de verificación obligatorios
- Validación de tipos: `pnpm run check`
- Linter: `pnpm run lint`
- Pruebas unitarias: `pnpm run test`

### Restricciones
- No añadir nuevas dependencias en `package.json` sin confirmación previa.
- No usar `any` ni desactivar reglas de ESLint con comentarios inline.
- Ejecutar `pnpm run check` y `pnpm run test` antes de dar una tarea por terminada.
```

Esta práctica alinea el trabajo del agente con criterios de diseño claros, como los explicados en [arquitectura hexagonal en frontend sin sobreingeniería](/posts/arquitectura-hexagonal-frontend-sin-sobreingenieria/).

## Flujo de trabajo diario recomendado en OpenCode

Para sacar partido real a OpenCode sin malgastar contexto ni romper el repositorio:

1. **Empieza siempre en una rama limpia** (`git status` sin cambios pendientes) para aislar cada tarea del agente.
2. **Pide primero un plan antes de editar.** Cuando la tarea toque más de dos archivos, solicita que analice los módulos afectados y proponga el cambio antes de escribir código.
3. **Trabaja en tareas atómicas.** En lugar de pedir "refactoriza toda la autenticación", divide el encargo en pasos verificables (tipos de dominio, adaptador HTTP, pruebas unitarias).
4. **Cierra cada ciclo con verificación automatizada.** Permite que el agente ejecute el compilador y los tests, y revisa el `git diff` completo antes de hacer *commit*.

## Errores frecuentes al instalar o usar OpenCode y cómo resolverlos

| Síntoma | Causa más habitual | Solución práctica |
|---|---|---|
| `opencode` falla en PowerShell tras `npm install -g` | Política de ejecución de scripts `.ps1` o *shim* incompatible en Windows | Ejecuta desde WSL (recomendado) o revisa `Get-ExecutionPolicy` y el `PATH` global de npm |
| Error `401 Unauthorized` al enviar el primer *prompt* | Clave de API mal copiada, caducada o proveedor equivocado | Vuelve a ejecutar `/connect`, verifica la variable de entorno y comprueba que el nombre del modelo coincide con el proveedor |
| Error `429 Too Many Requests` en mitad de una tarea | Límite de peticiones o tokens por minuto (RPM/TPM) en capa gratuita | Cambia a otro proveedor con `/models`, configura un `small_model` ligero y reduce el número de archivos en la sesión |
| El modelo local en Ollama responde de forma incoherente o corta código | Ventana de contexto por defecto demasiado baja (4096 tokens) | Incrementa `num_ctx` en Ollama (mínimo 16384 para flujos agentivos) o usa un modelo con mejor soporte de *tool calling* |
| El agente ignora convenciones del proyecto | Falta `AGENTS.md` o contiene instrucciones vagas | Ejecuta `/init` y define explícitamente rutas, comandos de verificación y prohibiciones concretas |

Con OpenCode instalado, `opencode.json` protegido mediante permisos y un `AGENTS.md` preciso, dispones de un flujo de programación asistida por IA completamente abierto, portable entre editores y libre de suscripciones obligatorias. Si todavía estás evaluando qué herramienta encaja mejor frente a extensiones de IDE, puedes contrastarlo en [las mejores alternativas gratuitas a Cursor y GitHub Copilot](/posts/mejores-alternativas-gratuitas-cursor-github-copilot/).
