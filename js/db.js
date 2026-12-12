// Small promise wrapper around IndexedDB. The factory is injected so Node tests can
// pass a fake-indexeddb IDBFactory; no browser global is touched at module load.
import { DEFAULT_SUBCATEGORIES } from './config.js';

export const DB_NAME = 'spese-famiglia';
export const DB_VERSION = 2;
export const STORES = ['movimenti', 'ricorrenze', 'budget', 'categorie', 'utenti', 'anni', 'meta', 'sottocategorie', 'impostazioni'];

/** Wraps an IDBRequest in a promise. */
export function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Creates the stores that are missing (v1 -> v2 keeps every v1 row). */
function upgrade(db) {
  const create = (name, keyPath, indexes = {}) => {
    if (db.objectStoreNames.contains(name)) return null;
    const store = db.createObjectStore(name, { keyPath });
    for (const [index, field] of Object.entries(indexes)) store.createIndex(index, field);
    return store;
  };
  create('movimenti', 'id', { mese: '_mese', dirty: '_dirty' });
  create('ricorrenze', 'id', { dirty: '_dirty' });
  create('budget', 'categoria', { dirty: '_dirty' });
  create('categorie', 'id');
  create('utenti', 'id');
  create('anni', 'anno');
  create('meta', 'key');
  // v2. Seeded inside the versionchange transaction, so subcategories exist before any sync.
  const sub = create('sottocategorie', 'id', { categoria: 'categoria' });
  if (sub) for (const s of DEFAULT_SUBCATEGORIES) sub.put({ ...s });
  create('impostazioni', 'chiave', { dirty: '_dirty' });
}

export function openDb({ indexedDB = globalThis.indexedDB, name = DB_NAME } = {}) {
  return new Promise((resolve, reject) => {
    if (!indexedDB) {
      reject(new Error('IndexedDB non disponibile'));
      return;
    }
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => {
      const idb = req.result;
      // An old tab must not block a later upgrade: close this connection when asked.
      idb.onversionchange = () => idb.close();
      resolve(createDb(indexedDB, name, idb));
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Apertura archivio bloccata da un\'altra scheda'));
  });
}

function createDb(factory, name, idb) {
  /**
   * Runs fn(stores) inside one transaction; stores is {name: IDBObjectStore}.
   * fn may be async but must only await IDB requests (see request()), otherwise the
   * transaction auto-commits. Resolves with fn's result on complete.
   */
  function tx(storeNames, mode, fn) {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    return new Promise((resolve, reject) => {
      let t;
      try {
        t = idb.transaction(names, mode);
      } catch (err) {
        reject(err);
        return;
      }
      const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]));
      let result;
      let failure = null;
      t.oncomplete = () => (failure ? reject(failure) : resolve(result));
      t.onerror = () => { failure = failure || t.error; };
      t.onabort = () => reject(failure || t.error || new Error('Transazione annullata'));
      const fail = (err) => {
        failure = err;
        try { t.abort(); } catch { /* already finished */ }
      };
      try {
        Promise.resolve(fn(stores)).then((r) => { result = r; }, fail);
      } catch (err) {
        fail(err);
      }
    });
  }

  const one = (store, mode, fn) => tx([store], mode, (s) => request(fn(s[store])));

  return {
    idb,
    tx,
    get: (store, key) => one(store, 'readonly', (s) => s.get(key)),
    put: (store, value) => one(store, 'readwrite', (s) => s.put(value)),
    putMany: (store, values) => tx([store], 'readwrite', (s) => {
      for (const v of values) s[store].put(v);
      return values.length;
    }),
    getAll: (store) => one(store, 'readonly', (s) => s.getAll()),
    byIndex: (store, index, value) => one(store, 'readonly', (s) => s.index(index).getAll(value)),
    clear: (store) => one(store, 'readwrite', (s) => s.clear()),
    async getMeta(key) {
      const row = await one('meta', 'readonly', (s) => s.get(key));
      return row ? row.value : undefined;
    },
    setMeta: (key, value) => one('meta', 'readwrite', (s) => s.put({ key, value })),
    deleteMeta: (key) => one('meta', 'readwrite', (s) => s.delete(key)),
    close: () => idb.close(),
    deleteDatabase() {
      idb.close();
      return request(factory.deleteDatabase(name));
    },
  };
}
