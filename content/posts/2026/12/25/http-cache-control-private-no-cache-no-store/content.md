Una API autenticada devuelve la ficha del usuario conectado. El equipo quiere reducir las peticiones al servidor y le añade `Cache-Control: public, max-age=60`. La segunda petición devuelve una respuesta instantánea, pero es la ficha que solicitó otra persona hace unos segundos. Cambiar el tiempo a cinco segundos reduciría la ventana del problema, no lo resolvería. El error está en permitir que una representación privada se reutilice entre clientes, no en elegir una duración demasiado larga.

La distinción entre `private`, `no-cache` y `no-store` permite arreglar ese problema sin desactivar innecesariamente la caché del sitio completo. La primera directiva restringe quién puede conservar una respuesta; la segunda exige validarla antes de reutilizarla; la tercera impide almacenarla en las cachés HTTP. A continuación probaremos esas diferencias con una implementación real de las reglas de caché en Node.js, usando peticiones y respuestas ficticias, sin contactar ningún servicio. Veremos también por qué `Vary` resuelve la negociación de representaciones, pero no es un mecanismo de autorización.

## Dos decisiones distintas: conservar y reutilizar

Cuando hablamos de «la caché de una aplicación», en realidad podemos estar hablando de varios procesos independientes: el navegador, un proxy de la organización, un CDN frente a la API y quizás un service worker que implementa su propia estrategia. Las directivas de respuesta de HTTP se aplican a quienes implementan esa semántica; no son una orden universal de eliminación de datos en todos los componentes del sistema.

