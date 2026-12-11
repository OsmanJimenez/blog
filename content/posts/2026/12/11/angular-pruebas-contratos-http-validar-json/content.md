Una pantalla de disponibilidad muestra «No hay equipos» un lunes, justo después de actualizar la API. No faltan equipos: el servidor cambió `available` por `availability` y el frontend terminó mostrando el mismo texto que usa para una lista vacía. El proyecto compiló. La prueba con una respuesta inventada y escrita con el mismo tipo que el cliente también pasó. Ninguna verificaba el caso decisivo: qué hacer cuando el JSON que llega no tiene la forma pactada.

La solución no es exigir que toda pantalla conozca la API. Lo útil es concentrar la validación en el adaptador HTTP y hacer explícita la diferencia entre **éxito sin registros** y **fallo al cargar**. Esta guía usa un inventario ficticio, sin infraestructura, datos ni código de producción. El ejemplo propone pruebas que puedes añadir a un proyecto Angular con TestBed; no se presenta como una suite ejecutada.

## Qué garantiza TypeScript y qué no

`http.get<InventarioDto>(url)` ayuda al compilador a comprobar cómo usas el resultado. No examina el contenido que llega por la red. Si el servidor envía `{"items":[{"available":"false"}]}`, el valor no se convierte en un booleano por declararlo como tal. Peor aún, la cadena `"false"` es verdadera si se usa directamente en una condición JavaScript. No basta que el código de la pantalla compile o que una fixture anotada como `InventarioDto` respete el tipo local. [Peticiones HTTP en Angular](https://angular.dev/guide/http/making-requests) y [aserciones en TypeScript](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions).

En el borde, pide `unknown` y verifica la porción del contrato que necesitas. Después, devuelve un modelo que la pantalla sí pueda usar. Son dos compromisos distintos: el compilador cuida el código que tú escribes; el validador cuida los valores que tú no controlas. Si el cliente se genera desde OpenAPI, comprueba si el generador también emite validadores en ejecución; disponer de interfaces generadas por sí solo no añade esa comprobación.

El endpoint ficticio es `GET /api/equipos?sede=Bogotá`. Su respuesta de éxito es un objeto con `items`, un arreglo de equipos con `id`, `name` y `available`. El identificador y el nombre no pueden ser cadenas vacías. Si no hay coincidencias, la API devuelve **200 con `{ "items": [] }`**. Para este endpoint, un **204 sin contenido** no es equivalente: aunque HTTP lo reconoce como un éxito sin cuerpo, aquí no cumple el contrato de lectura. Se podría pactar de otra forma; lo importante es que ambas partes decidan lo mismo y haya una prueba que lo documente. [RFC 9110: 204 No Content](https://www.rfc-editor.org/rfc/rfc9110.html#name-204-no-content).

## Valida lo que alimenta la pantalla

Para un contrato pequeño, un decodificador manual evita añadir una dependencia al ejemplo. Acepta claves adicionales para que un cambio aditivo no rompa a consumidores anteriores, pero se niega a inventar valores cuando falta una clave necesaria. En particular, no usa `Boolean(valor)` ni convierte silenciosamente un objeto en un arreglo vacío. Eso sería una política de reparación, no una validación.

```ts
// inventario-api.ts
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';

export type Equipo = {
  id: string;
  nombre: string;
  disponible: boolean;
};

export class RespuestaInvalida extends Error {
  constructor(readonly campo: string) {
    super('El cuerpo no cumple el contrato de inventario');
  }
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

export function leerEquipos(valor: unknown): Equipo[] {
  if (!esObjeto(valor) || !Array.isArray(valor['items'])) {
    throw new RespuestaInvalida('items');
  }
  const elementos: unknown[] = valor['items'];
  return elementos.map((item, i) => {
    const ruta = 'items[' + i + ']';
    if (!esObjeto(item)) throw new RespuestaInvalida(ruta);
    const { id, name, available } = item;
    if (typeof id !== 'string' || id.trim() === '') {
      throw new RespuestaInvalida(ruta + '.id');
    }
    if (typeof name !== 'string' || name.trim() === '') {
      throw new RespuestaInvalida(ruta + '.name');
    }
    if (typeof available !== 'boolean') {
      throw new RespuestaInvalida(ruta + '.available');
    }
    return { id, nombre: name, disponible: available };
  });
}

@Injectable({ providedIn: 'root' })
export class InventarioApi {
  private readonly http = inject(HttpClient);

  cargar(sede: string) {
    return this.http.get<unknown>('/api/equipos', {
      params: { sede },
    }).pipe(map(leerEquipos));
  }
}
```

El adaptador entrega un arreglo incluso cuando está vacío. No decide qué texto mostrar ni convierte fallos en éxitos. También mantiene los nombres que usa la pantalla separados de los del proveedor: si más adelante hay un cambio compatible de nombres, puede resolverse aquí durante la transición. No agregues restricciones innecesarias: exigir que el identificador sea UUID, por ejemplo, solo aporta si el contrato promete ese formato y el cliente lo necesita.

Con contratos grandes o reutilizados en varios consumidores, considera un esquema compartido o generado en lugar de escribir docenas de condiciones equivalentes. La elección depende de qué fuente se actualiza primero y quién controla las versiones. Una copia manual de un esquema grande también puede quedar desactualizada. Si necesitas decidir qué campos conservar, esa es otra discusión: el ejercicio complementario del blog es [cómo identificar campos innecesarios en contratos API](/posts/identificar-campos-innecesarios-contratos-api-reducir-payloads/). Aquí se verifica la forma y el significado de los campos que sí usa la vista.

## Cómo probar la petición y la respuesta sin levantar un servidor

`HttpTestingController` reemplaza el transporte de red del cliente. A diferencia de un mock directo de `InventarioApi.cargar()`, sí recorre el código que arma URL y parámetros y el que interpreta la respuesta. No llamas un endpoint real: el test aporta el cuerpo y el estado. Un test que se limita a comprobar que `flush()` devuelve los mismos datos no saca provecho de esa frontera. Haz que la prueba compruebe al menos una decisión que le importaría al usuario: la sede consultada, el mapeo de nombres o la diferencia entre dos tipos de respuesta.

Configura `provideHttpClient()` antes de `provideHttpClientTesting()` cuando declares ambos. Suscríbete antes de esperar la petición; aquí se usa `firstValueFrom` para observar una sola respuesta. Después de verificar la solicitud, entrega la respuesta y espera explícitamente el resultado. `verify()` complementa esa comprobación al buscar solicitudes pendientes no emparejadas al terminar cada caso. No sustituye a esperar la promesa: una petición ya emparejada por `expectOne` no debe darse por respondida solo porque `verify()` no protestó. [Guía de pruebas HTTP](https://angular.dev/guide/http/testing).

```ts
// inventario-api.spec.ts
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController, provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InventarioApi, RespuestaInvalida } from './inventario-api';

describe('contrato del inventario', () => {
  let api: InventarioApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(InventarioApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function solicitar() {
    const resultado = firstValueFrom(api.cargar('Bogotá'));
    const req = http.expectOne((r) =>
      r.method === 'GET' && r.url === '/api/equipos' &&
      r.params.get('sede') === 'Bogotá'
    );
    return { resultado, req };
  }

  it('mapea el DTO y conserva un valor false real', async () => {
    const { resultado, req } = solicitar();
    req.flush({
      items: [{ id: 'A-2', name: 'Proyector', available: false }],
      nextPage: null,
    });
    expect(await resultado).toEqual([
      { id: 'A-2', nombre: 'Proyector', disponible: false },
    ]);
  });

  it('acepta un inventario vacío sin convertirlo en error', async () => {
    const { resultado, req } = solicitar();
    req.flush({ items: [] });
    expect(await resultado).toEqual([]);
  });

  it('rechaza el texto "false" aunque HTTP responda 200', async () => {
    const { resultado, req } = solicitar();
    const rechazo = expect(resultado).rejects.toBeInstanceOf(RespuestaInvalida);
    req.flush({ items: [{ id: 'A-2', name: 'Proyector', available: 'false' }] });
    await rechazo;
  });

  it('trata un 204 como incumplimiento del contrato acordado', async () => {
    const { resultado, req } = solicitar();
    const rechazo = expect(resultado).rejects.toBeInstanceOf(RespuestaInvalida);
    req.flush(null, { status: 204, statusText: 'No Content' });
    await rechazo;
  });

  it('conserva el estado de un fallo del servidor', async () => {
    const { resultado, req } = solicitar();
    const rechazo = expect(resultado).rejects.toMatchObject({ status: 503 });
    req.flush({ code: 'TEMPORARY' }, {
      status: 503, statusText: 'Service Unavailable',
    });
    await rechazo;
  });

  it('distingue un fallo de transporte', async () => {
    const { resultado, req } = solicitar();
    const rechazo = expect(resultado).rejects.toMatchObject({ status: 0 });
    req.error(new ProgressEvent('error'));
    await rechazo;
  });
});
```

La selección por predicado evita convertir el orden de los parámetros en requisito si el servidor no exige ese orden. Si un encabezado de versión forma parte del contrato, compruébalo también; no fijes todos los headers solo porque están disponibles. El test de `nextPage` adicional prueba tolerancia a cambios aditivos, no que la API haya implementado paginación. El test de `"false"`, en cambio, usa una representación deliberadamente inválida; no la construyas con un generador que siempre haga cumplir el tipo de éxito.

Un fallo HTTP del proveedor se modela con `flush` y su estado. `error(new ProgressEvent('error'))` simula una interrupción de transporte en el backend de pruebas, no un error emitido por este servidor ficticio. Eso no obliga a que producción tenga siempre un `ProgressEvent`: el error subyacente depende del backend de Angular y del motivo del fallo. `status === 0` no demuestra por sí solo que el usuario esté sin internet. Tampoco confundas un JSON sintácticamente inválido con un JSON válido de forma incorrecta. Para el primero conviene probar el transporte o una integración que sirva los bytes incorrectos; un objeto pasado a `flush()` no prueba cómo el navegador parsea esos bytes. [API de TestRequest](https://angular.dev/api/common/http/testing/TestRequest).

## La vista debe distinguir lo que sabe de lo que no pudo averiguar

Haz que la pantalla decida a partir de estados excluyentes: `cargando`, `lista`, `vacio` o `error`. Deja que el estado de error lleve una categoría útil para decidir el mensaje y la acción. No necesitas un mensaje diferente para cada código HTTP: agrupa por la conducta disponible. El caso vacío solo debe salir de una respuesta de éxito válida. Con `catchError(() => of([]))` la pantalla ya no puede saber si mostrar «No hay equipos» o «No pudimos consultar el inventario». Además, la falsa ausencia puede desencadenar decisiones erróneas fuera de la interfaz, como asumir que todas las sedes quedaron sin stock.

| Respuesta observada | Estado esperado | Conducta de la vista |
| --- | --- | --- |
| `200` con equipos válidos | Lista | Mostrar cada equipo y su disponibilidad real. |
| `200` con `items: []` | Vacío | Explicar que no hay equipos para la sede o permitir elegir otra. |
| `200` con un campo obligatorio incorrecto | Error de contrato | Mostrar un fallo de carga y registrar el campo, no el contenido. |
| `204` en este contrato | Error de contrato | No declarar que la sede está vacía. |
| `503` o fallo de transporte simulado | Error recuperable | Ofrecer reintento y conservar la sede elegida. |

Las pruebas del adaptador verifican el comportamiento de la frontera; al menos un par de pruebas de vista deben comprobar las acciones y el texto. Inyecta allí un servicio falso que devuelva un arreglo vacío o emita un error y comprueba que el texto cambia. Si puedes observar el estado antes de que llegue la respuesta, verifica que aparece el indicador de carga y desaparece al resolver. Para reintento, comprueba que una acción del usuario vuelve a invocar la operación y que el indicador anterior no se queda indefinidamente. Son pruebas de interfaz, no pruebas de la implementación de RxJS ni de cuántas variables privadas tiene el componente.

Si la pantalla ya tiene datos anteriores, decide aparte qué significa un error al actualizar. Puede ser útil conservarlos y marcar que no están actualizados, pero no los presentes como respuesta al nuevo filtro. En el inventario ficticio, mostrar los equipos de una sede anterior bajo el título de otra sería tan engañoso como mostrar un vacío falso. Asegura que la vista asocie los datos con su sede o que limpie el contenido al cambiar de contexto. Si conservas el contenido antiguo, el error debe seguir siendo perceptible; un aviso que solo cambia el color del borde no explica por qué el listado quedó desactualizado.

Para investigar incidentes, normalmente bastan el nombre del endpoint, la categoría del fallo, el código HTTP cuando exista y una ruta de campo de baja cardinalidad. En el ejemplo, `items[3].available` ayuda al diagnóstico local; en métricas puedes normalizar los índices a `items[].available`. No envíes la respuesta entera a telemetría: los cuerpos pueden contener datos personales, identificadores o mensajes internos. Tampoco muestres en la vista un error crudo del proveedor. Registra la evidencia mínima y mantén separado el mensaje que ayuda al usuario a decidir qué hacer.

## Qué no demuestra una suite de cliente

Si la fixture y el decodificador cambian en el mismo commit, ambos pueden concordar entre sí y estar equivocados frente al backend. `HttpTestingController` no abre un socket, no verifica cabeceras de un proxy real y no demuestra que un despliegue del proveedor respete sus estados. Para tener una señal independiente, puedes verificar un contrato de consumidor en el pipeline del proveedor, contrastar el esquema publicado con ejemplos gobernados por otra fuente o ejecutar una integración acotada contra un servicio bajo control con datos ficticios. Un contrato verificado por el proveedor, como el flujo que describe [Pact](https://docs.pact.io/), no reemplaza las comprobaciones de estado de la interfaz; cubre otro punto de fallo.

Antes de añadir una plataforma nueva, vale la pena hacer el ejercicio mínimo: congela la forma del endpoint, cubre el éxito con registros, el éxito vacío y una ruptura representativa; después simula un fallo transitorio y verifica que la vista te deja intentar de nuevo. Una comprobación negativa útil es sustituir temporalmente el decodificador por un cast o forzar el `catchError` a devolver un arreglo vacío. Las pruebas deberían fallar por las razones correctas: una por aceptar un dato inválido y otra por declarar que no hay equipos cuando ni siquiera se pudieron consultar. Si no fallan, la suite probablemente está comprobando que su fixture tiene el tipo esperado, no que protege al usuario frente a una ruptura del contrato.
