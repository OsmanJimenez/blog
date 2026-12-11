Una gráfica puede seguir blanca aunque el panel que la rodea se vuelva oscuro. Es uno de los primeros casos que conviene probar en **Safari 27.3 beta**: el modo oscuro adaptativo modifica ciertos colores que dibuja WebKit, pero deja intacto el contenido de `<canvas>`. Si gestionas un sitio claro, esto crea una variante visual que no controlas del todo. La respuesta no es bloquearla en toda la web: primero comprueba qué partes ganan legibilidad y cuáles necesitan un tema propio o una excepción pequeña.

[WebKit anunció la función](https://webkit.org/blog/18541/) el 3 de noviembre de 2026. El [índice de Apple](https://developer.apple.com/documentation/safari-release-notes) identifica una versión de Safari 27.3 **beta** del 7 de diciembre (20626.1.29). Esa es una oportunidad para probar, no una fecha de estreno de la función ni un anuncio de disponibilidad estable.

## Qué hace Safari y qué sigue decidiendo el sitio

Antes de esta función, un sitio con un tema oscuro podía responder a la preferencia del sistema con `prefers-color-scheme` y comunicar al navegador sus esquemas compatibles con `color-scheme`. Un sitio sin esos estilos podía continuar claro aunque el dispositivo estuviera en oscuro. El modo adaptativo cubre parte de ese hueco: con apariencia oscura en el sistema y después de que el usuario active la opción, Safari puede presentar como oscura una página que detecta como clara.

No equivale a aplicar un filtro de inversión a toda la pantalla. Según WebKit, el motor transforma fondos, texto y gradientes según su papel; puede ajustar algunos SVG o logotipos sencillos, mientras conserva la mayoría de las imágenes. En ciertos casos desactiva efectos como máscaras o `mix-blend-mode` si la transformación produciría un resultado indeseado. Y si la página declara que admite ambos esquemas con `light dark`, Safari respeta esa declaración en vez de aplicar la adaptación. También puede dejar intacta una página que ya detecta como oscura.

Conviene separar tres decisiones que se confunden fácilmente:

- **`prefers-color-scheme`** expresa la preferencia de apariencia que utiliza el sitio para escoger estilos o recursos. No es un indicador de que Safari haya adaptado esa página.
- **`color-scheme`** indica qué esquemas soporta el documento o un elemento. Además de intervenir en la decisión de Safari, sirve al navegador para dibujar aspectos bajo su control, como controles de formulario nativos.
- **La adaptación de Safari** altera el resultado visual. No puedes usar `getComputedStyle()` para confirmar qué colores transformó: WebKit informa que JavaScript sigue recibiendo los valores CSS originales para no exponer esa preferencia.

Por eso un test puede comprobar que un componente tiene el CSS esperado y no detectar que un icono perdió contraste en la pantalla. Para esta función necesitas revisar lo que verdaderamente pintó el navegador.

## Si ya tienes modo oscuro, decláralo desde el inicio

No necesitas convertir los colores uno a uno para Safari si tu sistema de diseño ya tiene temas. Declara en el HTML que ambos existen y aplica tus estilos desde el primer renderizado. En un sitio que sigue la apariencia del sistema, el patrón mínimo es:

```html
<meta name="color-scheme" content="light dark">
```

```css
:root {
  color-scheme: light dark;
  --superficie: #fff;
  --texto: #24212b;
}

@media (prefers-color-scheme: dark) {
  :root {
    --superficie: #1c1a21;
    --texto: #f1eef5;
  }
}

body {
  background: var(--superficie);
  color: var(--texto);
}
```

La declaración no crea por sí sola el tema de tus tarjetas, ilustraciones ni estados de error. El CSS sigue teniendo que definirlos, y un sitio con un selector manual debe aplicar la elección del usuario a sus tokens y a los controles nativos, en vez de depender exclusivamente de la consulta de medios. [CSS Color Adjustment](https://www.w3.org/TR/css-color-adjust-1/#color-scheme-prop) documenta qué significa declarar un esquema. WebKit recomienda no esperar a inyectar esa información con JavaScript; además, hacerlo tarde facilita que el primer dibujo y el tema final se vean distintos.

## Cuándo usar `light only` y cuándo dejar que Safari adapte

Si el catálogo es principalmente texto, formularios sencillos y fotografías, conviene probarlo primero sin tocar CSS. Puede que el lector se beneficie de la adaptación y no haya nada que corregir. Reserva `light only` para una región cuyo fondo, texto y significado dependan de mantenerse juntos: una prueba de impresión, una vista previa documental o una leyenda que acompaña un gráfico diseñado para fondo blanco. WebKit indica que el soporte de `only` llegó en la segunda beta de Safari 27.3.

```css
.vista-previa-impresa {
  color-scheme: light only;
  background: #fff;
  color: #202020;
  border: 1px solid #767676;
}
```

El fondo y el texto explícitos importan: si un navegador ignora el valor o aplica el tema del sitio de otra forma, la vista previa no debería heredar texto blanco encima de una hoja blanca. Acota la excepción a la superficie que necesita el esquema claro. No la confundas con un atributo de impresión ni con un arreglo genérico de contraste. Si toda la página necesita mantenerse clara por una razón de producto, WebKit documenta el equivalente en el encabezado HTML: `<meta name="color-scheme" content="light only">`. No lo usaría en todo el sitio por un logotipo que se podría arreglar.

## Una prueba corta que encuentra fallos reales

En la beta, activa la apariencia oscura del sistema, visita una página clara y acepta la vista previa de Safari cuando aparezca. Haz primero una captura de referencia en un Safari estable o en la beta sin la adaptación activa. Después revisa la misma página con la adaptación y compara esas dos capturas usando el mismo contenido y tamaño de ventana. Si ya tienes un tema oscuro, añade una tercera toma donde el sitio lo aplique y declare. Así distingues una regresión de tu tema de una transformación del navegador.

1. **Empieza por un gráfico.** Pon un gráfico de datos con etiquetas HTML fuera del lienzo y mira si sus leyendas siguen siendo legibles y si los colores conservan su significado. Si necesitas un resultado consistente, decide si dibujar el gráfico con tus propios tokens o conservar claro el conjunto completo, no solo el lienzo.
2. **Revisa los estados, no solo la portada.** Abre un menú, provoca un error de validación y navega con el teclado. Comprueba que el foco se vea, que un error se entienda sin depender del rojo y que los iconos sigan distinguiéndose encima de su fondo. En una pantalla densa, prueba también texto secundario y elementos deshabilitados.
3. **Prueba rutas y recargas.** En una aplicación de una sola página, visita directamente una ruta con formulario o vista previa y vuelve a ella mediante navegación interna. Si ambas entradas muestran temas distintos, revisa cuándo se añaden la declaración y los estilos, antes de atribuir el resultado a Safari.
4. **Registra el entorno del fallo.** Guarda versión del navegador, ajuste de apariencia, ruta y dos capturas. El [anuncio de WebKit](https://webkit.org/blog/18541/#feedback) enlaza el canal de feedback si la diferencia parece venir de la beta. No intentes detectar la adaptación en producción para aplicar parches distintos a cada usuario.

La primera decisión no es «¿cómo evito que Safari toque mi sitio?». Es «¿qué parte de mi interfaz deja de comunicar lo mismo cuando cambia el fondo?». Si una página sigue clara y legible en lo importante, no necesita una excepción. Si un gráfico, una prueba de impresión o un formulario sí pierde información, corrige esa superficie y vuelve a probarla en el contexto real.