Una caché privada pertenece a un único usuario; una compartida puede entregar una misma copia a clientes distintos. Que un servidor se encuentre tras un CDN no significa automáticamente que todas sus respuestas se almacenen. Las políticas del servicio, la petición, el código de estado y los encabezados de respuesta influyen en la decisión. La [RFC 9111, sección 3](https://www.rfc-editor.org/rfc/rfc9111.html#section-3) especifica las condiciones de almacenamiento, y la sección 4 explica cuándo puede reutilizarse una copia.

Supongamos que todos los ejemplos de esta tabla corresponden a respuestas 200 de un GET, sin otras restricciones de almacenamiento. Una caché conforme puede decidir no guardar nada en absoluto: la tabla describe permisos, no garantías de que se producirán hits.

| Directiva de respuesta | ¿Puede guardarse en caché compartida? | ¿Puede guardarse en caché privada? | ¿Puede reutilizarse directamente? |
| --- | --- | --- | --- |
| `public, max-age=60` | Sí | Sí | Mientras esté fresca y coincida la representación |
| `private, max-age=60` | No | Sí | En la privada, mientras esté fresca |
| `no-cache` | Sí | Sí | No, exige validación exitosa |
| `private, no-cache` | No | Sí | No, exige validación |
| `no-store` | No | No | No a partir de esa respuesta |
| `public, max-age=0, s-maxage=60` | Sí | Sí | En la compartida durante la frescura; en la privada requiere comprobarla |

En esta guía utilizaremos las formas sin argumentos de `private` y `no-cache`. Hay variantes calificadas con nombres de campos de encabezados, descritas en la especificación, que no equivalen a prohibir el almacenamiento o reutilización de la respuesta completa. No las necesitas para expresar que el cuerpo de una ficha personal no debe salir del ámbito de su usuario.

Un caso particularmente confuso es `no-cache`. Una respuesta pública que lleva esta directiva podría almacenarse en un CDN o en el navegador, pero no debería satisfacer otra petición usando esa copia sin validación exitosa. Si tiene un identificador de versión consistente, el origen puede confirmar la versión existente sin reenviar todo el cuerpo. La guía sobre [ETag y respuestas 304](/posts/http-etag-304-cache-revalidacion/) explica ese intercambio; aquí interesa decidir de antemano si era apropiado conservar la respuesta y en qué clase de caché.

## Diseña la política a partir de la representación

Imagina una aplicación de librería con tres recursos. El catálogo contiene portada, título y estado de disponibilidad general. La ficha de cuenta contiene el nombre ficticio de un cliente y sus préstamos. Un tercer endpoint devuelve un código temporal que habilita la retirada de un pedido. No hay necesidad de aplicar la misma política a los tres.

Para el catálogo, un margen de sesenta segundos de antigüedad podría ser aceptable. La caché compartida ahorraría trabajo cuando llegan muchos visitantes a consultar los mismos datos. La palabra `public` hace explícita la posibilidad de compartirlos, pero antes de utilizarla revisa que tanto las respuestas exitosas como los encabezados asociados no contengan datos de sesión. Una respuesta accidentalmente pública con cuerpo personalizado es peor que una API lenta.

Para la ficha de cuenta, `private, no-cache` permite que el cliente conserve una representación y la revalide antes de usarla de nuevo. El servidor debe autenticar y autorizar también la petición condicional; no puede devolver 304 simplemente porque la etiqueta coincide si ya no tiene permiso de acceso. Si se acepta una ventana de datos antiguos y no hay información especialmente sensible, una frescura privada corta es una alternativa; debe ser una decisión explícita de producto. En cambio, si no se desea que el cuerpo se guarde en caché HTTP (por ejemplo, el código temporal), empieza por `no-store`.

No confundas esta última directiva con borrar el historial, limpiar IndexedDB, purgar una copia previamente distribuida o impedir que el usuario haga una captura de pantalla. Es una instrucción de almacenamiento HTTP, no una garantía absoluta de privacidad. Tampoco sustituye el cifrado en tránsito, la autorización del servidor ni las reglas de persistencia de la aplicación. Un service worker podría copiar indiscriminadamente una respuesta a Cache Storage si su programador no filtra qué conserva. Es una política distinta que requiere revisión.

## Laboratorio: la misma URL, dos usuarios

Usaremos `http-cache-semantics` 4.2.0 con Node.js 24.24.0. La biblioteca recibe los encabezados y determina si la respuesta se puede almacenar y si puede reutilizarse sin validación. Su [documentación oficial](https://github.com/kornelski/http-cache-semantics) distingue estas dos operaciones y permite seleccionar explícitamente el comportamiento compartido o privado.

Construiremos las peticiones como objetos y simularemos un almacenamiento en memoria de una sola entrada al final. No montaremos un CDN ni un navegador. Tampoco implementaremos aquí el protocolo de revalidación, la expiración mediante un reloj controlado o la agrupación de variantes múltiples. El objetivo es aislar decisiones que suelen mezclarse en una prueba integral de red.

En un directorio vacío:

```bash
npm init -y
npm install --save-exact http-cache-semantics@4.2.0
```

Guarda el siguiente archivo y ejecútalo con `node lab.cjs`. Todos los valores de sesión son marcadores inventados; el dominio `demo.invalid` nunca se contacta.


```js title="lab.cjs"
const CachePolicy = require("http-cache-semantics");
const assert = require("node:assert/strict");

const req = (cookie, lang = "es", more = {}) => ({
  method: "GET",
  url: "https://demo.invalid/ficha",
  headers: {
    host: "demo.invalid",
    cookie: "sesion=" + cookie,
    "accept-language": lang,
    ...more
  }
});
const a = req("A"), b = req("B");
const response = (directives, vary) => ({
  status: 200,
  headers: {
    date: new Date().toUTCString(),
    "cache-control": directives,
    ...(vary ? { vary } : {})
  }
});
const rows = [
  ["public, max-age=60", [true,true,true,true]],
  ["no-cache", [true,false,true,false]],
  ["no-store", [false,false,false,false]],
  ["private, max-age=60", [false,false,true,true]],
  ["private, no-cache", [false,false,true,false]],
  ["public, max-age=0, s-maxage=60", [true,true,true,false]]
];
for (const [directive, expected] of rows) {
  const values = [true, false].flatMap(shared => {
    const p = new CachePolicy(a, response(directive), { shared });
    return [p.storable(), p.satisfiesWithoutRevalidation(a)];
  });
  assert.deepEqual(values, expected);
  console.log(directive, values);
}

const plain = new CachePolicy(a, response("public, max-age=60"));
assert.equal(plain.satisfiesWithoutRevalidation(b), true);
const variant = new CachePolicy(
  a, response("public, max-age=60", "Accept-Language")
);
assert.equal(variant.satisfiesWithoutRevalidation(req("B")), true);
assert.equal(variant.satisfiesWithoutRevalidation(req("B", "en")), false);
const star = new CachePolicy(a, response("public, max-age=60", "*"));
assert.equal(star.satisfiesWithoutRevalidation(a), false);
const auth = req("A", "es", { authorization: "Bearer synthetic" });
assert.equal(new CachePolicy(auth, response("max-age=60")).storable(), false);

function run(directive) {
  let stored, calls = 0;
  const results = [a, b].map(request => {
    if (stored?.policy.satisfiesWithoutRevalidation(request)) {
      return stored.body;
    }
    calls++;
    const body = request.headers.cookie; // marcador ficticio del origen
    const policy = new CachePolicy(request, response(directive));
    stored = policy.storable() ? { policy, body } : undefined;
    return body;
  });
  return { results, calls };
}
assert.deepEqual(run("public, max-age=60"),
  { results: ["sesion=A", "sesion=A"], calls: 1 });
assert.deepEqual(run("private, max-age=60"),
  { results: ["sesion=A", "sesion=B"], calls: 2 });
assert.deepEqual(run("no-store"),
  { results: ["sesion=A", "sesion=B"], calls: 2 });
console.log("14 comprobaciones correctas");
```

### Resultados observados

Las catorce comprobaciones ejecutadas pasaron. Las primeras seis comparan dos decisiones de la biblioteca para cada tipo de caché. La primera pareja de valores corresponde a la caché compartida y la segunda, a la privada. El primer valor de cada pareja responde si puede almacenarse y el segundo si puede servirse directamente para la misma petición.

| Política | Compartida: guardar / reutilizar | Privada: guardar / reutilizar |
| --- | --- | --- |
| public, max-age=60 | Sí / Sí | Sí / Sí |
| no-cache | Sí / No | Sí / No |
| no-store | No / No | No / No |
| private, max-age=60 | No / No | Sí / Sí |
| private, no-cache | No / No | Sí / No |
| public, max-age=0, s-maxage=60 | Sí / Sí | Sí / No |

Luego se verificaron cinco situaciones relacionadas con identidad y selección de representación: cambiar la cookie no evita un hit público; añadir una variante por idioma tampoco evita reutilizar entre clientes con el mismo idioma; cambiar el idioma sí impide la reutilización directa; el comodín de `Vary` no coincide directamente, y la petición con encabezado de autorización no permite el almacenamiento compartido únicamente por especificar `max-age=60`.

Finalmente, la pequeña simulación de almacenamiento guarda el primer cuerpo cuando la política lo permite. Con la respuesta pública, A recibe A y B recibe A, con una sola llamada simulada al origen. Con la política privada o `no-store`, cada persona recibe su propia ficha y se producen dos llamadas. No son estadísticas de latencia, tasas de hit de un CDN ni conclusiones sobre la implementación de todos los navegadores. Son resultados de un caso controlado, reproducible en la versión probada.

La opción `shared: false` utilizada en esta prueba representa la perspectiva de una caché de un solo usuario. No convierte automáticamente una estructura de datos usada por varios usuarios en una caché privada. Si compartes ese almacenamiento sin aislamiento, tu propia aplicación puede reproducir el mismo problema. Por eso el simulador de dos usuarios utiliza solamente la modalidad compartida.

## Vary: selecciona el contenido correcto, no al usuario autorizado

La [sección 12.5.5 de RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-12.5.5) define cómo el encabezado `Vary` describe las partes de una petición que influyeron en la selección de una representación. Por ejemplo, el catálogo puede devolver títulos en español o inglés según `Accept-Language`. Si ambos usan la misma URL y el contenido difiere, un caché debe tener en cuenta el valor de ese encabezado al seleccionar una copia.

```http
Cache-Control: public, max-age=60
Vary: Accept-Language
```

Esto no declara la respuesta privada. Si dos visitantes solicitan la misma variante de idioma, siguen siendo candidatos a compartirla. Incluso cuando un encabezado como Cookie participe en la selección, no se convierte por ello en una comprobación de permisos. Podrías acumular miles de representaciones distintas por cookies de analítica, preferencias y sesiones, reduciendo drásticamente la proporción de respuestas reutilizables. El día que un proxy normalice o elimine un encabezado de una manera no prevista, la clave de almacenamiento puede no distinguir aquello que el origen distingue.

En un recurso público verdaderamente localizado hay otra opción: emplear rutas explícitas, por ejemplo `/es/catalogo` y `/en/catalogo`. La URL forma parte de la selección normal de caché y deja más visible la diferencia de contenidos al depurar. La contrapartida es que introduces una política de URL coherente para navegación, enlaces y redirecciones. No debes añadir también `Vary: Accept-Language` si el idioma ya se determina solo por la ruta: crearía diferencias de caché sin diferencias de contenido.

El encabezado `Vary: *` tampoco significa que el recurso sea secreto o que deba descartarse. Describe que hay factores de selección que no pueden representarse adecuadamente enumerando campos de la petición. En virtud de las reglas de selección, no coincide directamente para reutilización. Si tu intención es prohibir que quede una copia HTTP, exprésala con `no-store`, en lugar de intentar imitarla mediante este comodín.

## No confíes la separación al encabezado Authorization

Para peticiones con `Authorization`, las cachés compartidas tienen restricciones adicionales de reutilización, descritas en la [sección 3.2 de RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html#section-3.2). No basta con un tiempo explícito de frescura; entre las excepciones que permiten almacenar y reutilizar respuestas autenticadas bajo condiciones aplicables figuran directivas como `public`, `s-maxage` y `must-revalidate`. La prueba confirma el caso simple sin esas excepciones.

La sesión por cookie no se beneficia automáticamente de esa misma regla. La respuesta de la ficha debe comunicar su política aunque la aplicación utilice cookies en vez de tokens de autorización. Igualmente, no basta con confiar en que el CDN actual evita cachear los endpoints con sesiones: una migración de proveedor, una regla de caché para todos los GET o una excepción para una ruta pueden alterar los resultados.

Una forma de controlar el riesgo es separar accesos públicos de los personalizados por ruta y revisar la política de respuesta de cada uno. Por ejemplo:

| Ruta | Política inicial | Motivo |
| --- | --- | --- |
| `/api/catalogo` | public, max-age=30 | Representación pública con antigüedad tolerada |
| `/api/me/prestamos` | private, no-cache | Cuenta individual que puede revalidarse |
| `/api/me/codigo-retiro` | no-store | No guardar el código temporal |
| `/assets/logo.72c8.png` | public, max-age=31536000 | Archivo versionado por URL |

Una política de un año solo es razonable para el último recurso si jamás cambias los bytes manteniendo el mismo nombre y el despliegue referencia la nueva URL de forma coordinada. No extiendas esa directiva al documento HTML que apunta a los archivos o al catálogo mutable por comodidad.

## Valida el comportamiento después del despliegue

El laboratorio comprueba la lógica en una biblioteca. Una prueba de aceptación de tu entorno real debería detectar encabezados reescritos, almacenamiento previo, respuestas de sesión y reglas especiales del CDN. Puedes diseñar un ensayo con dos identidades artificiales en un ambiente aislado, evitando información de usuarios reales y dejando la caché vacía al inicio. Cada cuenta debe tener un marcador distinto y determinista.

1. Solicita el endpoint público con las mismas condiciones dos veces y registra respuesta, origen de la copia y versión. Confirma que la reutilización ocurre solo en la ventana permitida y no exige identidad.
2. Solicita la ficha personalizada como A y luego con una sesión B independiente, sin cambiar la URL ni el idioma. B debe recibir B. Repite en orden inverso para evitar que el ensayo dependa de quién calentó la caché.
3. Cambia el dato de prueba de A y realiza una nueva petición normal. Comprueba si la política exige validación inmediata o admite una copia fresca. Si revocas permisos, verifica el resultado en la petición de revalidación.
4. En dos clientes con distinta preferencia de idioma, consulta el recurso negociado. Las representaciones deben coincidir con las preferencias efectivas, no con la primera petición que llegó.
5. Comprueba los encabezados procedentes del borde y compáralos con el origen. Inspecciona también el almacenamiento implementado por el service worker si existe. Son capas distintas.

```bash
curl -sS -D catalogo.headers -o catalogo.json \
  -H 'Accept-Language: es' https://staging.example/api/catalogo
curl -sS -D ficha-a.headers -o ficha-a.json \
  -H 'Cookie: sesion=PRUEBA_A' https://staging.example/api/me/prestamos
curl -sS -D ficha-b.headers -o ficha-b.json \
  -H 'Cookie: sesion=PRUEBA_B' https://staging.example/api/me/prestamos
```

Estas órdenes son una propuesta para adaptar a tu entorno; no se ejecutaron. Usa sesiones temporales válidas del ambiente de pruebas, nunca subas estos archivos a un repositorio y no utilices credenciales reales en el historial del terminal. Curl no mantiene por defecto una caché HTTP local equivalente a la del navegador. Sirve para observar el camino compartido, no para concluir cómo una caché de navegador conserva respuestas tras cerrar sesión.

No marques «desactivar caché» en las herramientas de desarrollo durante las comprobaciones de reutilización normal: estarías cambiando precisamente el comportamiento que quieres validar. Observa `Age` cuando lo haya, el estado y los encabezados de diagnóstico específicos del intermediario. Si puedes medir solicitudes al origen en ese entorno, compara también el contador obtenido. Un encabezado aislado no demuestra que todos los clientes tengan acceso correcto.

Si una ficha privada ya se almacenó por error bajo una política pública, corregir el origen no garantiza que los intermediarios consulten inmediatamente la nueva versión. Evalúa purgar el recurso afectado, invalidar rutas o variantes pertinentes, identificar qué otros mecanismos conservan copias y gestionar el posible incidente según los datos implicados. Mide nuevamente con cuentas independientes. El resultado que buscas no es una caché universalmente vacía, sino esta combinación: los datos públicos se reutilizan dentro del margen aceptable, cada ficha individual se conserva únicamente donde está permitido y el contenido que no debe guardarse jamás ingresa a una caché HTTP conforme bajo la política corregida.

## Fuentes primarias

- [RFC 9111: almacenamiento, reutilización y directivas HTTP](https://www.rfc-editor.org/rfc/rfc9111.html).
- [RFC 9110: semántica de HTTP y selección de representaciones](https://www.rfc-editor.org/rfc/rfc9110.html).
- [http-cache-semantics: API de políticas de caché](https://github.com/kornelski/http-cache-semantics).
