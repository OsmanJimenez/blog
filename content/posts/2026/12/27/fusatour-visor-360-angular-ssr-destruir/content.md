Poder girar la cámara de una fotografía panorámica en una web turística resulta natural cuando se visita el lugar desde el teléfono. Para el servidor que prepara el HTML, en cambio, no existe esa cámara ni el contexto gráfico que utilizará el navegador. Si la biblioteca de visualización accede a objetos del navegador al cargar el módulo o intenta crear un lienzo durante el prerender, una página que podría mostrar perfectamente el texto del destino puede terminar sin compilar. Y si el viajero cambia de página mientras se descarga esa biblioteca, hay un segundo riesgo: iniciar el visor cuando su contenedor ya no existe.

[FusaTour 2.0](https://fusatour.osmanjimenez.dev/) ofrece un caso de ingeniería útil para resolver ambos problemas. Es una aplicación estática de Angular que separa una vista previa panorámica del visor interactivo. La clase del visor importa sus dependencias gráficas de forma dinámica, comprueba la plataforma, espera a que exista su contenedor y registra la destrucción de la instancia. Estas son responsabilidades diferentes. Proteger solo una de ellas no garantiza las otras.

:::note
**Qué se comprobó.** Se revisó el código público de FusaTour en el commit `d37cbfa4f730ceec0bc288bfa3a427787eaba86a`. El 27 de diciembre de 2026 la página pública respondió HTTP 200 y el HTML descargado contenía el marcador de vista previa `immersive-preview`. Se ejecutaron 24 comprobaciones en Node.js 24.24.0 y TypeScript 5.9.3 sobre la clase publicada, con dobles de Angular y del visor. El laboratorio verifica las llamadas y el ciclo de vida bajo secuencias controladas, no una sesión WebGL, mediciones de memoria de GPU, hidratación real ni permisos de giroscopio. No se modificó el proyecto.
:::

## Una página informativa no necesita dibujar un panorama en el servidor

Una foto equirectangular representa 360 grados horizontales y 180 verticales en un rectángulo. El visor permite girar y ampliar la perspectiva desde el centro de la esfera; el contenido descriptivo, en cambio, puede entregarse como HTML construido durante el despliegue.

Separar contenido y experiencia distingue tres estados: una vista previa que comunica el destino, un visor cargando una textura y un visor listo para interactuar. Si este falla, el texto y la representación estática pueden seguir disponibles.

La arquitectura pública de FusaTour ya tiene rutas y datos locales, una decisión analizada en el artículo sobre [el catálogo turístico con JSON y Angular](/posts/fusatour-catalogo-turistico-json-angular/). Aquí interesa otro nivel del problema: cómo mantener la frontera entre el HTML y una biblioteca que posee recursos gráficos, incluso cuando la ruta cambia antes de terminar una operación asíncrona.

El [template de inicio, anclado al mismo commit](https://github.com/OsmanJimenez/FusaTour_2.0/blob/d37cbfa4f730ceec0bc288bfa3a427787eaba86a/src/app/home/home.page.html), dispone del contenido de la sección inmersiva, sus botones de selección y la vista seleccionada. Cuando se ejecuta en el navegador incluye el componente panorámico; en la otra plataforma representa una vista previa con un nombre accesible y la imagen de fondo. Por su parte, la clase de inicio utiliza `isPlatformBrowser` y conserva el identificador de la vista elegida. En la descarga HTTP observada aparecía la vista previa, lo que confirma que no hacía falta ejecutar el visor para obtener esa parte del HTML. No demuestra que el sitio desplegado corresponda exactamente al mismo commit ni que todos los dispositivos reproduzcan correctamente los panoramas.

## La diferencia entre importar el módulo y construir el visor

Es tentador escribir una importación estática y después rodear el constructor con una condición. Eso controla el constructor, pero la ejecución de módulos importados no comienza en la línea donde se instancia la clase. Dependiendo de cómo esté implementado y empaquetado un módulo, se puede evaluar código antes de entrar a ese bloque. No todas las bibliotecas gráficas fallan al importarse en Node.js, por lo que no conviene atribuirles un error que no se ha reproducido. Sin embargo, una frontera explícita reduce la dependencia de efectos laterales durante la evaluación de esos módulos.

En [PanoramaViewerComponent](https://github.com/OsmanJimenez/FusaTour_2.0/blob/d37cbfa4f730ceec0bc288bfa3a427787eaba86a/src/app/shared/panorama-viewer/panorama-viewer.component.ts), FusaTour usa `import type` para la anotación de la instancia. El tipo satisface al compilador sin requerir una importación de valor en ese lugar. En el método `ngAfterViewInit`, tras comprobar la plataforma, solicita conjuntamente el módulo principal y el complemento de giroscopio:

```ts
if (!this.isBrowser) return;

const [{ Viewer }, { GyroscopePlugin }] = await Promise.all([
  import('@photo-sphere-viewer/core'),
  import('@photo-sphere-viewer/gyroscope-plugin'),
]);

if (this.disposed) return;
```

El fragmento conserva la estructura esencial del código publicado. La condición anterior a las importaciones decide si se debe iniciar la operación; la posterior comprueba si todavía tiene sentido continuar. El `Promise.all` necesita que ambos módulos estén disponibles antes de construir un visor que utiliza el complemento. No implica que ambos módulos ocupen el mismo tamaño ni que siempre tengan exactamente dos peticiones de red: eso depende de los chunks que produzca el empaquetador, la caché y las dependencias compartidas.

El segundo `return` impide acceder al elemento y construir una instancia tardía. No cancela necesariamente la descarga ni retira un módulo evaluado; no prueba ahorros de transferencia.

## Cuándo existe el contenedor y cuándo deja de existir

`ngAfterViewInit` se ejecuta después de inicializar las vistas del componente. La consulta `viewChild.required` reclama el contenedor presente en su plantilla. En el caso del visor, la plantilla incluye una región identificada por `#viewer`, y una instrucción de uso asociada mediante `aria-describedby`.

El contenedor sigue siendo válido al entrar en el método, pero la importación dinámica introduce una pausa. Si el usuario sale de la página durante esa pausa, Angular puede destruir el componente antes de que se reanude la promesa. Por eso la comprobación de `disposed` debe estar después del `await`, lo más cerca posible del acceso a la referencia de la vista. La misma idea funciona al cargar un mapa, un editor de documentos o un gráfico complejo.

FusaTour registra en su constructor una devolución de llamada a través de `DestroyRef`:

```ts
this.destroyRef.onDestroy(() => {
  this.disposed = true;
  this.viewer?.destroy();
  this.viewer = undefined;
});
```

El orden da una intención clara: primero impedir que trabajo pendiente arranque el visor, luego solicitar la liberación de la instancia si llegó a existir y finalmente retirar la referencia que posee el componente. En la documentación de [Photo Sphere Viewer](https://photo-sphere-viewer.js.org/guide/methods.html), `destroy()` es el método para retirar el visor y liberar los recursos del motor gráfico. El hecho de invocarlo es comprobable mediante una prueba de llamadas. La recuperación efectiva de recursos de GPU tras múltiples navegaciones requiere una prueba de navegador y no puede deducirse de un doble que únicamente incrementa un contador.

Angular también ofrece `afterNextRender`, que no se ejecuta al renderizar en el servidor. Si su callback inicia una importación asíncrona, comprobar `destroyRef.destroyed` tras esperarla sigue siendo razonable.

## Laboratorio: seis secuencias que revelan errores distintos

Se tomó el archivo público de la clase y se verificó que su identificador de objeto Git fuera `5399afd801e69c845d90369acde7d2691f0c678d`. Se transpilaron sus métodos reales a CommonJS con TypeScript 5.9.3 para interceptar las dependencias con dobles: `inject` entrega una plataforma y una función registrable de destrucción; `input.required` entrega valores de prueba; la consulta de vista registra cada lectura; los módulos del visor y giroscopio se resuelven por medio de dos promesas controladas individualmente. `new Viewer`, `setPanorama` y `destroy` agregan eventos a una lista.

Este diseño permite controlar la frontera de la espera sin depender de velocidad de red, tiempo de respuesta de una CDN, fotografías pesadas ni soporte gráfico. Las 24 comprobaciones se ejecutaron y finalizaron sin error. La prueba distingue las situaciones siguientes, en las que las letras representan archivos sintéticos:

| Secuencia | Resultado observado |
| --- | --- |
| Plataforma de servidor | No se solicitó ninguno de los módulos del visor ni se leyó la vista. |
| Navegador: el módulo principal termina pero el complemento sigue pendiente | No se leyó el contenedor ni se construyó el visor. |
| Se cambia la selección de A a B durante la importación | La instancia se creó una sola vez con B, no con A. |
| El nuevo valor C llega después de la construcción; se destruye el componente y llega D | Se pidió `setPanorama` con C, se llamó una vez a `destroy` y no se envió D. |
| Se destruye la vista antes de que termine el complemento | Las dos importaciones se solicitaron; no se construyó instancia ni se leyó el contenedor. |
| El complemento falla al importar | La promesa del método rechazó explícitamente; no se leyó la vista ni se creó una instancia. |

También se comprobó que la primera notificación de `src` no provoca un `setPanorama` redundante; un cambio limitado a `title` tampoco lo provoca. El constructor lee la entrada vigente al finalizar las esperas. Además, la configuración entregada al doble conserva `touchmoveTwoFingers`, `mousewheelCtrlKey` y `roll: false`. Esos resultados demuestran el contrato de invocación, no la respuesta real de los gestos.

Los eventos del caso con cambios de selección fueron los siguientes:

```text
import-core
import-gyro
new B.jpg B
set C.jpg C
destroy
```

El caso de destrucción temprana solo registró `import-core` e `import-gyro`. Se esperaba además que el número de lecturas al host fuera cero, una condición que evita pasar por alto una consulta de vista inválida que no produjo creación de instancia. La lista quedó así incluso después de que ambas dependencias se resolvieran.

Para repetir las 24 comprobaciones, crea una carpeta de laboratorio e instala la versión exacta de TypeScript utilizada. Descarga solo el archivo publicado y verifica su objeto Git, no modifiques los proyectos:

```bash
npm init -y
npm install --save-exact typescript@5.9.3
curl -fsSL 'https://raw.githubusercontent.com/OsmanJimenez/FusaTour_2.0/d37cbfa4f730ceec0bc288bfa3a427787eaba86a/src/app/shared/panorama-viewer/panorama-viewer.component.ts' -o panorama.ts
node verificar.cjs panorama.ts
```

Guarda el siguiente arnés como `verificar.cjs`. Las promesas controladas y los contadores de llamadas aseguran que la comprobación no dependa de temporizadores:

```js title="verificar.cjs"
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const {createHash} = require('node:crypto');
const srcPath=process.argv[2];
const data=fs.readFileSync(srcPath);
const blob=createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
assert.equal(blob,'5399afd801e69c845d90369acde7d2691f0c678d');
const js=ts.transpileModule(data.toString(),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
const deferred=()=>{let resolve,reject;const promise=new Promise((y,n)=>{resolve=y;reject=n});return {promise,resolve,reject}};
let checks=1;const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
function setup(browser){
 const trace=[], state={src:'A.jpg',title:'A',hostReads:0}, fakeHost={},core=deferred(),gyro=deferred(),platform={},destroyToken={};
 let destroy,inputs=0;
 class Viewer{constructor(config){this.config=config;trace.push(['new',config.panorama,config.caption]);}
 setPanorama(src,opts){trace.push(['set',src,opts.caption]);return Promise.resolve(true)}
 destroy(){trace.push(['destroy'])}}
 const coreModule={Viewer}, gyroModule={GyroscopePlugin:{withConfig:cfg=>({gyro:cfg})}};
 const common={isPlatformBrowser:p=>p===true};
 const angular={PLATFORM_ID:platform,DestroyRef:destroyToken,Component:()=>x=>x,
 inject:x=>x===platform?browser:x===destroyToken?{onDestroy:f=>{destroy=f}}:undefined,
 input:{required:()=>++inputs===1?()=>state.src:()=>state.title},
 viewChild:{required:()=>()=>{state.hostReads++;return {nativeElement:fakeHost}}}};
 const req=id=>{if(id==='@angular/core')return angular;if(id==='@angular/common')return common;
 if(id==='@photo-sphere-viewer/core'){trace.push(['import-core']);return core.promise}
 if(id==='@photo-sphere-viewer/gyroscope-plugin'){trace.push(['import-gyro']);return gyro.promise}
 throw Error(id)};
 const m={exports:{}};new Function('require','exports','module',js)(req,m.exports,m);
 const component=new m.exports.PanoramaViewerComponent();
 return {component,state,trace,destroy:()=>destroy(),core,gyro,coreModule,gyroModule};
}
(async()=>{
 let s=setup(false);await s.component.ngAfterViewInit();eq(s.trace,[]);eq(s.state.hostReads,0);s.destroy();eq(s.trace,[]);console.log('server',JSON.stringify(s.trace),s.state.hostReads);
 let a=setup(true),pending=a.component.ngAfterViewInit();await Promise.resolve();eq(a.trace,[['import-core'],['import-gyro']]);a.core.resolve(a.coreModule);await Promise.resolve();eq(a.state.hostReads,0);a.state.src='B.jpg';a.state.title='B';a.component.ngOnChanges({src:{firstChange:false}});eq(a.trace.length,2);a.gyro.resolve(a.gyroModule);await pending;eq(a.trace,[['import-core'],['import-gyro'],['new','B.jpg','B']]);eq(a.state.hostReads,1);eq(a.component.viewer.config.touchmoveTwoFingers,true);eq(a.component.viewer.config.mousewheelCtrlKey,true);eq(a.component.viewer.config.plugins[0].gyro.roll,false);a.component.ngOnChanges({src:{firstChange:true}});eq(a.trace.length,3);a.state.title='Changed title';a.component.ngOnChanges({title:{firstChange:false}});eq(a.trace.length,3);a.state.src='C.jpg';a.state.title='C';a.component.ngOnChanges({src:{firstChange:false}});eq(a.trace.at(-1),['set','C.jpg','C']);a.destroy();eq(a.trace.at(-1),['destroy']);eq(a.component.viewer,undefined);a.state.src='D.jpg';a.component.ngOnChanges({src:{firstChange:false}});eq(a.trace.length,5);console.log('browser',JSON.stringify(a.trace),a.state.hostReads);
 let b=setup(true),pr=b.component.ngAfterViewInit();await Promise.resolve();b.core.resolve(b.coreModule);await Promise.resolve();b.destroy();b.gyro.resolve(b.gyroModule);await pr;eq(b.trace,[['import-core'],['import-gyro']]);eq(b.state.hostReads,0);eq(b.component.viewer,undefined);console.log('destroy before imports',JSON.stringify(b.trace),b.state.hostReads);
 let c=setup(true),fail=c.component.ngAfterViewInit();await Promise.resolve();c.core.resolve(c.coreModule);c.gyro.reject(new Error('chunk unavailable'));await assert.rejects(fail,/chunk unavailable/);checks++;eq(c.state.hostReads,0);eq(c.component.viewer,undefined);console.log('import failure propagated',JSON.stringify(c.trace),c.state.hostReads);
 console.log('Total:',checks,'passed; Node',process.version,'TS',ts.version,'source blob',blob);
})().catch(e=>{console.error(e);process.exitCode=1});
```

Una llamada real a Angular TestBed con una biblioteca sustituida y una navegación que destruya efectivamente la vista complementaría el laboratorio, comprobando que Angular llama los hooks en lugar de que el arnés los invoque manualmente. Una prueba end-to-end debe comprobar aún más: que los recursos se liberen en un navegador con aceleración gráfica y que los gestos permitan utilizar la página en condiciones reales.

## Mantener la instancia cuando solo cambia la fotografía

Si el componente recreara el visor cada vez que se cambia la selección, tendría que volver a establecer sus controles y posiblemente reinicializar recursos gráficos. El código publicado comprueba si ya existe una instancia y si ha cambiado `src` después de su primer valor. Entonces invoca `setPanorama` con la URL y el título actualizados. No crea otro Viewer para ese cambio. En las pruebas, B y C fueron suficientes para verificar la diferencia entre construir una vez y pedir un cambio de textura.

La [API del visor](https://photo-sphere-viewer.js.org/api/classes/Core.Viewer.html) describe `setPanorama` como una operación asíncrona que carga una nueva panorámica y aborta una carga anterior cuando corresponde. El componente publicado no espera su promesa ni actualiza el título cuando solamente cambia ese campo. No es una garantía universal de que nunca habrá una imagen obsoleta, y el laboratorio no probó las transiciones de la biblioteca. Si una aplicación permite seleccionar rápidamente varias fotografías, conviene verificar la última textura visible y gestionar explícitamente el resultado de la carga; un indicador propio no debería desaparecer porque se resuelva una operación anterior. Si solo cambia la leyenda, decidir si se necesita actualizar una opción independiente evita depender de un cambio artificial de URL.

El fallo de importación merece especial atención. Si un chunk no está disponible después de un despliegue, el método asíncrono puede rechazar antes de construir la instancia, como se comprobó con el doble. La protección contra un componente destruido no es un tratamiento de errores. Una mejora posible es capturar ese rechazo, comprobar la vida del componente antes de cambiar su estado y dejar una vista previa junto a una acción de reintento. Esa mejora se plantea aquí como alternativa, no como funcionalidad ya presente en FusaTour.

## Elegir una carga apropiada sin provocar una diferencia de hidratación

La implementación analizada decide entre imagen estática y componente según la plataforma. Los puntos de arranque y la [configuración compartida publicada](https://github.com/OsmanJimenez/FusaTour_2.0/blob/d37cbfa4f730ceec0bc288bfa3a427787eaba86a/src/app/app.config.ts) no declaran `provideClientHydration` explícitamente; esto es una observación del código, no una prueba del mecanismo efectivo que ejecuta el sitio. La documentación oficial de Angular advierte que crear árboles diferentes en servidor y cliente con `isPlatformBrowser` puede causar errores de hidratación y desplazamientos de contenido. Al generalizar este patrón a una aplicación que hidrata HTML, es preferible conservar una previa y un contenedor compatibles y cargar el visor después del render, o usar una vista diferida con una estrategia de hidratación acorde al proyecto. La guía sobre [NG0500 y desajustes de hidratación](/posts/angular-ng0500-hidratacion-ssr/) detalla cómo diagnosticar esa diferencia.

Hay varias formas de activar la biblioteca según el objetivo del producto. Cargarla al aparecer el componente es apropiado cuando explorar la fotografía es parte principal de la página. Esperar a que la sección entre en el área visible reduce la carga inicial, pero exige comprobar el desplazamiento rápido y el ciclo de vida del observador. Un botón de explorar permite reservar recursos hasta que el usuario decida participar y conservar una experiencia estática para quienes solo buscan información. En escenarios con una página exclusivamente interactiva, el renderizado en cliente de esa ruta puede simplificar la integración, a cambio del trabajo que debía resolver previamente el HTML informativo.

Con dos dedos para girar, la página se desplaza con un dedo; con Ctrl más rueda no se captura cada desplazamiento de escritorio. El giroscopio requiere su API y puede depender de permisos. Comprueba sensores ausentes, permisos denegados, teclado, orientación y red lenta en un teléfono real.

## Qué comprobar antes de aplicar este patrón a otro proyecto

La validación final necesita cubrir la página que llega desde el despliegue, no solo clases aisladas. Primero descargar el HTML de la ruta y verificar que haya contenido informativo reconocible con JavaScript deshabilitado. Después, abrir un navegador con las herramientas de desarrollo, recargar sin caché y observar el momento en que se solicitan los chunks gráficos. Si el visor debe ser diferido, comprobar que no se descargue antes de la interacción o visibilidad elegida. Salir de la página con la red ralentizada, volver varias veces y revisar las instancias montadas y los errores por vista destruida. Repetir alternando rápidamente fotografías y comprobando qué panorama queda finalmente visible.

También conviene observar la estabilidad de la región inicialmente vacía, el movimiento al aparecer la vista y si los mensajes de error permiten volver a la experiencia estática. Si se dispone de instrumentación gráfica, medir recursos y rendimiento en ese entorno, sin confundir la llamada a `destroy` con una medida de memoria. Para verificar una activación por visibilidad se puede partir de los criterios de [IntersectionObserver y sus umbrales](/posts/intersection-observer-rootmargin-threshold/), sin utilizar el observador en un lugar donde el contenedor ya no existe.

La lección de FusaTour no es únicamente un condicional de plataforma. Es tratar al visor como un recurso con propietario, momento de activación y final de vida. Separar la carga de módulos, el estado del contenido, la construcción del visor y su limpieza permite decidir conscientemente qué se sirve, qué se descarga y qué se ejecuta cuando la persona ya abandonó esa pantalla.
