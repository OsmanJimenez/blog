Al abrir dos pestañas de una herramienta web, cambiar una preferencia en la primera y regresar a la segunda, esperaríamos encontrar el mismo estado. Si el cambio permanece solamente en una variable JavaScript, la otra pestaña no se entera. Si únicamente se persiste en una base de datos local, la interfaz que ya estaba abierta tampoco tiene por qué volver a leerla. **BroadcastChannel sirve para avisar de un cambio, no para conservarlo.** La fuente de verdad y el mecanismo de notificación desempeñan papeles distintos.

En este artículo construiremos un ejemplo de sincronización de preferencias y comprobaremos sus límites con dos pestañas abiertas y una tercera que se incorpora cuando el cambio ya ocurrió. El ejemplo permite decidir qué acción realiza inmediatamente el emisor, qué trabajo hace el receptor y cómo se reconstruye la vista al recargar. No depende de un servidor de sincronización, ni presupone comunicación entre dispositivos.

## Un cambio compartido no es un historial compartido

Imagina un editor que guarda el tema visual y unas preferencias de visualización por navegador. En una primera pestaña el usuario activa el modo oscuro; en una segunda está consultando documentos. La decisión podría reflejarse sin necesidad de recargar, aunque el contenido de cada documento siga siendo independiente.

