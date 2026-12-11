Construir una aplicación **offline-first** significa invertir el flujo habitual: en lugar de esperar a que una API responda para actualizar la interfaz, **la base de datos local en el navegador se convierte en la fuente inmediata de lectura y escritura**, y la red pasa a ser un canal opcional o diferido de sincronización.

Antes de escribir código conviene aclarar dos ideas que suelen confundirse:

- **Offline-first no equivale a sincronización automática:** una aplicación puede ser 100 % funcional sin conexión operando solo en local; añadir sincronización multidispositivo introduce problemas adicionales de red y resolución de conflictos.
- **Almacenar en el navegador no garantiza conservación eterna:** el usuario puede limpiar los datos del sitio o el navegador puede liberar espacio bajo presión de disco. Un buen diseño offline-first contempla cuotas, persistencia y exportación de respaldos.

## LocalStorage frente a IndexedDB

| Característica | `localStorage` | `IndexedDB` |
|---|---|---|
| Modelo de datos | Clave-valor de cadenas (`string`) | Almacén de objetos estructurados e índices |
| Ejecución | Síncrona (bloquea el hilo principal) | Asíncrona y transaccional |
| Capacidad típica | ~5 MB por origen | Dinámica según espacio en disco disponible |
| Tipos soportados | Solo texto (requiere `JSON.stringify`) | Objetos, `Date`, `Blob`, `File`, `ArrayBuffer` |
| Uso recomendado | Tema visual, flags pequeños, preferencias | Datos de negocio offline, colas de sincronización, adjuntos |

## Requisitos e instalación

Para este tutorial reproducible en TypeScript utilizamos **Dexie.js**, un envoltorio ligero sobre IndexedDB nativo que reemplaza la API basada en eventos de `IDBRequest` por promesas limpias, tipado estricto y migraciones declarativas.

```bash title="Instalación de Dexie.js"
pnpm add dexie
```

*(Nota: los fragmentos siguientes son código TypeScript documentado para integrarse en cualquier proyecto web moderno con Vite, Astro, Angular o React.)*

## Paso 1: Definir el esquema y versionado de migraciones

IndexedDB gestiona cambios de estructura mediante números enteros de versión (`version(1)`, `version(2)`). Cada vez que agregues un índice nuevo o una tabla, incrementa la versión y proporciona una función `upgrade` cuando necesites migrar registros existentes.

```typescript title="src/infrastructure/db/app-db.ts"
import Dexie, { type EntityTable } from "dexie";

export interface TaskRecord {
  id: string;
  title: string;
  completed: boolean;
  updatedAt: number;
  version: number;
}

export interface OutboxMutation {
  id?: number;
  entityId: string;
  action: "upsert" | "delete";
  payload: string;
  createdAt: number;
}

export class OfflineAppDatabase extends Dexie {
  tasks!: EntityTable<TaskRecord, "id">;
  outbox!: EntityTable<OutboxMutation, "id">;

  constructor() {
    super("offline-app-db");

    // Versión 1: tablas iniciales e índices de consulta
    this.version(1).stores({
      tasks: "id, completed, updatedAt",
      outbox: "++id, entityId, createdAt",
    });

    // Ejemplo de migración controlada a versión 2
    this.version(2)
      .stores({
        tasks: "id, completed, updatedAt, version",
        outbox: "++id, entityId, createdAt",
      })
      .upgrade((tx) => {
        return tx
          .table<TaskRecord>("tasks")
          .toCollection()
          .modify((task) => {
            if (typeof task.version !== "number") {
              task.version = 1;
            }
          });
      });
  }
}

export const db = new OfflineAppDatabase();
```

Observa que en `.stores(...)` solo se declaran la **clave primaria y los campos indexados**, no todas las propiedades del objeto. Indexar campos que nunca se consultan penaliza la velocidad de escritura y el espacio en disco.

## Paso 2: Operaciones CRUD atómicas con transacciones

Una ventaja central de IndexedDB son las **transacciones ACID**. Si guardas una tarea y además registras una mutación pendiente en la cola `outbox`, hazlo dentro de una única transacción `rw` para garantizar que nunca quede una tarea actualizada sin su evento de sincronización (o viceversa):

