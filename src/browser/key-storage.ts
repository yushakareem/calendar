/** Where "Remember me" keeps its record: IndexedDB, which can hold a key that cannot be read out. */
import type { RememberStorage } from '../lock/family-access';

const DATABASE = 'calendar';
const STORE = 'remembered';
const RECORD = 'family';

/** Nothing where the browser has no IndexedDB. Where it refuses to work, each call rejects. */
export function indexedDbStorage(): RememberStorage | undefined {
  // Some browsers throw on the mere mention of it when storage is blocked.
  try {
    if (!globalThis.indexedDB) return undefined;
  } catch {
    return undefined;
  }

  /** One request in one transaction, with the database closed again afterwards. */
  function run(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const opening = indexedDB.open(DATABASE, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const database = opening.result;
        try {
          const transaction = database.transaction(STORE, mode);
          const made = request(transaction.objectStore(STORE));
          // Only a completed transaction has really written or removed.
          transaction.oncomplete = () => resolve(made.result);
          transaction.onabort = () => reject(transaction.error);
        } catch (error) {
          reject(error);
        } finally {
          database.close();
        }
      };
    });
  }

  return {
    read: () => run('readonly', (store) => store.get(RECORD)),
    write: async (record) => void (await run('readwrite', (store) => store.put(record, RECORD))),
    remove: async () => void (await run('readwrite', (store) => store.delete(RECORD))),
  };
}
