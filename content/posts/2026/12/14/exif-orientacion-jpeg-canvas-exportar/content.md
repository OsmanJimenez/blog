Si una foto del móvil se ve derecha en la vista previa pero queda girada después de convertirla, **comprueba en qué paso se aplicó la orientación EXIF**. Un JPEG puede guardar píxeles horizontales y una instrucción que pide mostrarlos verticalmente. El objetivo de una exportación normalizada es que los píxeles queden en la orientación visual correcta, sin depender de que el próximo visor interprete la misma etiqueta. Aplicar en el canvas otra rotación después de que el decodificador ya corrigió la imagen produce el error opuesto: una foto girada dos veces.

Generamos un JPEG sintético de 120 × 80 con orientación EXIF 6 y cuatro colores diferentes en las esquinas. En Chromium 158.0.8127.0, `createImageBitmap(..., { imageOrientation: 'from-image' })` entregó 80 × 120 y las esquinas cambiaron de lugar como corresponde a la rotación. Dibujamos el bitmap en canvas, exportamos PNG y volvimos a decodificar: siguió midiendo 80 × 120. En ese mismo Chromium, la variante `none` producía la misma orientación para ese JPEG, así que no la usaríamos como prueba de que el decodificador devuelve los píxeles originales. El IDL actual del [estándar HTML](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html) enumera `from-image` y `flipY`; no tomes la aceptación de `none` como garantía de portabilidad. No se verificó Safari, Firefox ni un motor de conversión externo.

## Dibuja desde el origen correcto

La posición visual puede venir de tres sitios: los píxeles almacenados en el JPEG, la etiqueta EXIF interpretada por el decodificador o una transformación aplicada para mostrar la vista previa. Un elemento `img` puede verse bien sin que tu otro motor de exportación use la misma política. Y un `transform: rotate(...)` de CSS gira la presentación del elemento, no el archivo que más tarde serializa un canvas.

La ruta que prefiero para normalizar exportaciones locales es un contrato pequeño: **un decodificador aplica la orientación una vez; preview y exportación derivan de ese resultado**. El bitmap orientado dicta tanto el ancho como el alto del canvas. Si además el usuario gira la imagen, esa es una edición posterior a la normalización inicial, no otra aplicación de EXIF. Registra las ediciones sobre coordenadas de la imagen ya orientada. Así un recorte de la esquina superior izquierda se refiere a lo que la persona ve.

~~~js
async function normalizeToPng(file) {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image'
  });

  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D no disponible');
    context.drawImage(bitmap, 0, 0);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(value => {
        if (value) resolve(value);
        else reject(new Error('No se pudo exportar la imagen'));
      }, 'image/png');
    });
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}
~~~

El objetivo del ejemplo es normalizar la orientación, no preservar todos los metadatos del original ni garantizar que cada PNG salga más liviano. Si conservas metadatos deliberadamente en otra etapa, verifica que no vuelves a insertar la orientación anterior después de hornear los píxeles. Si en cambio quieres quitar ubicación o datos de cámara, no lo prometas solo porque usas un canvas: valida el formato de salida y todo el camino por el que el archivo puede volver a recibir metadatos. La política de exportación tiene que ser explícita.

## Haz un archivo que permita detectar giros y espejos

Para reproducir la prueba, genera una imagen en lugar de depender de una foto privada. Las cuatro zonas del ejemplo no son adornos: distinguen orientación, espejo y recorte. Un círculo centrado se vería igual bajo varias transformaciones y no detectaría la regresión.

~~~python
from PIL import Image, ImageDraw

image = Image.new("RGB", (120, 80), "#e9e6dc")
draw = ImageDraw.Draw(image)
draw.rectangle((0, 0, 43, 29), fill="red")
draw.rectangle((76, 0, 119, 29), fill="green")
draw.rectangle((0, 50, 43, 79), fill="blue")
draw.rectangle((76, 50, 119, 79), fill="#eeee00")
exif = Image.Exif()
exif[274] = 6
image.save("fixture-orientation-6.jpg", exif=exif, quality=95)
~~~