```typescript title="src/infrastructure/db/task-repository.ts"
import { db, type TaskRecord } from "./app-db";

export async function upsertTaskOffline(
  input: Pick<TaskRecord, "id" | "title" | "completed">
): Promise<TaskRecord> {
  return db.transaction("rw", db.tasks, db.outbox, async () => {
    const existing = await db.tasks.get(input.id);
    const nextRecord: TaskRecord = {
      id: input.id,
      title: input.title.trim(),
      completed: input.completed,
      updatedAt: Date.now(),
      version: (existing?.version ?? 0) + 1,
    };

    await db.tasks.put(nextRecord);
    await db.outbox.add({
      entityId: nextRecord.id,
      action: "upsert",
      payload: JSON.stringify(nextRecord),
      createdAt: nextRecord.updatedAt,
    });

    return nextRecord;
  });
}

export async function listTasksOffline(): Promise<TaskRecord[]> {
  return db.tasks.orderBy("updatedAt").reverse().toArray();
}

export async function deleteTaskOffline(id: string): Promise<void> {
  await db.transaction("rw", db.tasks, db.outbox, async () => {
    await db.tasks.delete(id);
    await db.outbox.add({
      entityId: id,
      action: "delete",
      payload: JSON.stringify({ id }),
      createdAt: Date.now(),
    });
  });
}
```

## Paso 3: Estrategias de sincronización y conflictos

Cuando la aplicación cuenta con un servidor remoto opcional, la cola `outbox` permite enviar cambios en orden al recuperar conectividad (`window.addEventListener("online", ...)`):

1. **Idempotencia:** cada operación enviada debe incluir el `id` estable del cliente y la `version` esperada para evitar duplicados si la red se corta justo antes de recibir la confirmación HTTP.
2. **Resolución de conflictos:**
   - **Última escritura gana (LWW):** sencilla, útil para notas personales de un solo usuario, pero puede sobrescribir ediciones simultáneas.
   - **Control optimista por versión:** el servidor rechaza con `409 Conflict` si la versión remota avanzó; el cliente descarga el estado remoto y ofrece fusión o conserva una copia de conflicto para revisión humana.

## Paso 4: Cuotas, persistencia y manejo de errores

El almacenamiento del navegador puede fallar con `QuotaExceededError` o quedar bloqueado si otra pestaña mantiene abierta una versión anterior del esquema (`blocked`). Solicita almacenamiento persistente cuando el usuario guarde información valiosa y expón un diagnóstico de cuota:

```typescript title="src/infrastructure/db/storage-health.ts"
export async function checkStorageHealth(): Promise<{
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}> {
  const persisted = (await navigator.storage?.persisted?.()) ?? false;
  const estimate = (await navigator.storage?.estimate?.()) ?? {};
  return {
    persisted,
    usageBytes: estimate.usage ?? 0,
    quotaBytes: estimate.quota ?? 0,
  };
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
```

## Paso 5: Exportación y respaldo verificable

Ofrecer un respaldo portátil en JSON protege al usuario frente a reinstalaciones o cambios de dispositivo:

```typescript title="src/infrastructure/db/backup.ts"
import { db } from "./app-db";

export async function exportBackupJson(): Promise<Blob> {
  const tasks = await db.tasks.toArray();
  const snapshot = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    tasks,
  };
  return new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
}
```

## Cómo verificar que tu flujo offline funciona de verdad

1. Abre **Chrome DevTools → Application → IndexedDB** y confirma que `offline-app-db` contiene las tablas `tasks` y `outbox`.
2. Activa **Network → Offline** en DevTools.
3. Crea, edita y elimina registros; recarga la página completa (`F5`) y verifica que los cambios persisten intactos.
4. Ejecuta la exportación JSON y comprueba que el archivo descargado incluye todos los registros actuales.
5. Vuelve a modo *Online* y confirma que la cola `outbox` se procesa de forma idempotente sin duplicar entidades.

Diseñar *offline-first* con IndexedDB exige disciplina en versionado, transacciones y respaldos, pero recompensa con aplicaciones instantáneas y resilientes incluso en redes inestables.
