Hoy es posible integrar modelos de inteligencia artificial en scripts, herramientas de desarrollo y prototipos mediante API **sin pagar suscripciones mensuales ni introducir una tarjeta de crédito**. Proveedores como **Google AI Studio (Gemini API), Groq, Cerebras, OpenRouter (`:free`), GitHub Models y Mistral (La Plateforme)** ofrecen capas gratuitas reales con *endpoints* compatibles con el SDK estándar de OpenAI, lo que te permite escribir tu integración una sola vez en TypeScript y cambiar de proveedor modificando únicamente dos variables: `baseURL` y `apiKey`.

El verdadero reto de usar APIs gratuitas no es conseguir la primera clave, sino **diseñar tu cliente para convivir con sus límites reales**: topes por minuto (RPM), cuotas de tokens por minuto (TPM), límites diarios (RPD), disponibilidad cambiante de modelos y cláusulas de privacidad donde el nivel gratuito permite reutilizar *prompts* para mejorar los modelos.

Este directorio comparativo reúne las opciones más sólidas sin tarjeta de crédito, sus *endpoints* verificables, sus condiciones reales y un patrón en TypeScript con *fallback* automático para evitar que un error `429 Too Many Requests` bloquee tu flujo de trabajo.

## Directorio comparativo de APIs gratuitas de IA sin suscripción

Todos los proveedores de la tabla permiten empezar sin tarjeta de crédito y exponen una interfaz compatible con el esquema `chat.completions` del SDK oficial de OpenAI.

| Proveedor | Tarjeta de crédito | `baseURL` compatible con OpenAI | Modelos destacados en capa gratuita | Cuotas orientativas vigentes | Matiz clave / Privacidad |
|---|---|---|---|---|---|
| **Google AI Studio (Gemini API)** | No (cuenta Google) | `https://generativelanguage.googleapis.com/v1beta/openai/` | Gemini Flash / Flash-Lite, Gemma | ~1.500 RPD en Flash (varía según modelo y panel) | En capa gratuita los datos pueden revisarse y usarse para entrenar modelos |
| **Groq (GroqCloud)** | No | `https://api.groq.com/openai/v1` | Llama 3.3 70B, Qwen, modelos abiertos rápidos | ~30 RPM, ~1.000 RPD y límites estrictos de TPM (8K–12K según modelo) | Inferencia ultrarrápida (LPU); fácil disparar `429` con *prompts* largos |
| **Cerebras Inference** | No | `https://api.cerebras.ai/v1` | Familia Llama y modelos abiertos de alta velocidad | Cuotas generosas de evaluación (hasta ~1M tokens/día según modelo) | Orientado a prototipado; capacidad sujeta a carga global del clúster |
| **OpenRouter (`:free`)** | No | `https://openrouter.ai/api/v1` | Catálogo rotativo de modelos etiquetados `:free` (DeepSeek, Qwen, Llama, etc.) | ~20 RPM y 50 RPD sin saldo (sube a 1.000 RPD si añades saldo único) | Los modelos `:free` pueden rotar o saturarse sin previo aviso |
| **GitHub Models** | No (cuenta GitHub + PAT `models:read`) | `https://models.github.ai/inference` | Variantes de GPT, Llama, Mistral y Phi | Límites por minuto y día para prototipado | Restringido estrictamente a pruebas, prototipos y uso personal; no producción comercial |
| **Mistral AI (La Plateforme)** | No (exige verificación telefónica) | `https://api.mistral.ai/v1` | Modelos abiertos e intermedios de Mistral (plan *Experiment*) | Límites dinámicos visibles en la consola del plan *Experiment* | El plan *Experiment* permite uso de datos para mejorar modelos |

:::warning
Las cuotas exactas (RPM, TPM y RPD) cambian con frecuencia sin previo aviso porque los proveedores ajustan la capacidad gratuita según la demanda. Toma las cifras de esta tabla como referencia operativa y verifica siempre el panel de límites de tu cuenta antes de desplegar una automatización.
:::

## Análisis práctico de cada proveedor

### 1. Google AI Studio (Gemini API): el rey del contexto largo y la multimodalidad

Si necesitas enviar archivos grandes, especificaciones completas, registros de error o combinar texto con imágenes sin pagar nada, Google AI Studio es la opción gratuita con mayor margen técnico. Solo necesitas iniciar sesión con una cuenta de Google y generar una clave API.

