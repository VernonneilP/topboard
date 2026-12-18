// A tiny IndexedDB key-value store: photos are too big for localStorage on iPhone (5 MB cap).
const DB = "topboard";
const STORE = "kv";
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then((db) => new Promise<T>((res, rej) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => res(req.result as T);
    req.onerror = () => rej(req.error);
  }));
}

export const idbGet = <T>(k: string) => tx<T | undefined>("readonly", (s) => s.get(k)).catch(() => undefined);
export const idbSet = (k: string, v: unknown) => tx<void>("readwrite", (s) => s.put(v, k)).catch(() => undefined);
export const idbDel = (k: string) => tx<void>("readwrite", (s) => s.delete(k)).catch(() => undefined);
