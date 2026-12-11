Imagina un mapa turístico que añade una vista para comparar la superficie de varias reservas naturales. Para buscar una entrada o seguir una ruta, el mapa base habitual funciona bien. Pero si la nueva pantalla pregunta «¿qué reserva ocupa más?», las manchas no deberían dar una respuesta distinta de las cifras. En Web Mercator pueden hacerlo: a latitudes altas, una superficie igual ocupa más espacio en el mapa.

La solución no es cambiar toda la aplicación de proyección. Primero separa tres responsabilidades: las coordenadas originales de las reservas, el método que calcula sus hectáreas y la proyección con la que el público compara las formas. Puedes mantener una vista de navegación y añadir una de comparación sin duplicar la fuente de datos.

## Por qué Web Mercator agranda tanto las áreas lejos del ecuador

[PROJ documenta Web Mercator](https://proj.org/en/stable/operations/projections/webmerc.html) como una variante de Mercator que aplica un cálculo esférico y usa el semieje mayor de WGS 84 como radio para la definición habitual. **EPSG:3857** es un sistema proyectado: el resultado se expresa en metros sobre ese plano, no en metros que puedes leer como distancia real a cualquier latitud. Tener coordenadas en metros y poder medir con ellas son dos afirmaciones distintas.

En la esfera de referencia se puede ver el problema con dos fórmulas. Para una longitud `λ`, latitud `φ` y radio `R`, en radianes, la coordenada horizontal es `x = Rλ`; la vertical es `y = R·asinh(tan φ)`. En el terreno esférico, un grado de longitud representa menos distancia hacia los polos: el paralelo es más corto. En el mapa, ese grado recibe el mismo ancho a cualquier latitud. La derivada de la segunda fórmula amplía también la dirección norte-sur. Alrededor de un punto, cada escala lineal crece como `1/cos φ`; la escala de área crece como `1/cos² φ`. Es una deducción para la esfera y para regiones pequeñas alrededor de la latitud dada, no una regla exacta para corregir cualquier polígono WGS 84.

| Latitud central | Escala aproximada de área en el modelo esférico |
| --- | ---: |
| 0° | 1,00× |
| 30° | 1,33× |
| 45° | 2,00× |
| 60° | 4,00× |
| 75° | 14,93× |

De ahí sale una paradoja de diseño: una superficie real de 100 km² cerca del ecuador y otra de 50 km² cerca de 60° pueden verse en orden inverso. En el modelo local, sus huellas en el plano serían aproximadamente 100 y 200 km² proyectados. El contraste aparece aun si renderizas las dos capas de forma impecable y las etiquetas de hectáreas son correctas.

La proyección tampoco llega de manera finita a los polos. En esquemas de teselas globales, el límite común queda cerca de 85,0511° al norte y al sur porque se toma un mundo proyectado cuadrado. El [estándar OGC de conjuntos de matrices de teselas](https://docs.ogc.org/is/17-083r4/17-083r4.html) define ese esquema como WebMercatorQuad. No confundas ese borde de la cuadrícula con la extensión real de los datos: si estás cartografiando territorios polares, elegir una vista diferente forma parte del problema, no es un ajuste estético.

### Cómo leer los círculos del mapa

Cada marca de la figura representa la misma escala de partida sobre la Tierra. Las marcas que aparecen más grandes hacia el norte y hacia el sur ilustran cómo una Mercator clásica magnifica el área al alejarse del ecuador. Son indicadores visuales: no uses su diámetro en píxeles para reconstruir el factor exacto de EPSG:3857 ni para medir fronteras reales.

![Mapa mundial en Mercator con círculos rojos de la misma escala original que aparecen más grandes hacia latitudes altas](https://thumb.wikimedia.org/wikipedia/commons/thumb/0/02/Mercator_with_Tissot%27s_Indicatrices_of_Distortion.svg/960px-Mercator_with_Tissot%27s_Indicatrices_of_Distortion.svg.png)

> Figura técnica: [Mercator with Tissot’s Indicatrices of Distortion](https://commons.wikimedia.org/wiki/File:Mercator_with_Tissot%27s_Indicatrices_of_Distortion.svg), Justin Kunimune, Wikimedia Commons. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Vista previa del archivo, sin modificaciones de contenido.

## Qué proyección elegir según la pregunta

Para un **mapa mundial de comparación**, empezaría con [Equal Earth](https://proj.org/en/stable/operations/projections/eqearth.html). Fue diseñada para representar el mundo conservando el tamaño relativo de las áreas. No conserva al mismo tiempo las formas, los ángulos y las distancias. Es una buena renuncia cuando la tarea consiste en comparar cuánto ocupa cada región; no necesariamente cuando quieres que una calle se parezca lo más posible al mapa que la gente usa para orientarse.

Si la comparación es **regional**, evalúa una proyección equivalente con un centro y parámetros acordes al área de estudio. [Lambert azimutal equivalente](https://proj.org/en/stable/operations/projections/laea.html) es una candidata para una región que puedas centrar razonablemente. Para una región que se extiende mucho de este a oeste, [Albers equivalente](https://proj.org/en/stable/operations/projections/aea.html) también merece evaluación. No fijaría parámetros solo por el nombre de la proyección: revisa la extensión de los datos, el datum y qué partes del mapa quedan más deformadas. Si una institución ya publica un sistema de referencia oficial para ese análisis, úsalo como punto de partida y verifica su área de uso.

Para **navegar o enseñar un itinerario urbano**, conservaría Web Mercator cuando es la base disponible y resulta familiar. Para **mostrar un dato verificable**, como «1.240 hectáreas», usaría un cálculo separado y lo rotularía con su fuente, método y fecha. Un mapa equivalente permite comparar proporciones en la pantalla; no corrige geometrías desactualizadas, fronteras generalizadas ni desacuerdos sobre qué superficie se cuenta.

## Laboratorio: comprueba el factor sin una biblioteca cartográfica

El siguiente ejemplo se puede ejecutar en la consola del navegador o con Node, sin dependencias. En vez de comparar dos países, define celdas sintéticas estrechas delimitadas por meridianos y paralelos: un ancho y alto de 0,1° en torno a la latitud elegida. El área en la esfera se obtiene integrando la franja entre los dos paralelos; el área de la proyección se obtiene multiplicando las dimensiones del rectángulo en el plano. Eso permite comparar dos cálculos independientes del mismo objeto.

No son polígonos con bordes geodésicos: los paralelos fuera del ecuador no lo son. Tampoco son celdas de igual área real: al mover el mismo ancho angular a otro paralelo, cambia su ancho físico. Aquí importa el cociente entre el área proyectada y el área original de **cada** celda, no comparar sus áreas brutas entre sí.

```js
const R = 6378137;
const rad = d => d * Math.PI / 180;

function mercator(longitude, latitude) {
  return [
    R * rad(longitude),
    R * Math.asinh(Math.tan(rad(latitude)))
  ];
}

function check(latitude) {
  const west = -0.05, east = 0.05;
  const south = latitude - 0.05, north = latitude + 0.05;
  const [x0, y0] = mercator(west, south);
  const [x1, y1] = mercator(east, north);
  const projected = (x1 - x0) * (y1 - y0);
  const spherical = R ** 2 * rad(east - west) *
    (Math.sin(rad(north)) - Math.sin(rad(south)));

  const ratio = projected / spherical;
  const atCenter = 1 / Math.cos(rad(latitude)) ** 2;
  if (Math.abs(ratio / atCenter - 1) >= 0.00001) {
    throw new Error("La aproximación local se sale de la tolerancia");
  }
  return { latitude, ratio, atCenter };
}

console.table([0, 30, 45, 60, 75].map(check));
```

Ejecuté la comprobación numérica con esas cinco latitudes. Las cinco cumplieron la tolerancia de error relativo de `0,00001`; a 60° el cociente de la celda resultó aproximadamente `4,000004`, frente a `4` en el centro. La pequeña diferencia aparece porque una celda finita incluye latitudes ligeramente distintas. Verifica también el signo cambiando 60° por −60°: el factor local es simétrico por construcción. Este laboratorio no verifica un mapa desplegado, un cálculo elipsoidal ni un proveedor de teselas.

Si quieres romper a propósito el supuesto del ejemplo, amplía la ventana a decenas de grados. El cociente deja de estar bien representado por el factor en el centro. Por eso no tomaría un área calculada en EPSG:3857 y la dividiría por `1/cos² φ` con la latitud del centroide para publicar el valor de un país. Un centroide resume dónde está la figura; no reemplaza la distribución de sus latitudes, ni decide cuándo deshacer una geometría que cruza el antimeridiano.

## Cómo llevarlo a un mapa real

**Mantén los datos originales.** Si recibes GeoJSON conforme a [RFC 7946](https://www.rfc-editor.org/rfc/rfc7946), conserva el orden longitud–latitud. No guardes números de EPSG:3857 dentro de un GeoJSON estándar y esperes que un consumidor los reconozca como grados. Puedes enriquecer cada entidad con un área calculada en metros cuadrados y con metadatos del método, sin cambiar la geometría de intercambio. Define también cuándo se recalcula ese campo si hay otra revisión de la frontera.

**Separa medición de dibujo.** Cuando el dominio pide áreas elipsoidales y los bordes se modelan como geodésicas, usa una rutina geodésica explícita, como las que explica la [documentación de PROJ](https://proj.org/en/stable/geodesic.html). Otra opción es proyectar la geometría a un sistema equivalente adecuado y calcular el área plana allí. En los dos casos hay que saber qué significan los segmentos originales. Una línea con dos puntos separados cientos de kilómetros no necesariamente describe el borde deseado al proyectar solo sus extremos. Densifica según el modelo de borde que declaraste, si la precisión objetivo lo exige. Tampoco midas sobre la línea simplificada para el zoom actual si la cifra debe mantenerse estable.

**Decide qué capa se puede reproyectar.** Con geometrías vectoriales controladas por la aplicación, puedes probar una vista equivalente, reproyectar los vértices y ajustar el encuadre. Una tesela raster ya trae píxeles dibujados en otra cuadrícula. No basta con cambiar `EPSG:3857` por otro código en una opción y esperar que las etiquetas, teselas y límites coincidan. [OpenLayers documenta la reproyección raster del cliente](https://openlayers.org/doc/tutorials/raster-reprojection.html), que tiene sus propias consideraciones de cuadrícula, bordes y muestreo. Para una primera vista temática mundial, preferiría un fondo vectorial sencillo preparado para esa vista y conservaría las teselas de navegación solo en la pantalla que las necesita.

### Lista de comprobación para evaluar la vista

1. **Geometrías sintéticas de área conocida.** Usa dos polígonos con áreas geodésicas de referencia muy similares, uno cerca del ecuador y otro a latitud alta, construidos con un método independiente. En una vista equivalente, su relación de áreas proyectadas debe aproximarse a la esperada dentro de la tolerancia que fijes. Mide sobre la geometría proyectada, con un mismo zoom y sin contar el grosor de los bordes o el antialiasing. Después revisa también el resultado visual.
2. **Huecos e islas.** Añade un lago interior o un enclave, así como una región dividida en varias islas. Verifica que el cálculo reste el área del hueco y agregue las piezas que correspondan. Una etiqueta correcta en una geometría simple dice poco sobre un multipolígono.
3. **Antimeridiano.** Prueba una geometría pequeña entre 179° E y 179° O. Un envolvente que ocupa casi todo el mapa puede revelar que trataste el borde como si recorriera 358° en vez de cruzar la línea internacional de cambio de fecha. [RFC 7946 recomienda cortar las geometrías que cruzan el antimeridiano](https://www.rfc-editor.org/rfc/rfc7946#section-3.1.9) para mejorar la interoperabilidad.
4. **Coordenadas y proyección equivocadas.** Usa primero un punto asimétrico de posición conocida, por ejemplo `[-74, 4]`. Si lo cargas como latitud–longitud aparecerá en otro hemisferio; un punto de prueba cerca de `[0, 0]` puede ocultar el error. Verifica también que un número en metros del plano nunca llegue sin transformar como si fuera un grado.
5. **Comparación entre zooms y vistas.** Abre la misma ficha desde la vista urbana y la temática. La cifra de hectáreas tiene que ser igual. Si cambia al hacer zoom, el cálculo depende de la representación en vez de los datos. Si la comparación exige exactitud, acompaña el mapa con los valores o una tabla ordenable; el área visual sirve para explorar, no para estimar diferencias pequeñas a ojo.

Acordaría la tolerancia antes de revisar el primer mapa. Un producto divulgativo puede permitir un margen mayor que un análisis que respalda decisiones sobre predios. Para el segundo no basta con subir la cantidad de decimales: necesitas calidad de la fuente, una definición de los bordes y un sistema de referencia elegido para la zona. Si en las pruebas usas datos públicos de distintas fechas o escalas, separa diferencias de fuente de diferencias de proyección.

Hay otra decisión editorial: muestra qué cambió al pasar de navegación a comparación. Una leyenda breve como «Vista equivalente: las superficies son comparables; las formas y distancias pueden cambiar» hace explícito qué puede deducir quien lee. Si acompañas el mapa con una tabla, aclara qué significa «superficie»: total, terrestre, protegida, o del polígono efectivamente incluido en esa edición. Dos mapas equivalentes aún pueden discrepar si responden preguntas distintas.

En una primera versión haría dos cosas: conservar la base conocida para orientarse y ofrecer, para la pregunta de superficie, una capa temática equivalente con las hectáreas obtenidas del mismo proceso de medición. Luego probaría la pareja de polígonos sintéticos antes de ajustar colores, estilos o teselas. Si la forma grande en pantalla sigue contradiciendo la cifra, lo primero que revisaría no es el diseño, sino qué proyección dibuja esa capa y de dónde salió su área.
