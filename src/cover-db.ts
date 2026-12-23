/** 封面图存在 IndexedDB，避免 base64 撑爆 localStorage（约 5MB 上限）。 */
const DB = 'read-isle-covers';
const STORE = 'covers';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') {
      rej(new Error('no indexedDB'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
  return dbp;
}

export async function putCover(ref: string, dataUrl: string): Promise<void> {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(dataUrl, ref);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function getCover(ref?: string): Promise<string | null> {
  if (!ref) return null;
  try {
    const db = await open();
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(ref);
      r.onsuccess = () => res((r.result as string) || null);
      r.onerror = () => rej(r.error);
    });
  } catch {
    return null;
  }
}

export async function delCover(ref?: string): Promise<void> {
  if (!ref) return;
  try {
    const db = await open();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(ref);
  } catch {
    // 忽略 IndexedDB 不可用时的清理失败
  }
}

export const coverCache = new Map<string, string>();

export async function resolveCover(b?: { coverRef?: string; cover?: string | null }): Promise<string | null> {
  const ref = b?.coverRef;
  if (ref) {
    if (coverCache.has(ref)) return coverCache.get(ref) ?? null;
    const data = await getCover(ref);
    if (data) {
      coverCache.set(ref, data);
      return data;
    }
    return null;
  }
  return b?.cover || null;
}

/** 每次渲染后把封面占位 img 填上已解析的图片数据。 */
export async function hydrateCovers(): Promise<void> {
  const nodes = document.querySelectorAll<HTMLImageElement>('img[data-cover-ref]');
  for (const img of Array.from(nodes)) {
    const ref = img.dataset.coverRef;
    const src = await resolveCover({ coverRef: ref });
    if (src) img.src = src;
  }
}

export async function imageToDataURL(file: File, maxSide = 700, quality = 0.62): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}
