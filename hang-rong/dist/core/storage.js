/**
 * core/storage.ts — IndexedDB cho save/feed/chat cache, fallback localStorage.
 * Save chính vẫn ở localStorage (đồng bộ, đọc ngay lúc boot); IndexedDB giữ
 * bản sao + cache xã hội, kiểm chứng được qua probe.
 */
const DB_NAME = "hangrong-db";
const STORE = "kv";
function openDb() {
    return new Promise((resolve) => {
        try {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        }
        catch {
            resolve(null);
        }
    });
}
export async function idbSet(key, value) {
    const db = await openDb();
    if (!db) {
        try {
            localStorage.setItem(`idb-fallback:${key}`, JSON.stringify(value));
            return true;
        }
        catch {
            return false;
        }
    }
    return new Promise((resolve) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => { db.close(); resolve(false); };
    });
}
export async function idbGet(key) {
    const db = await openDb();
    if (!db) {
        try {
            const raw = localStorage.getItem(`idb-fallback:${key}`);
            return raw ? JSON.parse(raw) : null;
        }
        catch {
            return null;
        }
    }
    return new Promise((resolve) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => { db.close(); resolve(req.result ?? null); };
        req.onerror = () => { db.close(); resolve(null); };
    });
}
