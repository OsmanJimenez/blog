Alguien escribe «fusionar documentos» porque quiere hacer algo, no porque recuerde el nombre de la aplicación. Si el buscador solo indexa productos, esa consulta puede devolver una tarjeta genérica o nada. Orbit, el catálogo de aplicaciones de Osman Jimenez, representa por separado cada producto y cada herramienta: así puede encontrar la acción «Unir PDF» de Fluxen sin hacer que desaparezca la opción de abrir el producto completo.

El caso se basa en el [servicio público de búsqueda de Orbit](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/src/app/features/search/search.service.ts). La distinción útil no es solo que use Fuse.js. Es que la relevancia se calcula sobre acciones y productos, mientras que la presentación decide si conserva ambos resultados o los reúne en una tarjeta. Este artículo examina ese contrato; no mide conversiones, latencia móvil ni calidad de búsqueda en producción.

## Una fila por acción, no un párrafo con todas las acciones

En el [manifiesto de Fluxen](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/public/registry/products/fluxen.json), «Unir PDF» tiene el ID `pdf-merge`, una descripción, una ruta y palabras clave como «fusionar documentos» y «juntar pdf». El dato que hace posible abrir la herramienta ya existe en el registro. No hay que adivinar la URL a partir del nombre que devuelve el buscador, ni repartir expresiones regulares entre componentes.

El servicio crea una entrada para el producto y otra para cada herramienta. En cada caso conserva el objeto del catálogo y genera campos normalizados para comparar: nombre, palabras clave, nombre del producto, descripción y categoría. En una herramienta añade también el grupo a la descripción indexada. El vínculo con el producto sobrevive incluso cuando el resultado principal es una acción. Así, la interfaz puede mostrar algo equivalente a «Unir PDF · Fluxen» en vez de presentar otra aplicación que el usuario no reconoce.

Una alternativa sería concatenar todas las acciones dentro de la descripción del producto. Eso puede servir para responder «¿hay algo que haga esto?», pero una coincidencia en ese texto no identifica con certeza cuál herramienta abrir. Si dos acciones comparten el término «PDF», recuperar la tarjeta todavía deja el trabajo de resolver la ruta. El modelo de Orbit paga el costo de tener más entradas para evitar esa ambigüedad. Un resultado ya identifica la entidad que coincidió y la aplicación a la que pertenece.

No conviene generalizar la separación a cada palabra clave. «Fusionar documentos» y «juntar PDF» deberían llegar a la misma herramienta; son maneras distintas de pedir la acción, no nuevas entradas que merezcan ocupar tres lugares. Mantener los sinónimos en el manifiesto también permite revisar qué prometen. «Firmar PDF» no es un alias de «Unir PDF» aunque ambos términos compartan formato.

## Una búsqueda, dos contratos de presentación

`searchAll` devuelve resultados discriminados por `kind`. Una entrada de producto conserva la aplicación; una de herramienta conserva tanto la aplicación como la herramienta. Esa distinción permite que un selector directo muestre ambas opciones sin convertir el texto del resultado en una instrucción implícita. La navegación puede usar el identificador estable y la ruta de la entidad correspondiente, no interpretar qué palabra se resaltó.

`searchProducts`, en cambio, devuelve como máximo una fila por producto. Recorre los resultados ordenados y usa un mapa por ID de aplicación. Si la primera coincidencia para una aplicación es una herramienta, la tarjeta nace con esa herramienta adjunta. Si primero aparece el producto y después una herramienta del mismo producto, el resultado de catálogo conserva su puntuación original y añade la primera herramienta encontrada. Es decir, adjuntar una acción no implica reemplazar la puntuación de la tarjeta. Esa diferencia importa cuando se depura por qué una aplicación subió en la cuadrícula.

