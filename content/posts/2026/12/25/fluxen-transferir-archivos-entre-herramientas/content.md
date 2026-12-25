Un usuario acaba de convertir un archivo en una herramienta web. Quiere comprimir el resultado en otra herramienta de la misma aplicación. Si debe descargarlo, buscarlo entre las descargas y volver a seleccionarlo, está repitiendo trabajo que la aplicación ya puede evitar: los bytes del resultado están disponibles como un objeto binario antes de que se genere la descarga.

En [Fluxen](https://osmanjimenez.github.io/Fluxen/), una suite pública de procesamiento de archivos en el navegador, hay un servicio pequeño que conecta herramientas de este modo. No utiliza una URL para representar todo el archivo. Retiene una transferencia en memoria, convierte las salidas en archivos seleccionables y permite que el destino consuma esa transferencia una sola vez. El diseño ofrece una distinción útil para cualquier aplicación Angular: cambiar de ruta no tiene por qué significar cambiar el lugar donde están los datos.

Este caso estudia el código público fijado al commit `b2da97532fe17c1efd4cf0a8b13499535405bfb4`. En el laboratorio del 25 de diciembre de 2026 ejecutamos el servicio real con Angular 22.2.4 y archivos sintéticos en Node.js 24.24.0. No realizamos una prueba integral de la aplicación en un navegador, una auditoría de tráfico ni mediciones de memoria. Los resultados del laboratorio se refieren al contrato de transferencia, no a todos los motores o pantallas de Fluxen.

## El punto de unión entre dos operaciones

Una operación de procesamiento tiene al menos tres estados distintos: los archivos seleccionados que entran, la ejecución que los transforma y las salidas que quedan listas. El siguiente destino necesita encontrarse con un conjunto de archivos de entrada, no necesariamente con todos los detalles de la ejecución anterior.

Por ejemplo, un editor exporta dos resultados binarios. El flujo puede ofrecer tanto un botón de descarga como una acción para continuar con ellos. Las dos opciones son complementarias. La descarga crea una salida que el usuario conserva fuera de la aplicación; la continuación permite construir una cadena de trabajo sin esa intervención adicional. La diferencia es importante para una interfaz en la que la persona pueda explorar varias herramientas antes de decidir qué archivo final necesita.

La estructura del repositorio separa estas responsabilidades. El modelo [ProcessingOutputItem](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/core/models/task.model.ts) extiende el resultado del motor con un identificador, una URL de objeto y, cuando procede, el tamaño original. El [servicio de transferencia](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/workspace/workspace-handoff.service.ts) no conserva todo ese informe. Su carga útil contiene los archivos, datos opcionales para identificar la herramienta de origen y parámetros preestablecidos opcionales.

Esta reducción delimita la relación entre dos herramientas. La segunda no necesita saber cómo se midió el progreso de la primera ni qué advertencias registró. Puede tratar el resultado como cualquier otra selección del usuario. Eso también permite reemplazar un motor de conversión sin obligar a todas las herramientas siguientes a interpretar su estado interno.

## De Blob a File, sin recrear una descarga

Según la [especificación File API](https://www.w3.org/TR/FileAPI/), Blob representa datos binarios y File añade, entre otros atributos, un nombre. El archivo que sale de un generador no tiene necesariamente un nombre almacenado dentro del Blob. En Fluxen los datos de salida y el nombre proceden de campos separados.

La operación que conecta ambas representaciones utiliza el constructor File. Esta es una expresión equivalente al núcleo de la transformación del servicio:

```ts
const files = outputs.map(output =>
  new File([output.blob], output.fileName, {
    type: output.mimeType || output.blob.type
  })
);
```

El MIME se toma primero del metadato del resultado, con el tipo del Blob como alternativa. Eso no significa que el tipo sea una validación de formato. Un archivo denominado informe.pdf puede contener datos que no correspondan a PDF. El tipo y la extensión deben considerarse pistas y no una garantía de que el contenido vaya a ser aceptado por un motor.

La conversión conserva la representación binaria, no obliga a interpretarla como texto. Convertir bytes arbitrarios con un decodificador y luego reconstruirlos no es equivalente: hay secuencias que no representan texto válido y cuya interpretación podría cambiar el contenido. En una aplicación de archivos hay que preservar esos bytes salvo que la operación transforme expresamente el formato.

Tampoco hay necesidad de pasar una URL de objeto de la vista previa. Esas URL son útiles para que elementos del navegador representen recursos; tienen un ciclo de vida y pueden ser revocadas por el código que las creó. El objeto File tiene un propósito diferente: representa los datos con los que podrá trabajar otro motor. Conservar el archivo no convierte automáticamente en válida la URL anterior ni obliga a mantenerla activa.

No conviene afirmar que el paso de Blob a File es siempre gratuito en memoria. El estándar define el comportamiento observable, pero no garantiza cómo asigna o comparte memoria cada implementación. El número de objetos creados en una prueba no permite deducir los megabytes que utilizará un navegador móvil al procesar un vídeo pesado.

## Un buzón de una sola entrega

El servicio está declarado con el proveedor de Angular en el ámbito raíz de la aplicación. Su estado es una signal privada que inicialmente contiene un valor nulo. Los métodos de escritura colocan un nuevo payload; los métodos de lectura consumen el actual y lo sustituyen por nulo.

El contrato importante no es únicamente que un archivo pueda viajar a otro componente, sino que el mensaje deje de estar pendiente tras recibirlo. Si la pantalla se inicializa dos veces, no tiene por qué incorporar automáticamente una transferencia que ya fue recogida.

La guía de [signals de Angular](https://angular.dev/guide/signals) explica las operaciones de lectura y escritura de estos valores. Y el alcance de los proveedores se describe en la documentación sobre [servicios de Angular](https://angular.dev/guide/di/creating-and-using-services). La vida útil del servicio no debe confundirse con una sesión persistente del navegador: un proveedor raíz vive en el contexto de la instancia de aplicación correspondiente. Crear otra instancia de la aplicación o recargar completamente el documento no restituye por sí mismo el valor de esa signal.

Imagina una herramienta A que envía a B el resultado de una conversión y, tras inicializarse B, el usuario visita C. Si el mensaje permaneciera pendiente, C podría confundirlo con una transferencia dirigida a ella. El consumo destructivo evita esa repetición concreta. No reemplaza una política de navegación ni permite atribuir el mensaje a un destinatario específico: en la carga útil del servicio actual no hay un identificador de ruta objetivo.

El código tampoco implementa una cola. Si se depositan dos transferencias antes de consumir una, la segunda reemplaza a la primera. Para acciones manuales, secuenciales y explícitas, una ranura única es una opción simple. Para un flujo con varios trabajos concurrentes y receptores diferentes, probablemente no sería suficiente.

## Qué hace la pantalla que recibe

El [componente de espacio de trabajo](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/workspace/tool-workspace.component.ts) integra el servicio con el catálogo de herramientas y el enrutador. El método que continúa con varias salidas deposita los archivos antes de solicitar la navegación a la herramienta elegida. Existe además una variante para continuar con una única salida: construye un File, inspecciona su formato, consulta herramientas compatibles y, si encuentra una, deposita el archivo y navega.

La [pantalla inicial](https://github.com/OsmanJimenez/Fluxen/blob/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/features/home/home.component.ts) utiliza la misma entrada para transferir archivos seleccionados al espacio de trabajo. No se necesita un tipo de estado diferente para la selección manual y la continuación.

Al inicializarse el destino, el componente restablece el estado específico de la herramienta anterior. Después calcula parámetros predeterminados, incorpora los ajustes de un acceso directo cuando los hay y consume el payload. Si éste lleva parámetros, los aplica sobre los valores obtenidos previamente. Si contiene archivos, toma como máximo la cantidad admitida por la herramienta de destino y muestra el nombre de origen cuando está disponible.

Esa última decisión tiene una implicación de producto: una selección con más archivos de los que admite una herramienta puede llegar recortada. Si el usuario necesita conservar coherencia entre todos sus documentos, la interfaz debería comunicar el límite antes de confirmar una operación que lo exceda. El recorte observado en el código protege la cardinalidad del estado del componente, pero no es por sí mismo una explicación comprensible para la persona.

Hay también una diferencia entre preparar los parámetros y ejecutar una conversión. El método de inicialización carga los datos; no es el servicio quien decide cuándo procesarlos. Esto permite conservar una revisión previa del archivo y de las opciones siempre que el espacio de trabajo la ofrezca. Reducir pasos mecánicos no debería eliminar la confirmación de una elección significativa.

## Comprobación aislada del servicio real

El laboratorio importa el archivo TypeScript público, lo transpila con TypeScript 6.0.3 y ejecuta su lógica utilizando signals de Angular 22.2.4. El import de tipos de salida se elimina durante la transpilación. No se reemplazan los métodos del servicio ni se usa un sustituto para signal. La instancia se construye directamente sin inicializar un componente ni un router.

Para repetir la prueba fuera del proyecto, prepara una carpeta vacía con Node.js 24.24.0 y descarga el archivo de ese commit exacto:

```bash
npm init -y
npm install --save-exact @angular/core@22.2.4 @angular/compiler@22.2.4 rxjs@7.8.2 tslib@2.8.1 typescript@6.0.3
curl -fsSL https://raw.githubusercontent.com/OsmanJimenez/Fluxen/b2da97532fe17c1efd4cf0a8b13499535405bfb4/src/app/workspace/workspace-handoff.service.ts -o source.ts
```

Guarda el siguiente programa en lab.mjs. Los datos tienen tamaños pequeños elegidos para verificar igualdad exacta, no para estresar la memoria.

```js
import '@angular/compiler';
import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const src = readFileSync('source.ts','utf8');
const out = ts.transpileModule(src, {compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022,experimentalDecorators:true
}}).outputText;
writeFileSync('service.mjs',out);
const { WorkspaceHandoffService } = await import('./service.mjs');
const service = new WorkspaceHandoffService();
let checks=0;
function eq(actual,expected){assert.deepEqual(actual,expected);checks++;}
eq(service.consumeTransfer(),null);
const a=new File(['uno'],'a.txt',{type:'text/plain'});
const input=[a];
service.setPendingFiles(input,'home','Inicio');
input.pop();
const first=service.consumeTransfer();
eq(first.files.length,1);
eq(first.files[0],a);
eq(first.sourceToolName,'Inicio');
eq(service.consumeTransfer(),null);
const params={quality:90,nested:{size:5}};
service.setTransfer({files:[a],presetParams:params});
params.quality=20;params.nested.size=7;
const second=service.consumeTransfer();
eq(second.presetParams.quality,90);
eq(second.presetParams.nested.size,7);
const blob=new Blob([new Uint8Array([0,255,65])],{type:'application/octet-stream'});
service.setFromOutputs([{blob,fileName:'bytes.bin',mimeType:'',objectUrl:'blob:example'}],'test','Prueba',{mode:'x'});
const third=service.consumeTransfer();
eq(third.files[0].name,'bytes.bin');
eq(third.files[0].type,'application/octet-stream');
eq([...new Uint8Array(await third.files[0].arrayBuffer())],[0,255,65]);
eq(third.presetParams.mode,'x');
eq(new WorkspaceHandoffService().consumeTransfer(),null);
service.setPendingFiles([a],'A','A');
service.setPendingFiles([new File(['dos'],'b.txt')],'B','B');
eq(service.consumePendingFiles().map(f=>f.name),['b.txt']);
eq(service.consumePendingFiles(),[]);
console.log(checks+' assertions passed');
```

Ejecuta `node lab.mjs`. La ejecución produjo `14 assertions passed`, sin errores.

## Interpretar las comprobaciones

La transferencia contiene una copia superficial de la lista, no una referencia directa al arreglo original. El laboratorio elimina un elemento de la lista que entregó a setPendingFiles y comprueba que el destinatario conserva el archivo. Pero la referencia del objeto File capturado es la misma. Esto permite usar el archivo existente en vez de volver a construirlo si ya tiene la forma requerida.

Para los parámetros se observa también una copia superficial. Cambiar una propiedad simple del objeto original no altera el valor depositado. Cambiar en cambio una propiedad dentro de otro objeto anidado sí queda reflejado. Este contraste indica que el conjunto de parámetros no está congelado profundamente. Aunque las anotaciones TypeScript indiquen que las propiedades son de lectura, el comprobador de tipos no convierte en objetos inmutables todos los valores que se crean en tiempo de ejecución. Si un nuevo motor requiere opciones complejas, conviene decidir explícitamente si se aceptan referencias internas compartidas.

Para comprobar la continuidad binaria se utiliza un Blob de tres bytes: cero, 255 y 65. Después de la conversión en File se leen los bytes con arrayBuffer y se compara la secuencia, el nombre y el MIME. La URL de objeto artificial que representa la vista previa ni siquiera participa en ese paso. El método no intenta descargar desde esa URL.

La prueba consulta además una segunda instancia recién creada. No recibe el mensaje de la primera, precisamente porque esta prueba no configura un inyector que comparta una instancia. No debemos confundir el alcance de la variable pending con un estado global de JavaScript compartido por todas las instancias del servicio.

Los dos últimos casos dejan dos transferencias pendientes consecutivas y después utilizan consumePendingFiles. Se recibe solamente el último archivo y la siguiente lectura devuelve una lista vacía. Eso hace visible una condición que no se deduce del aspecto de la interfaz: una operación pendiente no es un historial de intercambios.

## Cuándo usar un servicio y cuándo no

Hay varias estrategias razonables en una aplicación que combina operaciones de archivos. Su conveniencia cambia con el tamaño de los datos, la necesidad de reanudar una sesión y la cantidad de receptores.

| Estrategia | Ventaja | Restricción relevante |
| --- | --- | --- |
| Servicio en memoria con consumo único | Contrato pequeño y explícito, sin guardar archivos en disco | Se pierde al reiniciar la instancia, una sola transferencia pendiente |
| Descargar y seleccionar de nuevo | El resultado queda bajo control explícito del usuario | Interrumpe la cadena de operaciones |
| Almacenamiento local persistente | Permite reconstruir una sesión si se diseña esa recuperación | Añade gestión de espacio, expiración y borrado |
| Cola por identificador de operación | Separa entregas simultáneas y destinos | Requiere confirmación, limpieza y manejo de entregas abandonadas |

La estrategia en memoria se ajusta a la navegación dentro de una instancia de la aplicación. Para abrir una herramienta en una pestaña nueva, reanudar al cerrar el navegador o compartir entre orígenes, hay que diseñar otro mecanismo. La guía sobre [arquitectura offline con IndexedDB](/posts/indexeddb-arquitectura-offline-first-sin-internet/) desarrolla parte del problema de persistencia. No se debería introducir ese almacenamiento simplemente para evitar un clic: cambia dónde quedan archivos potencialmente sensibles y durante cuánto tiempo.

La transferencia simple tiene otra ventaja en términos de mantenimiento: el constructor del archivo puede ensayarse de forma independiente de la navegación. Si se quiere medir la experiencia completa, sin embargo, hay que comprobar también la integración. Un resultado de unidad no demuestra que todas las rutas, guardas y componentes montados respeten el protocolo.

## Pruebas siguientes antes de ampliar el mecanismo

Para extender este patrón a una cadena con más etapas, propondría probar primero un flujo de extremo a extremo con un archivo sintético reconocible. Produce un resultado, continúa a otra ruta, comprueba el nombre y el contenido que recibe la herramienta y verifica que al volver atrás no reaparezca una transferencia consumida. Una segunda prueba debería cancelar o impedir la navegación después de depositar el mensaje. En el código actual los métodos de continuación no esperan a confirmar la navegación antes de preparar la transferencia: si no se consume, podría quedar pendiente para otro destino.

Para destinos paralelos convendría incluir el identificador del receptor y una clave de operación, con una política que permita confirmar o cancelar cada entrega. Si un archivo se guarda en almacenamiento local, las pruebas deberían incluir pérdida de espacio, fallo al escribir y recuperación tras una recarga. En caso de fallar la recuperación, la interfaz debe decir qué se conservó y qué debe generar de nuevo el usuario. Estas son propuestas de evolución, no funciones verificadas en el servicio actual.

Finalmente, una prueba de navegador con archivos grandes podría comparar la memoria y el tiempo antes y después de continuar a otro motor, manteniendo constantes el archivo, la duración y las operaciones. Habría que repetirla en dispositivos representativos, incluyendo uno con memoria limitada, y distinguir la representación retenida por la interfaz de los buffers que utiliza cada motor. No hay datos de ese experimento en este artículo.

La lección del caso no es que todos los archivos deban permanecer siempre en memoria. Es que una salida de procesamiento ya puede viajar a la siguiente operación como dato binario, independientemente de la descarga o de su vista previa. Hacer explícitos el momento de la entrega, el consumo y el alcance del estado permite mantener esa comodidad sin convertir las herramientas en una cadena difícil de controlar.
