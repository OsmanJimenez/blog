Si una herramienta MCP anuncia un `outputSchema`, no basta con devolver JSON dentro de un bloque de texto. Un cliente que quiera usar el resultado como datos debe recibir el valor en `structuredContent`. Puedes incluir los mismos datos serializados en `content` como respaldo para consumidores de texto, pero no son dos contratos independientes. Si devuelves una cadena donde prometiste un número, el texto legible no convierte esa respuesta en un éxito válido.

La distinción se probó con un cliente y un servidor reales del SDK de TypeScript, conectados en memoria y sin modelo ni llamadas de red. Con Node 24.24.0, `@modelcontextprotocol/sdk` 1.32.3 y Zod 4.6.7, la respuesta correcta conservó el número en ambas representaciones. Un fallo de negocio volvió como `isError: true`. También fueron resultados de error el número escrito como cadena y el JSON enviado únicamente como texto. Se describe el comportamiento de ese SDK en la revisión 2025-11-25, no el de todos los clientes ni el de un servidor desplegado.

## Qué se anuncia y qué se entrega

El esquema de entrada describe los argumentos de la llamada. El de salida describe el dato de éxito. Los dos se pueden inspeccionar al listar herramientas, antes de hacer la primera llamada. El objeto de resultado, en cambio, llega después de ejecutar la herramienta. Allí, `structuredContent` lleva el dato estructurado y `content` contiene bloques de contenido que pueden incluir texto. Declarar un esquema no transforma automáticamente una cadena arbitraria en el objeto que esperas consumir.

Imagina un inventario de prueba: cuando la consulta funciona, la herramienta devuelve el número de unidades. Con el contrato `{ unidades: entero no negativo }`, cuatro cosas distintas pueden ocurrir. Un valor cero representa una consulta válida que encontró cero unidades. Un valor omitido no respeta el contrato de éxito. Un valor de texto como `"0"` es otro tipo de dato, aunque una interfaz lo dibuje igual. Un fallo que impide consultar el inventario no es un cero. Si confundes esos estados, un consumidor puede tomar una decisión de negocio partiendo de una observación que nunca existió.

No uses un texto visible para decidir si el dato está presente. Un campo estructurado puede ser válido incluso cuando el texto es breve; a la inversa, una descripción detallada puede acompañar un error. Distingue primero el resultado MCP de un problema del transporte o de una respuesta de error del protocolo. Si recibiste un resultado, examina `isError` antes de procesar el dato exitoso y conserva las trazas de esa clasificación para poder diagnosticar cada capa.

La [especificación 2025-11-25 de herramientas](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) describe el contrato del dato estructurado y recomienda incluir además una versión JSON serializada en un bloque de texto por compatibilidad. Genera ambos desde una sola variable en lugar de armar una explicación que repita cifras manualmente. No añadas datos sensibles al respaldo por considerarlo «solo texto»: ambos campos pueden acabar en el consumidor, en observabilidad o en otra presentación de la misma llamada. El formato no es un límite de acceso.

## Laboratorio: cuatro llamadas, un único contrato

El ejemplo usa el transporte en memoria del SDK. No abre puertos, no llama a un agente y no necesita una cuenta. Crea una carpeta vacía, guarda el código en `demo.mjs` y ejecuta estas instrucciones. Si incorporas el ejercicio al repositorio de un equipo, guarda también el archivo de bloqueo para que cada ejecución use las mismas dependencias transitivas.

~~~bash
npm init -y
npm install --save-exact @modelcontextprotocol/sdk@1.32.3 zod@4.6.7
node demo.mjs
~~~

Los casos incorrectos se incluyen a propósito para probar el contrato; no son ramas que debas copiar a una herramienta real.

~~~js title="demo.mjs"
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';

const server = new McpServer({ name: 'inventario-demo', version: '1.0.0' });
const output = { unidades: z.number().int().nonnegative() };

