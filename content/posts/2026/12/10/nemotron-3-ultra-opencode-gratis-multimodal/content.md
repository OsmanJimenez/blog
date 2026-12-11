Nemotron 3 Ultra puede responder bien a texto dentro de OpenCode y fallar en cuanto adjuntas una captura. No es una contradicción. OpenCode es el agente que interactúa con el proyecto, Nemotron es el modelo y el proveedor es el servicio al que llegan las solicitudes. Cada capa tiene capacidades y límites distintos.

## Qué significa «gratis» para este flujo

| Ruta                   | Qué necesitas                                     | Qué verificar                                                                             |
| ---------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| NVIDIA Build / NIM     | Clave del acceso de prueba de NVIDIA.             | Cuota disponible y condiciones; una prueba no equivale a un servicio productivo gratuito. |
| OpenRouter con `:free` | Cuenta, clave e identificador con ese sufijo.     | Que la ruta siga disponible y que el agente use el identificador correcto.                |
| Infraestructura propia | Pesos, servidor compatible y hardware suficiente. | Memoria para los pesos, rendimiento y costo de operación.                                 |

La [guía de NVIDIA](https://github.com/NVIDIA-NeMo/Nemotron/blob/main/usage-cookbook/Nemotron-3-Ultra/OpenScaffoldingResources/README.md) documenta el endpoint de NVIDIA y el ID `nvidia/nemotron-3-ultra-550b-a55b`. El prefijo que acepta OpenCode para seleccionar un proveedor no es necesariamente parte del nombre que recibe el servidor.

Para [OpenRouter](https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b%3Afree), en cambio, `:free` sí distingue la variante. No quites el sufijo para arreglar un fallo de autenticación o de entrada: podrías elegir una ruta de pago. En la [documentación de sus modelos gratuitos](https://openrouter.ai/collections/free-models/) consultada el 10 de diciembre de 2026, el límite base sin compra de créditos es de 20 solicitudes por minuto y 50 por día. Una sesión de agente puede gastar varias solicitudes tras un solo mensaje visible. Comprueba los límites vigentes antes de usar el acceso como dependencia diaria.

## Primera prueba con texto en OpenCode

La [documentación de proveedores](https://opencode.ai/docs/providers/) admite conectar OpenRouter y usar `OPENROUTER_API_KEY`. Mantén la clave fuera del repositorio y de las capturas compartidas. Una configuración para usar esa variante como modelo por defecto sería:

```json title="opencode.json"
{
  "$schema": "https://opencode.ai/config.json",
  "model": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
}
```

Si tienes opciones previas, añade la propiedad sin reemplazar el archivo entero. Revisa el identificador con `opencode models` o con `/models`. Una ficha disponible en la web del proveedor no garantiza capacidad libre en el momento de la llamada.

Desde un directorio de prueba sin secretos puedes elegir el modelo para una llamada, sin cambiar el predeterminado:

```bash
opencode run --model 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free' 'Explica en tres líneas la diferencia entre una interfaz y un tipo en TypeScript. No leas ni modifiques archivos.'
```

Luego prueba por separado algo pequeño con herramientas, por ejemplo leer dos archivos de un proyecto de muestra, proponer un cambio y señalar cómo probarlo. El primer comando confirma que el proveedor recibió texto. No acredita que una sesión larga vaya a ser estable ni que todas las herramientas estén disponibles.

## Qué significa que el procesamiento multimodal no esté habilitado

La [ficha de NVIDIA](https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b/modelcard) documenta entrada de texto para este modelo. Si una extensión devuelve una captura, el agente puede enviarla dentro de la petición aunque no la hayas pegado manualmente. Un [reporte en NVIDIA Dynamo](https://github.com/ai-dynamo/dynamo/issues/15307) documenta el mensaje `Received multimodal data but multimodal processing is not enabled` cuando una carga con imagen llega a un despliegue sin ese procesamiento. No demuestra que todos los proveedores usen ese servidor.

1. Abre una sesión sin imágenes en el historial y repite la prueba con texto.
2. Si solo falla al usar una herramienta, revisa si devuelve una captura. Para revisar una interfaz puedes enviar un mensaje de consola, el texto relevante o una descripción, sin secretos.
3. Si necesitas interpretar la imagen, selecciona tanto un modelo como un endpoint que documenten entrada de imágenes. Un flag del servidor no es un ajuste de OpenCode y no añade visión a un modelo de texto.

## Cuándo tiene sentido alojarlo tú mismo

NVIDIA describe Ultra como un modelo de 550 mil millones de parámetros totales, con 55 mil millones activos por token. Los activos no representan la memoria necesaria para cargar todos los pesos. Su [guía de despliegue en DGX Spark](https://github.com/NVIDIA-NeMo/Nemotron/blob/main/usage-cookbook/Nemotron-3-Ultra/SparkDeploymentGuide/README.md) ilustra una arquitectura de cuatro equipos; no es un requisito universal ni una receta para un portátil de uso general.

Para explorar un agente con código de muestra, empezaría por el endpoint alojado que ya tengas disponible. Para trabajar sin conexión o con código que no puede salir del equipo, escogería un modelo más pequeño que puedas ejecutar y medir en tu hardware. Antes de mandar un repo privado a cualquier proveedor, verifica su política y las reglas del proyecto. «Gratis» describe el precio de una ruta, no qué puede procesar ni qué hace con los datos.