Un caso útil para probar ambos contratos es una consulta que haga coincidir dos herramientas del mismo producto. En la vista combinada puede haber dos acciones legítimas, mientras que en la cuadrícula debe salir una sola tarjeta con una acción sugerida. Si se deduplica antes del ordenamiento y se conserva arbitrariamente la primera herramienta del manifiesto, cambiar el orden editorial del JSON puede alterar la ruta sugerida sin mejorar la relevancia. Si se omite la deduplicación en la cuadrícula, un producto con muchas acciones relacionadas puede ocupar varias tarjetas.

También hay un tercer alcance: dentro de una ficha, `searchProductTools` se limita a un producto y solo conserva resultados de herramienta. La consulta vacía no significa lo mismo en todas las superficies: la búsqueda general devuelve productos y la búsqueda dentro de una ficha devuelve sus herramientas. Esto se puede especificar antes de elegir los pesos. Si borrar el texto debe restaurar el catálogo y no una pantalla sin resultados, conviene hacerlo explícito en el servicio.

## Ajusta el vocabulario antes de aflojar la coincidencia

Orbit aplica descomposición Unicode NFD, elimina marcas del intervalo U+0300 a U+036F, pasa a minúsculas y recorta los extremos. Así, una consulta como «recortar vídeo» no depende de que el usuario escriba la tilde. El servicio preserva por separado el nombre original para mostrarlo: encontrar «vídeo» con «video» no debería corregirle la ortografía al catálogo.

Ese paso no aporta sinónimos y no es una transliteración general. El acierto de «fusionar documentos» depende de que el manifiesto incluya esa expresión. Además, la misma eliminación de marcas hace que «año» y «ano» terminen en la misma forma. Esa pérdida de distinción puede ser aceptable en un buscador de herramientas, pero no debería aplicarse a claves, nombres legales o datos donde dos grafías deben seguir siendo diferentes. Cuando hay colisiones, una posibilidad es dar prioridad a coincidencias en el original y usar la versión normalizada como segundo paso.