server.registerTool('existencias', {
  inputSchema: { clave: z.string() },
  outputSchema: output,
}, async ({ clave }) => {
  if (clave === 'sin-servicio') {
    return { isError: true, content: [{ type: 'text', text: 'Inventario no disponible' }] };
  }
  if (clave === 'dato-roto') {
    return { structuredContent: { unidades: '4' }, content: [] };
  }
  if (clave === 'solo-texto') {
    return { content: [{ type: 'text', text: '{"unidades":4}' }] };
  }
  const dato = { unidades: 4 };
  return {
    structuredContent: dato,
    content: [{ type: 'text', text: JSON.stringify(dato) }],
  };
});

const [transporteCliente, transporteServidor] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'prueba', version: '1.0.0' });
await server.connect(transporteServidor);
await client.connect(transporteCliente);
try {
  const { tools } = await client.listTools();
  assert.equal(tools[0].outputSchema.properties.unidades.type, 'integer');
  const call = clave => client.callTool({ name: 'existencias', arguments: { clave } });
  const ok = await call('normal');
  assert.deepEqual(ok.structuredContent, { unidades: 4 });
  assert.deepEqual(JSON.parse(ok.content[0].text), ok.structuredContent);
  for (const clave of ['sin-servicio', 'dato-roto', 'solo-texto']) {
    const resultado = await call(clave);
    assert.equal(resultado.isError, true);
    console.log(clave, resultado.content[0].text);
  }
  console.log('OK: esquema anunciado y resultado coherente');
} finally {
  await client.close();
  await server.close();
}
~~~

Primero se inspecciona el esquema anunciado en `tools/list`: la propiedad es de tipo entero. Después se compara el objeto de éxito con lo que se obtiene al leer el bloque de texto. El resultado no depende de que un modelo adivine qué hacer con una frase: son dos valores JSON sometidos a una comparación estructural. Si en el futuro alguien renombra un campo solo en el respaldo, la prueba fallará aunque cada representación siga pareciendo razonable por separado.

Luego se disparan deliberadamente tres fallos. El inventario no disponible devolvió el mensaje que creó la herramienta. La cadena `"4"` fue rechazada por la validación de salida; el JSON textual sin `structuredContent` también fue rechazado. En este laboratorio los tres fueron resultados con `isError: true`. Las dos respuestas de validación incluían un mensaje que mencionaba `-32602`, pero llegaron como resultados, no como excepciones rechazadas por la promesa del cliente. No es seguro clasificar la capa de fallo buscando un número incrustado en texto. Comprueba si la llamada devolvió un resultado, rechazó la promesa o nunca completó el intercambio.

La prueba no acredita que una interfaz de IA muestre el texto, haga un reintento o use el dato correctamente. Tampoco prueba que todos los SDK validen en el mismo sitio o traduzcan errores igual. Comprueba el par real de implementaciones que vaya a usar tu aplicación, con sus versiones registradas y un caso inválido que deba rechazarse. La interoperabilidad no se demuestra solo porque el servidor pueda crear un objeto que le guste a su propio código.

## Distingue ausencia, indisponibilidad y error de integración

Si la ausencia de existencias es una respuesta válida, inclúyela en el modelo de éxito; el cero es útil precisamente porque no significa error. Si el documento consultado puede no existir, decide si esa ausencia es un estado esperado que el consumidor necesita representar. Un objeto con una marca explícita de disponibilidad y campos coherentes suele ser más claro que elegir un número o una cadena especial que solo comprende el servidor. Si lo que falló fue la operación de consulta, informa un error de la herramienta y no hagas que un valor de éxito pase el validador únicamente para facilitar el cliente.

Un error de integración es distinto. Por ejemplo, si el proveedor empieza a devolver cifras como cadenas, podrías convertirlas al formato público del resultado, pero primero define con qué reglas. Una cadena vacía no es una observación de cero; una cifra fuera del rango seguro ni siquiera conserva su identidad si se transforma sin cuidado. Haz esta validación antes de montar ambos bloques. Si el proveedor incumple su contrato y no puedes producir un dato seguro, registra el problema como fallo y devuelve un mensaje apropiado para el consumidor, sin enviarle la respuesta interna completa.

Para los errores esperables, el mensaje debe decir qué no se pudo hacer y, si se conoce, qué puede corregir el consumidor. Evita recomendar que cambie argumentos cuando el problema está en el servidor. Una nueva llamada con la misma entrada tampoco arregla una discrepancia de tipos. Separa los reintentos propios de una indisponibilidad temporal de los fallos deterministas de formato, y no dejes que un mecanismo genérico de reintentos multiplique peticiones por un defecto que precisa corregir código. En una prueba de cliente, verifica tanto que se detecte el error como que no se invoque la lógica que usa la cantidad.

