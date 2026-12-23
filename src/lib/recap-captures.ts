export type RecapCapture = {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  caption: string;
  filename?: string;
  png: Blob;
};
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("scl-recap-captures", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("captures", {
        keyPath: "id",
      });
      store.createIndex("userId", "userId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(Error("Recap storage is unavailable in this browser."));
  });
}
export async function listRecapCaptures(
  userId: string,
): Promise<RecapCapture[]> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction("captures")
        .objectStore("captures")
        .index("userId")
        .getAll(userId);
      request.onsuccess = () =>
        resolve(
          (request.result as RecapCapture[]).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
          ),
        );
      request.onerror = () => reject(Error("Could not load saved recaps."));
    });
  } finally {
    db.close();
  }
}
export async function saveRecapCapture(capture: RecapCapture) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("captures", "readwrite");
      tx.objectStore("captures").put(capture);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(Error("Could not save this recap. Download it instead."));
      tx.onabort = () => reject(Error("Recap storage is full or unavailable."));
    });
  } finally {
    db.close();
  }
}
/**
 * Deletes only when the row belongs to the signed-in capper. Reads are already
 * scoped through the `userId` index; this keeps writes symmetrical so a stale
 * id from another account on a shared device cannot remove someone else's
 * capture. Local storage is not a security boundary - this is defence in depth.
 */
export async function removeRecapCapture(id: string, userId: string) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("captures", "readwrite");
      const store = tx.objectStore("captures");
      const existing = store.get(id);
      existing.onsuccess = () => {
        const row = existing.result as RecapCapture | undefined;
        if (!row) return resolve();
        if (row.userId !== userId) {
          reject(Error("That saved recap belongs to another account."));
          tx.abort();
          return;
        }
        store.delete(id);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(Error("Could not remove this saved recap."));
      tx.onabort = () =>
        reject(Error("That saved recap belongs to another account."));
    });
  } finally {
    db.close();
  }
}
