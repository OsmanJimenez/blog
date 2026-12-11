Con el paso de los años, los endpoints REST de una aplicación suelen convertirse en almacenes acumulativos: cada pantalla nueva solicita añadir tres atributos al objeto JSON de respuesta, pero casi nadie se atreve a retirar los campos que dejaron de renderizarse hace dos versiones. El resultado son payloads inflados que desperdician ancho de banda móvil, aumentan el costo de serialización en backend, ralentizan el parseo JSON y exponen más información interna de la necesaria.

Sin embargo, eliminar propiedades de un contrato API "a ojo" buscando el nombre del campo con `Ctrl + F` es una fuente clásica de incidentes en producción. Esta metodología describe cómo auditar el consumo real de campos en frontend de manera rigurosa y retirar excedentes sin romper consumidores.

## Tres estados distintos: recibido, tipado y utilizado

El primer error en una auditoría de payloads es asumir que si un campo aparece en una interfaz TypeScript está siendo usado. Conviene separar tres conceptos:

1. **Campo recibido:** viaja en el JSON real devuelto por el servidor.
2. **Campo tipado:** está declarado en una interfaz DTO (`OrderResponseDto`) o copiado mecánicamente en un *mapper*.
3. **Campo utilizado:** influye efectivamente en el renderizado de un componente, en una regla de negocio, en una llamada posterior al backend, en analítica o en persistencia local.

Un campo puede estar tipado y mapeado en tres capas, y aun así no consumirse en ninguna pantalla ni lógica real.

## Por qué fallan las búsquedas de texto simples (riesgo de falsos positivos)

Antes de marcar una propiedad como "no utilizada", hay que reconocer los patrones que ocultan su consumo al análisis superficial:

- **Desestructuración con renombrado:** `const { internal_ref: code } = dto;` — buscar `internal_ref` solo encuentra la línea de entrada, mientras `code` se usa diez archivos más allá.
- **Clonación y propagación (`...rest` / `Object.assign`):** si el cliente recibe un objeto completo, modifica dos campos y lo reenvía en un `PUT`, eliminar un campo del `GET` puede borrar datos en el servidor al guardar.
- **Acceso dinámico por clave:** `row[column.field]` en tablas configurables, formularios dinámicos o internacionalización.
- **Templates y enlaces declarativos:** en frameworks con templates externos (Angular, Vue, Astro, Svelte), un grep limitado a `.ts` ignorará propiedades consumidas únicamente en `.html` o `.astro`.
- **Otros consumidores del mismo endpoint:** aplicaciones móviles (iOS/Android), webhooks, scripts internos o versiones antiguas en caché de la app móvil que siguen llamando al mismo recurso.

## Ejemplo ficticio de contrato API bajo auditoría

Supongamos un endpoint ficticio `GET /api/v1/catalog/items` consumido por una aplicación web de catálogo:

```typescript title="Contrato DTO ficticio recibido por el cliente"
export interface CatalogItemDto {
  id: string;
  sku: string;
  displayName: string;
  shortDescription: string;
  legacyHtmlSummary: string;
  priceCents: number;
  currency: string;
  internalWarehouseBin: string;
  auditCreatedByUserId: string;
  metadata: Record<string, string>;
}
```

## Procedimiento de auditoría progresiva en 4 pasos

### Paso 1: Análisis estático de referencias (AST + templates)
En lugar de buscar texto plano, utiliza el *TypeScript Language Service* ("Find All References") o un script pequeño sobre el AST de TypeScript combinado con búsqueda en templates para rastrear dónde se lee cada propiedad del DTO y de los modelos mapeados.

Separa explícitamente los accesos de **solo copia en mappers** de los accesos de **consumo real** (UI, condicionales, cálculos, envío HTTP).

### Paso 2: Instrumentación no invasiva en entorno de pruebas / staging
Para detectar accesos dinámicos (`item[col]`) o consumos indirectos durante flujos E2E reales, envuelve temporalmente los objetos recibidos en el adaptador HTTP con un `Proxy` de solo observación en entornos no productivos:

```typescript title="Instrumentación ligera en desarrollo/staging (código ilustrativo)"
export function trackPropertyReads<T extends object>(
  dto: T,
  endpoint: string,
  seenKeys: Map<string, Set<string>>
): T {
  const bucket = seenKeys.get(endpoint) ?? new Set<string>();
  seenKeys.set(endpoint, bucket);

  return new Proxy(dto, {
    get(target, prop, receiver) {
      if (typeof prop === "string") {
        bucket.add(prop);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}
```

Ejecuta la suite E2E completa y los flujos manuales críticos; al finalizar, compara las claves presentes en `Object.keys(dto)` contra el conjunto `seenKeys`.

### Paso 3: Clasificación en cuatro categorías explícitas

Nunca uses una clasificación binaria ("usado / basura"). Clasifica cada campo del contrato en cuatro estados verificables:

| Campo del contrato ficticio | Clasificación | Evidencia | Acción recomendada |
|---|---|---|---|
| `id`, `displayName`, `priceCents`, `currency` | **Confirmado utilizado** | Referencias directas en tarjeta, detalle y carrito + confirmado en Proxy E2E | Conservar en el contrato principal |
| `shortDescription`, `sku` | **Potencialmente utilizado** | `sku` aparece en búsqueda local; `shortDescription` se renderiza solo en vista de lista | Verificar métricas de uso antes de tocar |
| `legacyHtmlSummary`, `internalWarehouseBin`, `auditCreatedByUserId` | **No utilizado** | Cero referencias fuera del DTO/mapper y cero lecturas en instrumentación | Candidato a deprecación y retiro seguro |
| `metadata` | **Indeterminado** | Se pasa completo a un componente de tabla dinámica (`row.metadata[key]`) | **No eliminar** sin auditar las claves configuradas dinámicamente |

:::caution
Todo campo clasificado como **Indeterminado** debe tratarse como utilizado hasta demostrar lo contrario con telemetría o revisión de configuración.
:::

### Paso 4: Estrategia de eliminación segura (*Expand and Contract*)

Eliminar un campo del JSON en producción de un día para otro suele romper clientes cacheados o integraciones secundarias. Aplica una retirada controlada:

1. **Coordinación de consumidores:** confirma con backend qué otros clientes (apps móviles, partners, jobs) llaman al mismo endpoint. Si hay múltiples consumidores con necesidades distintas, evita mutar el endpoint compartido y ofrece un parámetro de proyección (`?fields=id,displayName,priceCents`) o un BFF/endpoint de resumen (`/catalog/items/summary`).
2. **Desacoplar en frontend primero:** elimina los campos candidatos de los tipos y mappers del frontend y despliega esa versión.
3. **Marcar como obsoletos en el contrato OpenAPI/Schema:** documenta `@deprecated` y comunica ventana de retiro.
4. **Retirar en backend con bandera o nueva versión (`/v2/`):** habilita la omisión de campos primero en *staging*, observa errores 4xx/5xx y logs de cliente, y finalmente limpia el serializer en producción.

Reducir payloads mediante una auditoría disciplinada no solo recorta kilobytes en cada petición: aclara el dominio del frontend, disminuye el acoplamiento con detalles internos del servidor y hace más seguro evolucionar los contratos API en el futuro.
