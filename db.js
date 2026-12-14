// IndexedDB: one store of reminder objects (voice notes inline as ArrayBuffers).
// The app holds real data: never rename the DB or store, and never delete a field or change what it means.
// New fields must be optional (old records lack them). A schema change bumps the version and
// migrates inside onupgradeneeded; it must never drop the existing 'items' store.
const dbp = new Promise((resolve, reject) => {
  const req = indexedDB.open('reminders', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function tx(mode, fn) {
  const db = await dbp;
  return new Promise((resolve, reject) => {
    const t = db.transaction('items', mode);
    const req = fn(t.objectStore('items'));
    t.oncomplete = () => resolve(req?.result); // resolve only once the write is durable
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const all = () => tx('readonly', (s) => s.getAll());
export const put = (r) => tx('readwrite', (s) => s.put(r));
export const putMany = (list) => tx('readwrite', (s) => { list.forEach((r) => s.put(r)); });
export const del = (id) => tx('readwrite', (s) => s.delete(id));
