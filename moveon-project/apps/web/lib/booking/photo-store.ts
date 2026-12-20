/**
 * The photos chosen in the planner, kept in the browser's IndexedDB beside
 * the draft (lib/booking/draft.ts), so a visitor who leaves the booking and
 * comes back still has them — a reload would otherwise keep only their names.
 *
 * PhotoMap is an ordinary Map whose writes are mirrored to the database, so
 * the steps that add and remove photos need not know about it.
 */
const DB = "mon-planner";
const STORE = "photos";

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

export async function loadPhotos(): Promise<Map<string, File>> {
  const out = new Map<string, File>();
  const db = await open();
  if (!db) return out;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve();
        const value = cursor.value as { name: string; type: string; data: Blob } | File;
        const file = value instanceof File ? value : new File([value.data], value.name, { type: value.type });
        out.set(String(cursor.key), file);
        cursor.continue();
      };
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
  return out;
}

export function clearPhotos(): Promise<void> {
  return run("readwrite", (store) => store.clear());
}

export class PhotoMap extends Map<string, File> {
  override set(key: string, file: File): this {
    super.set(key, file);
    void run("readwrite", (store) => store.put({ name: file.name, type: file.type, data: file }, key));
    return this;
  }
  override delete(key: string): boolean {
    const had = super.delete(key);
    void run("readwrite", (store) => store.delete(key));
    return had;
  }
  override clear(): void {
    super.clear();
    void clearPhotos();
  }
  /** Fills the map from the database without writing back. */
  adopt(entries: Map<string, File>) {
    for (const [key, file] of entries) super.set(key, file);
  }
}