Su compatibilidad directa con el SDK de OpenAI (`https://generativelanguage.googleapis.com/v1beta/openai/`) elimina la necesidad de acoplar tu código al SDK propietario de Google si solo utilizas completados de chat estándar. Eso sí, **nunca envíes código propietario confidencial ni datos personales de usuarios** por la capa gratuita: los términos de servicio de Google establecen que el tráfico gratuito puede ser revisado y utilizado para mejorar sus productos.

### 2. Groq y Cerebras: latencia mínima para herramientas interactivas

Tanto **Groq** como **Cerebras** compiten por el mismo espacio: hardware especializado (LPU en Groq, Wafer-Scale Engine en Cerebras) capaz de servir modelos abiertos como Llama a cientos de tokens por segundo.

Son ideales para scripts de terminal, clasificación rápida, generación de *commits*, formateo estructurado o como modelo auxiliar (`small_model`) en agentes como [OpenCode](/posts/instalar-configurar-opencode-programar-ia/). Su principal restricción no es el límite diario de peticiones, sino el **techo de tokens por minuto (TPM)** en Groq: si envías un contexto de 15.000 tokens en una sola llamada, recibirás un rechazo inmediato aunque no hayas hecho más peticiones en toda la hora.

### 3. OpenRouter (`:free`): un único *endpoint* para probar decenas de modelos

OpenRouter actúa como enrutador unificado hacia múltiples proveedores. Cualquier modelo cuyo identificador termine en `:free` puede invocarse sin coste y sin tarjeta de crédito.

Su mayor valor es la experimentación: con una sola clave y una sola integración puedes probar modelos de programación como Qwen o DeepSeek sin abrir cuentas separadas en cada laboratorio. Sin embargo, el techo de **50 peticiones diarias** sin saldo y la rotación ocasional de modelos gratuitos obligan a tratarlo como una pieza dentro de una estrategia con respaldo, nunca como único punto de fallo.

### 4. GitHub Models: prototipado directo con tu identidad de GitHub

Si ya trabajas en GitHub, **GitHub Models** te permite consumir un catálogo amplio (incluyendo familias GPT, Llama, Mistral y Phi) usando un *Personal Access Token* con permiso `models:read` apuntando a `https://models.github.ai/inference`.

Es una excelente puerta de entrada para pruebas de concepto, *workshops* y evaluaciones comparativas entre familias de modelos. Ten presente su licencia de uso: está diseñado para prototipado y experimentación, no para servir tráfico comercial en producción.

### 5. Mistral AI (La Plateforme — plan *Experiment*)

Mistral ofrece su plan gratuito *Experiment* a través de `https://api.mistral.ai/v1`. A diferencia de los anteriores, exige verificar un número de teléfono al crear la cuenta y acepta que los datos enviados en este nivel se utilicen para mejorar sus modelos. Es especialmente interesante cuando quieres evaluar modelos especializados del ecosistema Mistral (como Codestral o variantes pequeñas de Devstral) directamente desde su API nativa.

## Integración unificada en TypeScript con el SDK estándar de OpenAI

La gran ventaja arquitectónica de que los seis proveedores soporten el contrato de OpenAI es que puedes **evitar el acoplamiento a un único proveedor** desde la primera línea de código. Basta con instalar el paquete oficial:

```bash title="Instalar el SDK de OpenAI en un proyecto TypeScript"
pnpm add openai
```

### Cliente mínimo configurable por proveedor

```typescript title="src/llm/client.ts"
import OpenAI from "openai";

export interface ProviderConfig {
  name: string;
  baseURL: string;
  apiKey: string;
  model: string;
}

export function createLlmClient(config: ProviderConfig): OpenAI {
  return new OpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    timeout: 30_000,
    maxRetries: 1,
  });
}
```

### Patrón de *fallback* automático ante errores `429` y cuotas agotadas

En capas gratuitas, el fallo por límite de tasa (`HTTP 429`) o indisponibilidad temporal (`HTTP 503`) no es una anomalía: es parte del funcionamiento normal. Un cliente bien diseñado encapsula la rotación entre proveedores gratuitos detrás de un puerto limpio, siguiendo el mismo principio de desacoplamiento explicado en [arquitectura hexagonal en frontend sin sobreingeniería](/posts/arquitectura-hexagonal-frontend-sin-sobreingenieria/).