La [especificación HTML](https://html.spec.whatwg.org/multipage/web-messaging.html#broadcasting-to-other-browsing-contexts) define un canal identificado por un nombre. Un objeto `BroadcastChannel` puede enviar un dato a otros objetos elegibles con el mismo nombre. Cada receptor recibe su evento de manera asíncrona. Si el emisor utiliza el único objeto abierto en su propia pestaña, ese mismo objeto no recibe su mensaje; otro objeto del mismo nombre en esa misma pestaña sí puede recibirlo.

Hay una diferencia importante entre la entrega a los participantes actuales y una suscripción a eventos persistidos: no existe una operación incorporada para pedir todos los mensajes anteriores, ni una confirmación de recepción por cada participante. Abrir un objeto ahora no recupera los mensajes emitidos hace cinco minutos. Si solo se envió el tema oscuro por el canal y se cerró la última pestaña con ese estado en memoria, el siguiente documento no sabe cuál era el tema.

Por eso conviene separar tres responsabilidades:

- **Almacenamiento:** proporciona una instantánea recuperable de la preferencia después de una navegación o una recarga, mientras los datos sigan disponibles.
- **Aviso de invalidación:** comunica que una instantánea leída anteriormente podría haber quedado desactualizada.
- **Vista actual:** refleja en cada pestaña el valor leído o el cambio que esa misma pestaña aceptó.

Un fallo en una de estas capas no debe convertirse silenciosamente en un éxito de todas. Una notificación enviada no confirma que el receptor la haya procesado. Una nueva vista renderizada no confirma que la preferencia se guardara.

## Reproducir las tres situaciones

El laboratorio utiliza un servidor HTTP local que sirve el mismo documento a todas las pestañas. Se emplea localStorage por la sencillez de una preferencia pequeña; para documentos, listas extensas o cambios transaccionales es preferible valorar IndexedDB. La [especificación de Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html) define tanto el almacenamiento como el evento que avisa a otros documentos de sus cambios.

El código de la página de prueba es deliberadamente breve. Guarda un único registro completo y publica un mensaje que indica que cambió, sin transportar el valor de la preferencia.

```js title="Consola del navegador"
  window.messages = [];
  window.bc = new BroadcastChannel("prefs");
  bc.addEventListener("message", e => messages.push(e.data));

  window.read = () =>
    JSON.parse(localStorage.getItem("prefs") || "null");

  window.save = value => {
    localStorage.setItem("prefs", JSON.stringify(value));
    bc.postMessage({ type: "changed" });
  };
```

Para repetir las pruebas manualmente crea un documento index.html con el contenido de una página vacía, por ejemplo la línea `<!doctype html><title>Laboratorio</title>` y sírvelo desde una carpeta que no contenga archivos privados. Con Python instalado, puedes utilizar desde esa carpeta:

```bash
python -m http.server 8765 --bind 127.0.0.1
```

En lugar de abrir el archivo directamente, visita `http://127.0.0.1:8765` en dos pestañas A y B del mismo perfil. Al mantener protocolo, host y puerto constantes, ambas participan en el mismo origen. Abre la consola de cada pestaña y ejecuta el bloque JavaScript anterior en ambas; en C y B repítelo al abrir o recargar.

1. En A ejecuta `save({theme: "dark"})`. En B inspecciona `messages` y `read()` después de que llegue el evento. En A, inspecciona `messages` también.
2. Abre una tercera pestaña C con la misma URL, después del cambio. Consulta sus mensajes y lee el almacenamiento.
3. Recarga B y repite las dos consultas.
4. Ejecuta `bc.close()` en C. Desde A ejecuta `save({theme: "light"})`; consulta posteriormente los mensajes y el estado almacenado en B y C.

### Resultados observados

El 23 de diciembre de 2026 repetimos el escenario con Chromium headless 158.0.8127.0, Playwright Core 1.66.1 y Node.js 24.24.0. Un servidor HTTP escuchaba en loopback, y las tres páginas pertenecían al mismo contexto de navegador. Tres ejecuciones independientes de la misma secuencia, incluida la final tras el inicio del día 23 en Colombia, pasaron las aserciones de mensajes y preferencias. Se esperó el evento positivo de B; para observar los casos negativos se dieron 150 ms a C tras incorporarse o cerrar el canal y a B después de la recarga.

| Paso | Mensajes observados | Lectura del almacén |
| --- | --- | --- |
| A guarda oscuro | A: 0; B: 1 | B: oscuro |
| C se abre después | C: 0 | C: oscuro |
| B recarga | B: 0 | B: oscuro |
| C cierra el canal y A guarda claro | C: 0; B: 1 | C y B: claro |

No se midieron latencias, ni se probó la suspensión de pestañas, otros motores o perfiles, iframes con distinto sitio superior, ni fallos de almacenamiento en esta ejecución. El período de 150 ms es una ventana de observación del laboratorio, no una garantía temporal de la API.

La primera prueba comprueba dos comportamientos distintos: B recibe una señal de cambio, y puede leer el valor actualizado del registro. A se encarga de actualizar su propia presentación, no espera una señal de vuelta del canal para hacerlo.

La segunda prueba detecta el principal defecto de una implementación exclusivamente basada en mensajes. Una pestaña recién abierta tiene su contador de mensajes vacío, pero debe inicializar su estado a partir del almacenamiento, no a partir del último mensaje recibido. Recargar una pestaña produce un nuevo documento, con nuevas variables y nuevo objeto BroadcastChannel. El almacenamiento no se convierte en una cola de mensajes.

La última prueba separa una desconexión explícita de una pérdida de datos. Si el canal de C está cerrado, el registro puede cambiar y ser consultado en C aunque su contador de mensajes no aumente. Esto permite construir un flujo de recuperación por relectura aunque la notificación no esté disponible.

## Un servicio de preferencias en una aplicación real

El ejemplo anterior registra eventos en una lista para observarlos. En una aplicación real conviene que el receptor vuelva a consultar el almacén y aplique el valor confirmado. La escritura y el render del emisor no deben estar acoplados a la recepción de su propio evento.

El siguiente servicio es una propuesta de implementación para una preferencia pequeña. Separa la lectura, la escritura y el aviso; además controla un documento sin BroadcastChannel. No es el código del laboratorio anterior ni una implementación validada con un framework específico.

```js title="preferences.js"
const key = "app:theme:v1";
const signal = "prefs:v1";

export function startPreferences(render, notifyError) {
  let channel;
  let closed = false;

  function reload() {
    try {
      const theme = localStorage.getItem(key);
      render(theme === "dark" ? "dark" : "light");
    } catch (error) {
      notifyError(error);
    }
  }

  if ("BroadcastChannel" in globalThis) {
    try {
      channel = new BroadcastChannel(signal);
      channel.addEventListener("message", ({ data }) => {
        if (data?.type === "theme-changed") reload();
      });
    } catch {
      // Sigue disponible la ruta de storage y relectura.
    }
  }

  const storageListener = event => {
    try {
      if (event.storageArea === localStorage &&
          (event.key === key || event.key === null)) {
        reload();
      }
    } catch (error) {
      notifyError(error);
    }
  };
  window.addEventListener("storage", storageListener);
  window.addEventListener("focus", reload);

  // Suscribirse primero; después recuperar la instantánea.
  reload();

  return {
    save(theme) {
      if (closed) throw new Error("Servicio cerrado");
      if (theme !== "dark" && theme !== "light") return;

      try {
        localStorage.setItem(key, theme);
      } catch (error) {
        notifyError(error);
        return;
      }
      render(theme);

      try {
        channel?.postMessage({ type: "theme-changed" });
      } catch (error) {
        notifyError(error);
      }
    },
    close() {
      closed = true;
      channel?.close();
      window.removeEventListener("storage", storageListener);
      window.removeEventListener("focus", reload);
    }
  };
}
```

El registro almacena un enum muy pequeño, evitando un parser JSON innecesario. El callback render debe ser idempotente; los eventos storage y message pueden notificar el mismo cambio, y una relectura adicional no debería provocar una escritura nueva o animaciones redundantes.

La función save realiza la escritura antes del aviso. Si el almacenamiento falla por cuota o por una restricción de acceso, la función no anuncia que se guardó el tema. El aviso podría fallar incluso después de guardar: en ese escenario la copia local sigue siendo válida y otra pestaña la recuperará cuando vuelva a leerla. No obstante, una implementación de producción necesitaría distinguir esos dos errores en la telemetría y en sus mensajes visibles.

Al iniciar el servicio, primero se instalan los observadores y luego se lee la preferencia. Esto evita el hueco sencillo en el que se lee el estado antes de instalar el receptor, no convierte las lecturas y mensajes en una operación atómica. Si se usan lecturas asíncronas, como en IndexedDB, dos consultas pueden terminar en un orden distinto al solicitado. Un identificador de generación en memoria permite descartar la respuesta de una carga superada, pero no sustituye la estrategia de conflictos del almacenamiento.

## Evitar mensajes que vuelven a escribirse entre sí

Un circuito de eventos puede aparecer si cada pestaña recibe un mensaje, cambia el estado y vuelve a publicar la misma notificación. Con dos pestañas abiertas, ese cambio se convertiría en otro evento; agregar una tercera aumentaría el número de receptores sin arreglar el diseño.

La solución no consiste en añadir un temporizador para que los rebotes sean más lentos. Distingue entre la acción explícita del usuario, que escribe y publica, y una actualización de vista provocada por una relectura, que no escribe. También evita adjuntar un nuevo observador al entrar en cada componente si la aplicación ya mantiene uno en el nivel de sesión.

Una aplicación que dependa de mensajes sobre acciones efímeras puede transportar datos mediante el algoritmo de clonación estructurada sin convertir todo a JSON. La especificación documenta qué tipos pueden clonarse; las funciones y los elementos DOM, por ejemplo, no son un payload válido para este mecanismo. Para invalidar una preferencia es más sencillo transmitir un pequeño discriminante conocido que una copia completa de datos potencialmente sensibles.

Aunque el canal esté limitado por el contexto de almacenamiento, no es una frontera de autenticación respecto de otros scripts de la propia aplicación. La recepción del mensaje debe comprobar su forma y evitar ejecutar acciones privilegiadas basadas únicamente en esa señal. Para cerrar sesión en varias pestañas, una señal invita a revalidar credenciales y limpiar la vista; la revocación auténtica de una sesión remota sigue siendo responsabilidad del sistema de autenticación.

## De una preferencia a una colección de documentos

El enfoque de guardar un registro completo puede encajar con un tema, donde suele bastar que prevalezca el último valor que queda almacenado. No es suficiente para combinar contribuciones a un documento que dos personas o dos pestañas editan simultáneamente.

Considera una pestaña que modifica el título de un proyecto mientras la otra añade una etiqueta. Ambas leyeron un objeto con la misma revisión anterior. Si cada una sobrescribe el objeto completo, el último guardado puede eliminar la modificación de la primera. El canal alerta de un cambio, pero por sí solo no proporciona exclusión mutua, control de versiones, transacciones, resolución de conflictos o acceso remoto.

Una alternativa para cambios en un registro local consiste en utilizar una transacción de lectura y escritura de [IndexedDB](https://w3c.github.io/IndexedDB/#transaction-construct). Dentro de ella, comprueba la revisión y modifica el registro o rechaza una edición obsoleta. Si el negocio permite combinar operaciones independientes, expresa cada una de forma explícita en lugar de sustituir una instantánea antigua completa. El mensaje se emite cuando termina con éxito la transacción, no solo cuando una petición intermedia informa de que realizó una escritura.

Una señal puede transportar el identificador del documento afectado. Cada pestaña conserva su borrador activo por separado y decide si recarga inmediatamente una vista de solo lectura o presenta un conflicto al editor. No se debe descartar el trabajo aún no guardado simplemente porque llegó un aviso de otra pestaña.

Si ya existe un mecanismo de guardado progresivo, como el de [borradores con visibilitychange y pagehide](/posts/guardar-borrador-web-visibilitychange-pagehide/), este diseño es complementario. Recuperar un borrador al volver a abrir una página y enterarse de lo que acaba de escribir otra página son requisitos relacionados, pero cada uno necesita su propia prueba.

## Decidir entre storage, BroadcastChannel y otros transportes

No todas las aplicaciones necesitan las dos API. Para una preferencia sencilla que siempre cambia mediante localStorage, el evento storage ya puede ser suficiente. El documento que la escribió debe renderizar su propio cambio, y los demás reevalúan el dato al recibir el evento. BroadcastChannel aporta valor cuando hay más clases de avisos, por ejemplo invalidaciones sobre IndexedDB, progreso de tareas o cambios no vinculados directamente a una clave de localStorage.

Para un documento incrustado en otro sitio, no basta comprobar que su URL coincide con la de la página abierta en una pestaña. El algoritmo descrito en HTML compara la clave de almacenamiento; la [especificación Storage Standard](https://storage.spec.whatwg.org/#storage-keys) explica el concepto de estas claves. El navegador puede separar el almacenamiento según el contexto, incluso si dos documentos tienen aparentemente el mismo origen. Debe verificarse en los navegadores y configuraciones concretos donde se desplegará la solución.

| Requisito | Mecanismo que conviene considerar |
| --- | --- |
| Preferencia simple recuperable con avisos | localStorage con evento storage |
| Invalidar una consulta de datos de IndexedDB | BroadcastChannel después de confirmar la transacción |
| Conservar borradores y recuperar navegación | Almacenamiento persistente y relectura |
| Distribuir tareas entre ventanas y controlar su ejecución | Un coordinador explícito, por ejemplo un SharedWorker donde sea compatible |
| Sincronizar dispositivos distintos | Servicio remoto con un protocolo de sincronización |

El canal tampoco sustituye las estrategias de disponibilidad del almacenamiento. El navegador puede borrar los datos, el usuario puede limpiar el sitio o emplear un perfil privado. En un producto con información irreemplazable hay que diseñar exportaciones, copias de seguridad o sincronización remota según la necesidad. Que una recarga de la prueba conserve una clave no significa que sobreviva a cualquier pérdida de datos.

## Criterios para aceptar el cambio

Antes de integrar esta solución, prueba eliminar el observador y volver a montarlo; abre un documento nuevo tras una escritura; provoca una excepción en el almacén y verifica que no aparece una confirmación de guardado. Intenta modificar el mismo registro desde dos pestañas partiendo de la misma revisión. Si pretendes que un editor no pierda datos, no basta con comprobar que dos pantallas muestran el mismo tema: debes validar también cómo se resuelve una escritura concurrente.

En móviles y WebViews, incorpora pruebas reales de suspensión y reanudación. Elimina la dependencia de que el canal entregue cada notificación para reconstruir el estado. Los eventos son una oportunidad para actualizar rápidamente una vista; la lectura de la fuente de verdad es lo que permite que una pestaña nueva, recargada o reactivada vuelva a tener sentido.
