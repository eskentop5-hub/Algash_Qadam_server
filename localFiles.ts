// Файлы-подтверждения храним только в IndexedDB этого телефона. На сервер и в ИИ они не уходят:
// на дипломах и сертификатах есть ФИО, иногда ИИН и фото, а это лишние персональные данные несовершеннолетнего.
const DB = 'fs-files';
const STORE = 'files';
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function putFile(id: string, f: Blob) {
  const db = await open();
  await new Promise<void>((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(f, id); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
export async function getFile(id: string): Promise<Blob | undefined> {
  const db = await open();
  return new Promise((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).get(id); r.onsuccess = () => res(r.result as Blob | undefined); r.onerror = () => rej(r.error); });
}
export async function delFile(id: string) {
  const db = await open();
  await new Promise<void>((res) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(id); t.oncomplete = () => res(); t.onerror = () => res(); });
}
export async function clearFiles() {
  try { indexedDB.deleteDatabase(DB); } catch { /* */ }
}