```typescript title="src/llm/resilient-chat.ts"
import OpenAI from "openai";
import { createLlmClient, type ProviderConfig } from "./client";

const FREE_PROVIDERS: ProviderConfig[] = [
  {
    name: "google-ai-studio",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    apiKey: process.env.GEMINI_API_KEY ?? "",
    model: "gemini-2.5-flash",
  },
  {
    name: "groq",
    baseURL: "https://api.groq.com/openai/v1",
    apiKey: process.env.GROQ_API_KEY ?? "",
    model: "llama-3.3-70b-versatile",
  },
  {
    name: "cerebras",
    baseURL: "https://api.cerebras.ai/v1",
    apiKey: process.env.CEREBRAS_API_KEY ?? "",
    model: "llama-3.3-70b",
  },
  {
    name: "openrouter-free",
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY ?? "",
    model: "qwen/qwen3-coder:free",
  },
];

function isRetryableStatus(error: unknown): boolean {
  if (error instanceof OpenAI.APIError) {
    return error.status === 429 || (error.status !== undefined && error.status >= 500);
  }
  return false;
}

export async function completeWithFallback(prompt: string): Promise<{
  provider: string;
  content: string;
}> {
  const configured = FREE_PROVIDERS.filter((p) => p.apiKey.length > 0);
  if (configured.length === 0) {
    throw new Error("Configura al menos una clave API en las variables de entorno.");
  }

  let lastError: unknown;

  for (const provider of configured) {
    const client = createLlmClient(provider);
    try {
      const response = await client.chat.completions.create({
        model: provider.model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content: "Responde de forma técnica, concisa y verificable.",
          },
          { role: "user", content: prompt },
        ],
      });

      const content = response.choices[0]?.message?.content?.trim();
      if (!content) {
        throw new Error(`Respuesta vacía desde ${provider.name}`);
      }

      return { provider: provider.name, content };
    } catch (error) {
      lastError = error;
      if (!isRetryableStatus(error)) {
        // Errores 400/401/403 suelen indicar clave inválida o modelo inexistente
        console.warn(`[${provider.name}] Error no recuperable, probando siguiente proveedor.`);
      }
    }
  }

  throw new Error(
    `Todos los proveedores gratuitos fallaron. Último error: ${String(lastError)}`
  );
}
```

:::tip
Si tu aplicación ya utiliza Ollama o LM Studio en local, puedes añadir `{ name: "ollama-local", baseURL: "http://127.0.0.1:11434/v1", apiKey: "ollama", model: "qwen2.5-coder:7b" }` al final del array `FREE_PROVIDERS`. Así obtienes un respaldo offline automático cuando todos los límites gratuitos en la nube se agotan.
:::

## Buenas prácticas de seguridad y costes al usar APIs gratuitas

Aunque el saldo sea cero, trabajar con claves API en entornos de desarrollo exige tres reglas innegociables:

1. **Nunca expongas claves API en código cliente del navegador.** Si construyes una web estática, una clave incrustada en el bundle JavaScript será extraída en minutos y tu cuenta quedará suspendida por abuso. Las llamadas autenticadas deben ejecutarse en un servidor, un *worker* o un script local.
2. **Clasifica los datos antes de elegir proveedor.** Si el texto incluye código propietario bajo NDA, credenciales, contratos o datos personales de clientes, descarta cualquier capa gratuita con política de entrenamiento sobre entradas y mueve esa inferencia a [un entorno local con Ollama o LM Studio](/posts/ejecutar-ia-local-ollama-lm-studio-windows/).
3. **Establece presupuestos de tokens en tus *prompts*.** Recorta *logs* redundantes, limita `max_tokens` cuando solo necesitas una clasificación o JSON breve, y evita reenviar historiales enteros de chat en cada turno. En proveedores como Groq, reducir el tamaño de entrada a la mitad duplica tu capacidad efectiva por minuto.

## Cuándo merece la pena dar el salto de API gratuita a pago por uso

Una suscripción mensual fija (20 USD/mes) solo compensa si consumes volumen constante todos los días dentro de una aplicación propietaria. Para muchos desarrolladores, el paso intermedio más inteligente después de las capas gratuitas **no es una suscripción**, sino el **pago por uso puro (*pay-as-you-go*)** recargando 5 o 10 dólares en un proveedor con modelos eficientes: eliminas los límites estrictos de RPM/RPD, obtienes compromisos de no entrenamiento sobre tus datos y, con un uso moderado en herramientas como Cline, Aider u OpenCode, ese crédito puede durar varios meses.

Si quieres elegir exactamente qué modelos merece la pena configurar en tus variables de entorno antes de lanzar tus primeras pruebas, revisa la comparativa técnica en [modelos de inteligencia artificial gratuitos para programar](/posts/modelos-ia-gratuitos-para-programar/).