El tutorial devuelve los errores de negocio como texto. Eso evita presentar al consumidor un objeto de error con campos distintos bajo el mismo esquema de éxito. Si necesitas errores legibles por máquina, define qué garantiza tu combinación de protocolo, SDK y cliente antes de diseñar ese formato: algunos consumidores pueden validar cualquier campo estructurado presente. No metas sin más un objeto con la propiedad `error` en una herramienta que solo anunció `unidades`. Y no conviertas todos los fallos en un aparente resultado de éxito con `ok: false` si necesitas que el cliente distinga la operación fallida de un estado de negocio perfectamente válido.

## Publica el cambio sin romper a quienes ya lo usan

Si todavía tienes consumidores de texto, conserva ese respaldo durante la transición y prueba que representa exactamente el mismo dato. Eso no requiere que todo anfitrión sea un analizador universal de JSON textual: si controlas un cliente antiguo que necesita leerlo, limita el respaldo al caso documentado, verifica su estructura tras la lectura y no extraigas arbitrariamente JSON de cualquier párrafo. Un bloque pensado para lectura humana puede incluir palabras, saltos, varios objetos o un error; tratarlo como una fuente siempre fiable oculta los defectos de integración.

Agregar un campo obligatorio, cambiar el tipo de una propiedad o reducir el conjunto de valores aceptables puede romper clientes. Antes de cambiar el esquema, lista los consumidores que esperan el resultado, conserva un ejemplo realista de cada estado y ejecuta sus verificaciones con la salida nueva. Si varios no se pueden actualizar juntos, una versión coexistente de la herramienta puede ser más clara que reinterpretar silenciosamente la misma propiedad. Añadir un campo opcional también merece una prueba: algunos lectores tratan como error un campo desconocido, aunque para otros resulte compatible.

El artículo fija la revisión 2025-11-25. Esa revisión define un objeto en la salida estructurada; por eso el ejemplo usa `{ unidades: 4 }`, no un escalar suelto. El [anuncio oficial de la revisión candidata 2026-07-28](https://blog.modelcontextprotocol.io/posts/2026-07-28-release-candidate/) explica el cambio propuesto hacia esquemas de salida más amplios y otros tipos JSON. No extrapoles ese anuncio a una sesión que haya negociado otra versión. Si tu producto quiere intercambiar listas o escalares, revisa la revisión negociada y verifica sus reglas concretas con ambos extremos antes de adoptar ese cambio. Un objeto con un campo para la lista puede seguir siendo una forma sencilla de introducir metadatos, conservar compatibilidad y evolucionar el resultado.

Si los datos nunca se usan como campos y la herramienta solo produce una breve explicación, puede no hacer falta un esquema de salida. El costo de mantenerlo se justifica cuando el consumidor necesita validar, filtrar, presentar o encadenar valores concretos. Si ya decides prometer un contrato, comprueba en una misma prueba que el esquema se anuncia, el resultado bueno lo cumple y un fallo no entra por el camino de éxito. La pregunta final no es si los dos bloques se ven bien, sino qué puede afirmar el consumidor cuando lee cada uno.

Si ya tienes una herramienta que consulta un índice de documentos, como en la [guía de MCP de solo lectura](/posts/mcp-local-solo-lectura-buscar-notas/), aplica este control antes de extenderla con otra capacidad. Por ejemplo, distingue una lista vacía de resultados válidos de un índice no disponible. No borres la causa cuando serialices el texto de compatibilidad: conserva una categoría de error que permita decidir si conviene reintentar, informar o pedir otra consulta. No expongas rutas locales ni fragmentos confidenciales para explicar un fallo. El contrato puede transportar el resultado de la operación sin convertir sus detalles internos en parte de la interfaz pública.

## Fuentes

- [Model Context Protocol: herramientas, revisión 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [Model Context Protocol: anuncio de la revisión candidata 2026-07-28](https://blog.modelcontextprotocol.io/posts/2026-07-28-release-candidate/)
