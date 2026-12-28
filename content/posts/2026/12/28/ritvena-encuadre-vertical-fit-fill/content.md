Convertir un vídeo panorámico de 1920 × 1080 a una salida vertical de 1080 × 1920 puede significar al menos dos cosas diferentes: mostrar íntegramente la imagen dentro de un espacio más estrecho o ampliar la imagen hasta ocupar todo el espacio y recortar lo que no cabe. Estirar la imagen para llegar a las dimensiones de salida es una tercera operación, que normalmente no conserva la relación de aspecto de la escena.

En un editor multimedia local como [Ritvena](https://osmanjimenez.github.io/Ritvena/), esta decisión tiene que atravesar dos recorridos. La vista previa del navegador debe representar el encuadre elegido rápidamente, y la exportación debe traducir la elección en píxeles reales dentro del archivo de vídeo. Ninguna propiedad CSS modifica por sí sola los fotogramas exportados.

Este caso estudia el código público del proyecto de Osman Jimenez en el commit [c4ca1efbba1dd5f8d8c6108843205305156b97c5](https://github.com/OsmanJimenez/Ritvena/tree/c4ca1efbba1dd5f8d8c6108843205305156b97c5). Se comprobó que la demo pública en GitHub Pages respondía correctamente y se ejecutó un laboratorio geométrico aislado tomando los métodos y expresiones exactos del código publicado. Once aserciones pasaron. No se inició una exportación del sitio, ni se modificó el repositorio, ni se afirma que la vista previa real sea idéntica píxel a píxel al resultado.

## Cuatro decisiones diferentes que no deben convertirse en un único parámetro

La primera variable es la proporción del lienzo destino. Un vídeo vertical 9:16 define una relación entre ancho y alto; la resolución determina cuántos píxeles representan esa proporción. En el commit revisado, el motor define resoluciones fijas para cuatro formatos sociales frecuentes.

| Proporción | Dimensiones que devuelve el motor |
|---|---:|
| 9:16 | 1080 × 1920 |
| 16:9 | 1920 × 1080 |
| 1:1 | 1080 × 1080 |
| 4:5 | 1080 × 1350 |
| Original | Dimensiones de entrada ajustadas a números pares |

Ese comportamiento se puede comprobar en el método público [computeAspectDimensions](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/engines/video/mediabunny.engine.ts#L1437-L1460). La opción original no promete conservar exactamente cada dimensión de cualquier fichero: la rutina auxiliar de dimensiones aplica redondeo y mínimo de dos píxeles y, cuando hace falta, pasa al siguiente entero par. Por ejemplo, una entrada sintética de 1279 × 719 produjo 1280 × 720 en el laboratorio.

La segunda variable es la política de encuadre inicial. El modo ajustar muestra todo el cuadro original, aun si quedan márgenes libres. Rellenar ocupa el lienzo con imagen, aunque implique que parte de los bordes se recorte. Otros modos mantienen el cuadro ajustado sobre una capa adicional: color sólido o una copia ampliada y desenfocada del vídeo.

La tercera variable es la escala manual. Si el usuario aumenta el zoom después de elegir ajustar, puede empezar a perder parte de los bordes que inicialmente estaban completos. Si reduce la escala después de elegir rellenar, pueden quedar zonas del destino sin contenido del primer plano. Es necesario definir qué muestra el editor en esas zonas y no asumir que la palabra rellenar obliga a cubrir la salida para todos los ajustes manuales posibles.

La cuarta variable es el desplazamiento horizontal o vertical del contenido. En una toma panorámica donde el objeto relevante aparece cerca de una esquina, centrar un recorte vertical seguramente dejará fuera el objeto. El encuadre debe permitir desplazar el original, pero ese movimiento necesita una unidad común entre la vista previa y los píxeles exportados.

## El cálculo de ajustar y rellenar

Llamemos `W` y `H` a las dimensiones de salida y `w`, `h` a las dimensiones visibles del fotograma original. Los cocientes `W / w` y `H / h` representan las escalas necesarias para ocupar el ancho o el alto respectivamente. Si elegimos el menor, todo el cuadro queda dentro del destino. Si elegimos el mayor, el destino queda cubierto aunque se recorten partes de la imagen.

```js
const fitScale = Math.min(W / w, H / h);
const fillScale = Math.max(W / w, H / h);
```

El motor implementa esta diferencia en [la función de composición de cada muestra](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/engines/video/mediabunny.engine.ts#L1257-L1269). Después aplica una escala adicional con un mínimo de 0,25 y calcula las coordenadas de dibujo centrando la imagen. El desplazamiento que recibe del usuario se multiplica por el 35 % del ancho o del alto del lienzo respectivo.

Una versión legible del cálculo, con la nomenclatura de este artículo, es:

```js
function frameRect(W, H, w, h, framing, scale, offsetX, offsetY) {
  const base = framing === 'fill'
    ? Math.max(W / w, H / h)
    : Math.min(W / w, H / h);
  const zoom = base * Math.max(0.25, scale);
  const drawW = w * zoom;
  const drawH = h * zoom;
  return {
    drawW, drawH,
    dx: (W - drawW) / 2 + offsetX * W * 0.35,
    dy: (H - drawH) / 2 + offsetY * H * 0.35,
  };
}
```

Esta geometría conserva la relación de aspecto porque multiplica ancho y alto por el mismo factor. Las dimensiones de dibujo pueden tener valores fraccionarios antes de terminar en una rejilla de píxeles; no hay que redondear cada factor prematuramente. La posición final puede ser negativa si parte de la imagen cae fuera del lienzo y necesita recortarse.

Cuando el origen es 1920 × 1080 y el destino es 1080 × 1920, la prueba geométrica obtuvo los siguientes resultados. El modo rellenar se calculó con precisión decimal; los valores de la tabla se redondean solo para facilitar su lectura.

| Composición | Ancho dibujado | Alto dibujado | X | Y |
|---|---:|---:|---:|---:|
| Ajustar, zoom 1 | 1080 | 607,5 | 0 | 656,25 |
| Rellenar, zoom 1 | 3413,33 | 1920 | -1166,67 | 0 |
| Rellenar, desplazamiento X = 0,5 | 3413,33 | 1920 | -977,67 | 0 |
| Rellenar, zoom 0,5 | 1706,67 | 960 | -313,33 | 480 |

El cuadro ajustado ocupa todo el ancho, pero deja 656,25 píxeles disponibles tanto arriba como abajo. El cuadro rellenado ocupa todo el alto y recorta los lados. La versión desplazada conserva las dimensiones y mueve la imagen 189 píxeles hacia la derecha. La versión reducida deja espacio sin cubrir en vertical: una buena prueba de interfaz debe incluir ese caso en lugar de probar únicamente el ajuste predeterminado.

## Cómo se construyen los márgenes y fondos

Ritvena presenta cuatro opciones de composición. Según el código del [componente de adaptación de formato](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/features/resize/resize.component.ts#L180-L226), estas opciones se denominan fondo desenfocado, rellenar, ajustar y fondo sólido. La escala de la interfaz oscila entre 0,5 y 2, y los dos desplazamientos entre -1 y 1.

Para el fondo sólido, el procesamiento pinta primero todo el lienzo de salida con el color elegido y luego dibuja el fotograma ajustado por encima. En el modo ajustar, la capa inicial se pinta de negro. Para el fondo desenfocado, el motor calcula una segunda copia de la fuente con una escala de relleno ampliada un 8 %, aplica desenfoque de 26 píxeles y reducción de brillo, y centra esa imagen detrás del cuadro principal. El detalle aparece en [la función de procesamiento de muestras](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/engines/video/mediabunny.engine.ts#L1217-L1273).

Esto tiene consecuencias en la percepción visual y en la exportación. Un fondo desenfocado puede resolver el contraste de los márgenes sin recortar al sujeto, pero necesita dibujar una composición de más de una capa. Un fondo sólido aporta coherencia con un diseño editorial y reduce elementos visuales que podrían distraer. Rellenar sin fondo es una elección que prioriza ocupar el formato destino.

Cuando un desplazamiento extremo o una escala pequeña dejan regiones del lienzo sin el cuadro principal, hay que verificar qué imagen se escribe en esas regiones. La rama de relleno, en particular, no muestra en el código citado una operación explícita de fondo como las ramas de ajustar o fondo sólido. Eso no constituye una prueba de un fallo visual: es una condición de borde que sería útil probar con fotogramas cambiantes antes de prometer que el resultado siempre es idéntico a la vista previa.

## La vista previa no es el archivo

En el componente de reproducción, la vista previa utiliza un elemento de vídeo HTML. La relación de aspecto del escenario se expresa con CSS, y se elige `object-fit: cover` para rellenar o `object-fit: contain` para los otros modos. La escala y el desplazamiento se representan mediante una transformación CSS aplicada al elemento. El estado del componente utiliza porcentajes derivados de los mismos desplazamientos normalizados.

El [reproductor público](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/shared/player/media-player.component.ts#L22-L56) construye además un segundo elemento de vídeo silenciado cuando se utiliza el fondo desenfocado. Su CSS fija `object-fit: cover`, aplica un desenfoque de 22 píxeles y una ampliación de 1,1. El procesamiento de exportación, en cambio, emplea un lienzo de resolución concreta y filtros propios de Canvas.

Los parámetros tienen una intención parecida, pero no demuestran igualdad. El tamaño del área CSS puede verse afectado por límites de altura en la pantalla. Un desenfoque de 22 píxeles en un recuadro pequeño no necesariamente corresponde al mismo efecto que uno de 26 píxeles sobre un lienzo de 1920 píxeles de alto. La matriz de transformación y la caja de referencia de porcentajes también deben coincidir para que una posición se represente de manera proporcional.

Para evolucionar el flujo, una posible estrategia es convertir el cálculo de composición en una función pura compartida que reciba el tamaño visible de origen y destino, calcule un rectángulo y exprese las unidades del desenfoque de manera independiente de la densidad de pantalla. El reproductor podría utilizar esas coordenadas normalizadas y el exportador aplicarlas sobre el lienzo final. Es una propuesta de evolución, no una función que se haya incorporado al proyecto.

## La exportación tiene que crear nuevos fotogramas

Una edición que cambiaría los píxeles de cada imagen no se puede realizar copiando simplemente los paquetes de vídeo comprimido. Si se quisiera conservar un archivo panorámico intacto, su reproductor podría mostrarlo recortado dentro de una vista vertical, pero el fichero seguiría siendo panorámico. La herramienta de adaptación de formato debe producir un vídeo con la nueva geometría.

El [planificador de exportación](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/domain/export/export-planner.ts#L72-L88) declara una estrategia de recodificación para transformaciones visuales. La función de exportación instancia el Canvas de tamaño definido y configura Mediabunny con procesamiento personalizado de muestras, de modo que cada fotograma se componga en el lienzo antes de codificarse. El códec elegido depende de las capacidades disponibles y del contenedor seleccionado. La ruta estudiada configura una separación de fotogramas clave de dos segundos.

El plan considera las pistas presentes. No se debe afirmar que el audio se conserva siempre sin recodificar basándose únicamente en el planificador: la conversión se inicializa con `copy: false` y opciones de audio que permiten al motor procesar según el caso. Para determinar exactamente qué pasó con una pista se debe inspeccionar el fichero exportado, no solo el nombre de la estrategia. En contraste, la guía anterior de [mezclar audio sin recodificar el vídeo en Ritvena](/posts/anadir-musica-mp4-sin-recodificar-video-ritvena/) explica una operación que, bajo determinadas condiciones, sí puede copiar la pista visual.

Además, este recorrido acumula la salida mediante un destino de búfer en memoria y construye un Blob final. La posibilidad de procesarlo localmente no implica que un dispositivo móvil deba admitir cualquier duración, resolución o tamaño sin límites. El número de fotogramas, capacidad del codificador, recursos del navegador y volumen del resultado siguen siendo restricciones reales. No se midió aquí su límite.

## Qué se ha comprobado y qué falta por verificar

Para el laboratorio se extrajo del commit señalado el método de dimensiones con su auxiliar de números pares y las expresiones exactas del rectángulo de dibujo. Se envolvieron en una clase y una función de un archivo TypeScript aislado y se ejecutaron con el soporte de tipos de Node.js 24.24.0. No se importó el motor Angular ni se ejecutó el decodificador de Mediabunny.

Se verificaron las cuatro proporciones, el tamaño original impar, la geometría de ajustar y rellenar, el desplazamiento y el espacio que aparece al reducir escala. Pasaron once aserciones. La adquisición del código fuente y el cálculo son reproducibles; el ejemplo de función de esta guía permite verificar los mismos valores sin dependencias de interfaz.

Para pasar de una prueba geométrica a una garantía de exportación, el siguiente conjunto de pruebas sería útil:

- Utilizar un vídeo sintético con un rectángulo central y marcadores de color junto a las cuatro esquinas, sin material protegido de terceros.
- Importarlo en la demo o en una compilación fijada al mismo commit, comprobar las dimensiones declaradas y exportar los cuatro modos a 9:16.
- Inspeccionar las dimensiones y duración reales del fichero, y comparar un cuadro del comienzo, uno intermedio y otro del final con la geometría esperada.
- Mover el vídeo hacia los extremos de cada eje, comprobar qué ocurre en las regiones descubiertas y comparar con la vista previa.
- Repetir con una fuente cuyo ancho de presentación sea diferente del ancho codificado debido a la rotación.

El motor ya realiza una [validación posterior al procesamiento](https://github.com/OsmanJimenez/Ritvena/blob/c4ca1efbba1dd5f8d8c6108843205305156b97c5/src/app/engines/video/mediabunny.engine.ts#L1288-L1322), incluyendo la expectativa de vídeo, audio y duración. Una comprobación de geometría explícita del cuadro y correspondencia con la composición seleccionada añadiría una evidencia diferente. La validación de que un fichero se pueda abrir no equivale a comprobar que el objeto importante quedó dentro del recorte.

La decisión de encuadre más importante no está en el formato de salida por sí solo. Está en si el usuario quiere mantener la escena completa, recortarla o componer un fondo adicional, y en cómo esas decisiones se corresponden entre la vista previa y el fichero final. Una geometría pequeña, aislada y comprobable es un buen punto de partida para mantener esa relación al evolucionar el editor.
