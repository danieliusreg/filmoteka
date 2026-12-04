/** Uploaded poster images, stored as Blobs in IndexedDB (no dependencies). */

const DB_NAME = "filmoteka";
const STORE = "posters";
let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("indexedDB unavailable"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        const result = fn(store);
        t.oncomplete = () => resolve(result?.result ?? result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const putPoster = (id, blob) => tx("readwrite", (s) => s.put(blob, id));
export const getPoster = (id) => tx("readonly", (s) => s.get(id));
export const deletePoster = (id) => tx("readwrite", (s) => s.delete(id));
export const clearPosters = () => tx("readwrite", (s) => s.clear());
export const listPosterIds = () => tx("readonly", (s) => s.getAllKeys());

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Downscales an image file to at most `maxWidth` px wide JPEG/WebP so that
 * uploads stay small. Rejects non-images.
 */
export async function resizeImage(file, { maxWidth = 400, quality = 0.85 } = {}) {
  if (!file || !/^image\//.test(file.type)) throw new Error("notImage");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("notImage"));
      i.src = url;
    });
    const scale = Math.min(1, maxWidth / img.naturalWidth);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(img, 0, 0, w, h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("notImage");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
