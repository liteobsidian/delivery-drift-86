import { scopedGameName } from "../../staging";

export const PROFILE_DATABASE = scopedGameName("delivery-drift-profile");
export const STORES = ["profiles", "attempts", "offers", "rewardClaims", "garageOperations", "imports"] as const;
export type StoreName = typeof STORES[number];

export function openProfileDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = factory.open(PROFILE_DATABASE, 1);
    let blocked = false;
    opening.onupgradeneeded = () => {
      for (const name of STORES) {
        const store = opening.result.createObjectStore(name);
        if (name === "offers") store.createIndex("slot", ["profileId", "issueId", "slotId"], { unique: true });
      }
    };
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => {
      blocked = true;
      reject(new DOMException("Profile database is busy", "InvalidStateError"));
    };
    opening.onsuccess = () => {
      const db = opening.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
}

export async function inTransaction<T>(
  db: IDBDatabase, stores: readonly StoreName[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction([...stores], mode);
  const completed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException("Profile transaction aborted", "AbortError"));
  });
  // An individual request and the containing transaction can fail in the same event turn.
  void completed.catch(() => {});
  try {
    const result = await fn(tx);
    await completed;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* The browser may already have rolled back. */ }
    await completed.catch(() => {});
    throw error;
  }
}
