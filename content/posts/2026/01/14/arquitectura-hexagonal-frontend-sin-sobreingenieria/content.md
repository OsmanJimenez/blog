En proyectos frontend medianos y grandes es habitual ver dos extremos igualmente costosos: componentes que mezclan llamadas `fetch`, transformaciones de DTOs, reglas de negocio y lógica de renderizado en un mismo archivo; o bien repositorios donde añadir un campo a un formulario exige modificar siete interfaces, cuatro *mappers* y tres fábricas de inyección de dependencias.

La arquitectura hexagonal —formulada originalmente por Alistair Cockburn como *Ports and Adapters*— no nació para multiplicar archivos, sino para resolver un problema concreto: **evitar que las reglas de negocio queden atrapadas dentro de detalles volátiles como el framework de UI, el formato exacto de una API o el mecanismo de almacenamiento del navegador**.

Aplicarla en frontend exige pragmatismo. En el navegador, el framework rara vez se cambia por completo cada seis meses, pero sí cambian con frecuencia los contratos de API, los flujos de autenticación, las fuentes de datos (HTTP, IndexedDB, caché local, *mocks* de prueba) y la complejidad de las reglas de validación o cálculo.

## Qué problemas resuelve realmente en frontend

Antes de introducir fronteras formales conviene identificar qué dolores reales justifica resolver esta arquitectura:

1. **Reglas de negocio imposibles de probar sin montar el DOM.** Cuando el cálculo de impuestos, permisos, elegibilidad o transiciones de estado vive dentro de *hooks*, componentes o *stores* acoplados al framework, cada prueba unitaria se convierte en una prueba de integración lenta y frágil.
2. **Contratos externos que contaminan toda la aplicación.** Si un backend renombra `user_status` a `accountState` o cambia el formato de una fecha, y el componente visual consume el DTO crudo, el cambio obliga a editar decenas de vistas.
3. **Dependencia rígida de una única fuente de datos.** Aplicaciones con soporte offline, sincronización diferida o múltiples entornos de ejecución (web, escritorio con Tauri/Electron, pruebas automatizadas) necesitan intercambiar adaptadores de persistencia sin reescribir la lógica de aplicación.
4. **Dificultad para incorporar desarrolladores o agentes automatizados.** Cuando las fronteras son explícitas, es verificable dónde debe vivir una regla y qué módulos tienen prohibido importarse entre sí.

:::note
Si una aplicación frontend es esencialmente un visor CRUD sencillo donde las reglas viven en el servidor y la UI solo proyecta respuestas JSON, una arquitectura hexagonal completa suele aportar más fricción que beneficio.
:::

## Hexagonal, Clean Architecture y organización por capas

Aunque suelen usarse como sinónimos, enfatizan aspectos ligeramente distintos:

| Enfoque | Idea central | Qué aporta en frontend | Riesgo frecuente |
|---|---|---|---|
| **Organización por capas clásica** | Separar `ui`, `services`, `models` de forma horizontal | Sencilla de entender al inicio | La capa superior depende directamente de implementaciones concretas (`fetch`, Axios, LocalStorage) |
| **Arquitectura hexagonal (Ports & Adapters)** | El núcleo define **puertos** (contratos) y el exterior aporta **adaptadores** | Aísla fuentes de datos, APIs del navegador y SDKs externos; pruebas rápidas sin red ni DOM | Crear puertos 1:1 para operaciones triviales sin variabilidad real |
| **Clean Architecture** | Anillos concéntricos con regla estricta de dependencias hacia el centro (Entidades → Casos de uso → Adaptadores → Frameworks) | Claridad conceptual sobre dirección de dependencias | Confundir la metáfora visual con la obligación de crear decenas de clases *UseCase* de una sola línea |

En la práctica, un frontend bien estructurado combina el principio de inversión de dependencias de hexagonal con una organización vertical por *feature* cuando el producto crece.

## Diagrama de fronteras y dirección de dependencias

```text
                ┌──────────────────────────────────────────┐
                │            PRESENTACIÓN (UI)             │
                │  Componentes · Vistas · Estado visual    │
                └────────────────────┬─────────────────────┘
                                     │ invoca
                                     ▼
                ┌──────────────────────────────────────────┐
                │          APLICACIÓN (Casos uso)          │
                │   Orquestación · Puertos (interfaces)    │
                └──────────┬────────────────────┬──────────┘
                           │ usa                ▲ implementa
                           ▼                    │
        ┌─────────────────────────────┐  ┌──────┴─────────────────────┐
        │       DOMINIO (Puro TS)     │  │      INFRAESTRUCTURA       │
        │ Modelos · Reglas · Políticas│  │ HTTP · IndexedDB · Mappers │
        └─────────────────────────────┘  └────────────────────────────┘
         Cero imports de UI/DOM/HTTP       Conoce DTOs, SDKs y red
```