En el código revisado, los pesos favorecen nombre (0,40) y palabras clave (0,25); nombre del producto y descripción reciben 0,15 cada uno y la categoría 0,05. El umbral es 0,35 y se ignora la posición de la coincidencia en el texto. Estas opciones son un punto de partida, no una garantía de que un campo gane siempre. La [documentación de Fuse.js](https://www.fusejs.io/api/options.html) distingue el umbral, los campos ponderados y la devolución de coincidencias. Para repetir una prueba, usa la versión del archivo de bloqueo y no asumas que los detalles actuales de la librería coinciden con los del proyecto.

Si una consulta habitual falla, empezaría por mirar el manifiesto. Un apodo local o un verbo alternativo pertenece al vocabulario de la herramienta. Elevar el umbral para resolver una sola consulta también puede introducir coincidencias equivocadas cuando la gente use otras palabras. Un término ausente y una errata son problemas distintos: el primero se soluciona añadiendo un alias verificable; la segunda se comprueba con casos deliberados como «ritvna».

Un ajuste de relevancia también debe mirar qué ocurre cuando algo no existe. Una consulta inventada sin coincidencias sirve como control para detectar una búsqueda excesivamente permisiva. Otro control útil es una acción real que el producto no ofrece. Mostrar «Unir PDF» ante cualquier expresión que contenga «PDF» hace que la interfaz parezca ocupada, pero no ayuda a quien llegó buscando otra capacidad. Es mejor distinguir una coincidencia débil de una alternativa presentada explícitamente como tal.

## Una prueba de regresión que se lee como un requisito

La [prueba pública de SearchService](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/src/app/features/search/search.service.spec.ts) valida siete manifiestos y luego comprueba consultas nominales, acciones, tildes, erratas y un control que debe quedar vacío. La ejecución local con Node.js 24.24.0, Vitest 4.1.12 y Fuse.js 7.5.0 pasó las 13 pruebas de ese archivo. Sus aserciones no congelan todos los decimales del ranking: exigen, por ejemplo, que «fusionar documentos» tenga primero a Fluxen como producto asociado y que `pdf-merge` aparezca entre los tres primeros resultados. Eso separa una expectativa funcional de cambios menores en la puntuación.

Para repetir el conjunto mantenido por el proyecto en una copia desechable:

~~~bash
git clone https://github.com/OsmanJimenez/Orbit.git orbit-caso-busqueda
cd orbit-caso-busqueda
git switch --detach c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c
npm ci
npm test -- src/app/features/search/search.service.spec.ts
~~~

La prueba de relevancia no confirma que el enlace profundo abra la herramienta dentro de la aplicación, ni que el foco de teclado permanezca en el lugar correcto al actualizar resultados. Esas son pruebas de integración separadas. El [catálogo público de Orbit](https://orbit.osmanjimenez.dev/) ofrece una ruta para explorar el producto, pero su página inicial no prueba que el despliegue corresponda exactamente al commit usado en el análisis.

Si se extiende la cobertura, probaría antes tres casos. Primero, que la consulta vacía devuelva productos sin hijos duplicados. Segundo, que una coincidencia simultánea de producto y herramienta deje una tarjeta con un destino de producto y una sugerencia distinta. Tercero, que un título con acento combinado conserve todos sus caracteres al mostrar el resaltado. El código aplica al nombre visible los rangos encontrados sobre el nombre normalizado: una marca combinada presente en el texto original puede desplazar la posición de los caracteres posteriores. Para cubrir Unicode más allá de textos precompuestos hace falta mapear rangos al original o no resaltar posiciones que no puedan reconstruirse con seguridad.

## Cuándo mantener la búsqueda local

Para un catálogo público pequeño, empezar con coincidencia exacta sobre nombre y alias puede ser suficiente. Es una referencia fácil de explicar: el mismo conjunto ofrece los mismos resultados y un término no reconocido no aparece por error. Una capa difusa añade tolerancia cuando el usuario recuerda parte de la marca o escribe rápido, a cambio de exigir pruebas de relevancia y de resultados negativos. Una consulta con nombres y verbos variados da más información para esa decisión que una lista de búsquedas donde todas coinciden literalmente.

Orbit reutiliza el índice cuando recibe la misma referencia de lista y tiene un índice construido. Ese contrato funciona mejor con actualizaciones inmutables: si cambia un manifiesto, entrega una lista nueva; si no cambia, evita recrearla solo para buscar. Mutar en sitio el arreglo o sus objetos puede dejar campos indexados desactualizados. En el otro extremo, reconstruir el arreglo a cada pulsación elimina el beneficio de la reutilización. Para un catálogo que crece, mide armado del índice y búsqueda por separado en los dispositivos objetivo antes de considerar un servicio remoto o un trabajador web. La [guía de rendimiento de Fuse.js](https://www.fusejs.io/performance.html) explica por qué ambas fases merecen mediciones distintas.

La decisión que vale llevarse no es una configuración de Fuse.js. Es darle al buscador las mismas entidades que una persona puede abrir y convertir los resultados a la forma apropiada para cada pantalla. En Orbit, eso significa que «Unir PDF» no tiene que competir por espacio con Fluxen cuando se presenta una cuadrícula, pero sí puede ser un destino propio cuando se ofrece una acción directa.

## Fuentes

- [Orbit: servicio de búsqueda en el commit revisado](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/src/app/features/search/search.service.ts)
- [Orbit: manifiesto público de Fluxen](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/public/registry/products/fluxen.json)
- [Orbit: pruebas de relevancia del catálogo](https://github.com/OsmanJimenez/Orbit/blob/c0b2c42c361b71e12a0db7ddd853bb6b7c389b2c/src/app/features/search/search.service.spec.ts)
- [Orbit: catálogo público](https://orbit.osmanjimenez.dev/)
- [Fuse.js: opciones de búsqueda](https://www.fusejs.io/api/options.html)
- [Fuse.js: guía de rendimiento](https://www.fusejs.io/performance.html)