Al normalizar el archivo, esperamos azul arriba a la izquierda, rojo arriba a la derecha, amarillo abajo a la izquierda y verde abajo a la derecha. Comprueba cada zona algunos píxeles hacia adentro para evitar que la interpolación o compresión en el borde altere la lectura. JPEG puede cambiar valores de color de forma pequeña aun cuando el resultado sea correcto; en la prueba clasificamos el color dominante y comprobamos las dimensiones como aserciones separadas. Finalmente volvimos a abrir el PNG para verificar su tamaño. Para un flujo crítico conviene comparar también las cuatro esquinas después de reabrir y validar un fixture con espejo además de las rotaciones.

Agrega una imagen sin EXIF, una con etiqueta 1 y una con reflejo. Los casos 5 y 7 combinan espejo y rotación: un algoritmo que solo intercambia alto y ancho puede pasar la etiqueta 6 y fallar indistinguiblemente en esos casos. Si tu producto acepta entradas desde varios motores, ejecuta la misma suite para cada uno y registra cuál fue el que interpretó la orientación. Comparar el log de dimensiones entre preview y exportación permite localizar la primera frontera que se desvió de lo que se muestra.

## Alinea coordenadas de recorte y exportación

Si la interfaz muestra un preview en miniatura, traduce el rectángulo de recorte desde sus coordenadas a píxeles del bitmap orientado. Con `object-fit: contain` puede haber márgenes a los lados o arriba y abajo. Resta esos márgenes antes de escalar; de otro modo el recorte se desplaza aunque el tamaño final sea correcto. Un caso con un rectángulo cerca de una esquina de la miniatura descubre el problema con más facilidad que un recorte centrado en una imagen cuadrada. Para una previsualización que además soporta zoom y desplazamiento, conserva la transformación que permite volver de la pantalla al bitmap y compruébala en cada estado.

No intentes arreglarlo ajustando solo el ancho y el alto de salida. Intercambiar dimensiones sin mover píxeles puede estirar la foto; obtener el recorte correcto del bitmap equivocado sigue devolviendo otra esquina. Divide las comprobaciones en tres: posición de esquinas al decodificar, ubicación de un recorte pequeño a partir de la vista previa y posición de esquinas al reabrir el archivo. La primera frontera donde se desvía el resultado dice si necesitas cambiar el decodificador, el mapeo de coordenadas o el encoder.

En un lote, registra dimensiones visuales, formato de entrada y motor que procesó cada caso en las pruebas, no contenido privado ni rutas de fotos reales. Si recibes un fallo de quien usa otro navegador, pide que reproduzca con el mismo JPEG sintético antes de diagnosticar a partir de la cámara. Así puedes comparar una diferencia de comportamiento real sin pedir una foto personal ni asumir que todo archivo de una marca tiene el mismo EXIF.

## Elige entre preservar el original y normalizar una copia

Para una herramienta que solo guarda o archiva fotos, el mejor resultado puede ser devolver el archivo original sin recodificarlo, conservando su metadata de forma intencionada. Para una herramienta que redimensiona o convierte a PNG, normalmente conviene normalizar la copia para que el nuevo archivo no dependa de un visor particular. Si de verdad necesitas reproducir exactamente los píxeles sin orientar, cambia el contrato: elige y prueba un decodificador que exponga ese modo en los navegadores objetivo. El laboratorio no demostró que se pueda forzar con `none` en el Chromium probado.

Considera también la memoria. Las dimensiones codificadas y las visuales intercambian ejes en algunas orientaciones, pero el número de píxeles sigue siendo el mismo. Abre una imagen a la vez si preparas un lote, libera el `ImageBitmap` y no guardes copias grandes de los mismos píxeles para cada miniatura. Para imágenes excesivas, define un límite de dimensiones y ofrece un resultado comprensible en lugar de dejar que el navegador se quede sin memoria. El [análisis de archivos locales en navegador](/posts/procesar-pdf-imagenes-videos-navegador-limites/) explica el otro lado de la decisión: no subir el original evita transferencias, pero no elimina el costo de decodificarlo.

La comprobación final no es «en mi pantalla quedó derecha». Es que la vista previa concuerda con el archivo reabierto, las esquinas caen en los lugares previstos y la política de metadatos no vuelve a introducir la instrucción que querías neutralizar. Si un visor nuevo no pasa la misma prueba, el fixture te deja investigar una diferencia concreta sin reconstruir toda la herramienta.
