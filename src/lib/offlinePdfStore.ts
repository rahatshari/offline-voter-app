/**
 * Dedicated offline IndexedDB store for original EC voter-list PDF binaries,
 * enabling instant offline "মূল পৃষ্ঠা" (Original PDF Page) viewing & auto-zooming
 * to any voter's exact bounding box without slowing down startup village loading.
 */

const PDF_DB_NAME = 'voter_offline_pdfs_db';
const PDF_DB_VERSION = 1;
const PDF_STORE_NAME = 'pdfs';

export interface StoredOfflinePdf {
  fileId: string;
  fileName: string;
  blob: Blob;
  savedAt: number;
}

const memoryPdfFallback = new Map<string, StoredOfflinePdf>();

function openPdfDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PDF_DB_NAME, PDF_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PDF_STORE_NAME)) {
          db.createObjectStore(PDF_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflinePdfFile(
  fileId: string,
  fileName: string,
  blob: Blob
): Promise<boolean> {
  if (!fileId || !blob) return false;
  const record: StoredOfflinePdf = {
    fileId,
    fileName: fileName || `${fileId}.pdf`,
    blob,
    savedAt: Date.now(),
  };
  memoryPdfFallback.set(fileId, record);

  const db = await openPdfDb();
  if (!db) return true;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_STORE_NAME, 'readwrite');
      tx.objectStore(PDF_STORE_NAME).put(record, fileId);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve(true);
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve(false);
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(false);
    }
  });
}

export async function loadOfflinePdfFile(fileId: string): Promise<StoredOfflinePdf | null> {
  if (!fileId) return null;
  const cached = memoryPdfFallback.get(fileId);
  if (cached) return cached;

  const db = await openPdfDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_STORE_NAME, 'readonly');
      const req = tx.objectStore(PDF_STORE_NAME).get(fileId);
      req.onsuccess = () => {
        const val = req.result as StoredOfflinePdf | undefined;
        if (val && val.blob) {
          memoryPdfFallback.set(fileId, val);
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve(null);
    }
  });
}

/**
 * Removes stored PDF binaries no longer referenced by any active village.
 */
export async function pruneUnusedOfflinePdfFiles(activeFileIds: Set<string>): Promise<void> {
  for (const key of Array.from(memoryPdfFallback.keys())) {
    if (!activeFileIds.has(key)) {
      memoryPdfFallback.delete(key);
    }
  }

  const db = await openPdfDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PDF_STORE_NAME, 'readwrite');
      const store = tx.objectStore(PDF_STORE_NAME);
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = keysReq.result || [];
        for (const k of keys) {
          const id = String(k);
          if (!activeFileIds.has(id)) {
            store.delete(k);
          }
        }
      };
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {}
      resolve();
    }
  });
}