La regla fundamental es única: **el dominio no importa nada de aplicación, infraestructura ni presentación**. La presentación consume operaciones de aplicación, nunca adaptadores HTTP crudos ni `localStorage` directo para reglas de negocio.

## Qué pertenece realmente al dominio en un frontend

Un error habitual consiste en pensar que el frontend "no tiene dominio" y dejar la carpeta `domain/` llena de interfaces anémicas que solo repiten el JSON del servidor. El dominio frontend existe siempre que haya reglas que el cliente deba evaluar o garantizar:

- **Invariantes y validaciones de negocio:** por ejemplo, si una publicación es elegible para mostrarse según su estado y fecha efectiva, o si un carrito cumple las condiciones de un descuento.
- **Cálculos deterministas:** totales, tiempos de lectura, ordenamientos prioritarios, detección de conflictos de edición.
- **Modelos semánticos propios:** tipos que representan el lenguaje del problema (`Money`, `PublicationStatus`, `OrderDraft`) en lugar del formato de transporte de una API REST.
- **Reglas de transición:** qué acciones están permitidas dado el estado actual de una entidad.

Por el contrario, **no pertenece al dominio**:

- Si un modal está abierto o cerrado (`isModalOpen`).
- La posición del scroll, el foco de teclado o las clases CSS.
- Cabeceras HTTP, códigos de estado `401/403` o el esquema interno de tablas de IndexedDB.

## Casos de uso, puertos y adaptadores en TypeScript

Veamos un ejemplo pragmático para una funcionalidad de gestión de borradores y publicación de notas técnicas (código ilustrativo en TypeScript estricto, diseñado para ejecutarse sin dependencias de framework).

### 1. Dominio puro (`domain/note.ts`)

```typescript title="src/domain/note.ts"
export type NoteStatus = "draft" | "published" | "archived";

export interface Note {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly status: NoteStatus;
  readonly updatedAt: Date;
}

export function canPublishNote(note: Note): { allowed: boolean; reason?: string } {
  if (note.status === "archived") {
    return { allowed: false, reason: "Una nota archivada debe restaurarse antes de publicar." };
  }
  if (note.title.trim().length < 5) {
    return { allowed: false, reason: "El título requiere al menos 5 caracteres." };
  }
  if (note.body.trim().length < 40) {
    return { allowed: false, reason: "El contenido es demasiado breve para publicar." };
  }
  return { allowed: true };
}
```

### 2. Puerto y servicio de aplicación (`application/note-service.ts`)

En lugar de crear cinco archivos separados (`GetNoteUseCase.ts`, `PublishNoteUseCase.ts`, etc.), agrupamos las operaciones cohesionadas alrededor del mismo agregado:

```typescript title="src/application/note-service.ts"
import { canPublishNote, type Note } from "../domain/note";

export interface NoteRepository {
  findById(id: string): Promise<Note | null>;
  save(note: Note): Promise<void>;
}

export class NoteService {
  constructor(private readonly repository: NoteRepository) {}

  async publishNote(id: string, now: Date = new Date()): Promise<Note> {
    const note = await this.repository.findById(id);
    if (!note) {
      throw new Error(`No existe la nota '${id}'.`);
    }

    const check = canPublishNote(note);
    if (!check.allowed) {
      throw new Error(check.reason);
    }

    const published: Note = {
      ...note,
      status: "published",
      updatedAt: now,
    };

    await this.repository.save(published);
    return published;
  }
}
```

### 3. Adaptador de infraestructura (`infrastructure/http-note-repository.ts`)

El adaptador traduce el contrato externo (DTO) al modelo de dominio y encapsula los detalles de red:

```typescript title="src/infrastructure/http-note-repository.ts"
import type { NoteRepository } from "../application/note-service";
import type { Note, NoteStatus } from "../domain/note";

interface NoteApiDto {
  note_id: string;
  headline: string;
  markdown_body: string;
  state: NoteStatus;
  modified_at: string;
}

export class HttpNoteRepository implements NoteRepository {
  constructor(private readonly baseUrl: string) {}

  async findById(id: string): Promise<Note | null> {
    const res = await fetch(`${this.baseUrl}/notes/${encodeURIComponent(id)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Error HTTP ${res.status} al cargar nota`);

    const dto = (await res.json()) as NoteApiDto;
    return {
      id: dto.note_id,
      title: dto.headline,
      body: dto.markdown_body,
      status: dto.state,
      updatedAt: new Date(dto.modified_at),
    };
  }

  async save(note: Note): Promise<void> {
    const res = await fetch(`${this.baseUrl}/notes/${encodeURIComponent(note.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        headline: note.title,
        markdown_body: note.body,
        state: note.status,
        modified_at: note.updatedAt.toISOString(),
      }),
    });
    if (!res.ok) throw new Error(`Error HTTP ${res.status} al guardar nota`);
  }
}
```

Observa la ventaja inmediata: probar `NoteService.publishNote()` requiere únicamente un objeto en memoria que implemente `NoteRepository`, sin `fetch`, sin *mocks* globales y en menos de un milisegundo.

## Separación entre funcionalidades y librería visual

Una frontera igual de valiosa en frontend es separar **componentes visuales reutilizables** (`src/lib/ui/`) de **componentes de dominio o *feature*** (`src/presentation/features/`):

- Un `Button`, `Dialog`, `Card` o `Tabs` no debe conocer qué es un `Note`, un `Author` ni un `Order`.
- Un `NoteEditorCard` compone esas primitivas y recibe props tipadas del dominio o callbacks de aplicación, sin acoplar el sistema de diseño a las reglas del negocio.

## Estructura de archivos razonable

```text
src/
├── domain/                 # Modelos y reglas puras (sin framework ni DOM)
├── application/            # Puertos (interfaces) y servicios cohesionados
├── infrastructure/         # Adaptadores HTTP, IndexedDB, mappers y composición
│   └── composition.ts      # Punto explícito donde se conectan adaptadores y servicios
├── lib/ui/                 # Componentes visuales genéricos (Design System interno)
└── presentation/           # Páginas, layouts y componentes de cada feature
```

Conectar las piezas en un archivo explícito (`composition.ts`) evita contenedores de inyección de dependencias complejos o decoradores mágicos cuando el proyecto no los necesita.

## Dependencias permitidas por capa

| Capa | Puede importar de | No debe importar de |
|---|---|---|
| `domain` | Solo `domain` y utilidades puras | `application`, `infrastructure`, `presentation`, `lib/ui`, framework, DOM |
| `application` | `domain`, `application` | `infrastructure`, `presentation`, framework de UI |
| `infrastructure` | `domain`, `application`, SDKs/APIs externas | `presentation`, `lib/ui` |
| `lib/ui` | Solo `lib/ui` | `domain`, `application`, `infrastructure`, `presentation` |
| `presentation` | `domain`, `application`, `lib/ui`, `composition` | Adaptadores concretos de `infrastructure` directamente |

## Cuándo una abstracción está justificada y señales de sobreingeniería

Una interfaz o capa adicional está justificada cuando responde "sí" a al menos una de estas preguntas:

- ¿Existen o existirán al menos dos implementaciones reales (por ejemplo, HTTP y pruebas en memoria, o remoto y local offline)?
- ¿Aísla un contrato externo inestable cuyo cambio no queremos propagar por toda la UI?
- ¿Permite probar lógica crítica de negocio sin levantar el navegador ni el framework?

:::warning
**Señales claras de sobreingeniería en frontend:**
- Clases `XUseCase` con un único método `execute()` que solo reenvía la llamada al repositorio sin ninguna regla ni validación.
- Tres modelos idénticos (`UserDto`, `UserModel`, `UserViewModel`) que copian campo por campo los mismos 12 atributos sin transformar nada.
- Contenedores DI con tokens simbólicos para una aplicación con tres pantallas.
- Prohibir importar utilidades estándar del framework (como el router o tipos de eventos) dentro de la propia capa de presentación.
:::

## Cuándo una arquitectura más sencilla es suficiente

No todo frontend merece arquitectura hexagonal. En prototipos desechables, sitios informativos pequeños, herramientas internas de corta vida o formularios simples donde el backend valida y calcula toda la lógica, una organización por carpetas de *feature* con un cliente tipado de API resulta más rápida de leer y mantener.

El criterio profesional no consiste en aplicar la arquitectura más sofisticada del catálogo, sino en **introducir exactamente la frontera que reduce el costo de cambio del sistema actual**. Si un equipo puede migrar una fuente de datos o probar las reglas críticas en milisegundos sin duplicar boilerplate innecesario, la arquitectura está cumpliendo su propósito.
