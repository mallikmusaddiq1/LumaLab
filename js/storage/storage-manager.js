window.LumaLab = window.LumaLab || {};

window.LumaLab.Storage = (function () {
  const DB_NAME = 'lumalab_db';
  const DB_STORE = 'kv';
  const ORIGINAL_FILE = 'lumalab_original.bin';
  const META_KEY = 'tmi_meta';

  let dbPromise = null;

  function isNative() {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) || {};
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          dbPromise = null;
          reject(new Error('IndexedDB timeout'));
        }
      }, 1500);

      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          dbPromise = null;
          reject(new Error('IndexedDB blocked'));
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(db);
        } else {
          db.close();
        }
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          dbPromise = null;
          reject(req.error);
        }
      };
    });
    return dbPromise;
  }

  async function idbGet(key) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).get(key);
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        const raw = localStorage.getItem('ll_' + key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      if (!(value instanceof Blob)) {
        try {
          localStorage.setItem('ll_' + key, JSON.stringify(value));
        } catch {}
      }
    }
  }

  async function idbDel(key) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {}
    try {
      localStorage.removeItem('ll_' + key);
    } catch {}
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function base64ToBlob(b64, mime) {
    const res = await fetch(`data:${mime || 'application/octet-stream'};base64,${b64}`);
    return res.blob();
  }

  async function getOpfsRoot() {
    if (!navigator.storage || !navigator.storage.getDirectory) return null;
    try {
      return await navigator.storage.getDirectory();
    } catch {
      return null;
    }
  }

  async function init() {
    if (!isNative() && navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(() => {});
    }
  }

  async function setItem(key, value) {
    if (isNative() && getPlugins().Filesystem) {
      try {
        await getPlugins().Filesystem.writeFile({
          path: `ll_${key}.json`,
          data: JSON.stringify(value),
          directory: 'DATA',
          encoding: 'utf8'
        });
        return;
      } catch {}
    }
    await idbSet(key, value);
  }

  async function getItem(key) {
    if (isNative() && getPlugins().Filesystem) {
      try {
        const res = await getPlugins().Filesystem.readFile({
          path: `ll_${key}.json`,
          directory: 'DATA',
          encoding: 'utf8'
        });
        if (res && typeof res.data === 'string') {
          return JSON.parse(res.data);
        }
      } catch {}
    }
    return await idbGet(key);
  }

  async function removeItem(key) {
    if (isNative() && getPlugins().Filesystem) {
      try {
        await getPlugins().Filesystem.deleteFile({
          path: `ll_${key}.json`,
          directory: 'DATA'
        });
      } catch {}
    }
    await idbDel(key);
  }

  async function saveOriginalBlob(blob) {
    const mime = blob.type || 'image/png';
    if (isNative() && getPlugins().Filesystem) {
      try {
        const b64 = await blobToBase64(blob);
        await getPlugins().Filesystem.writeFile({
          path: ORIGINAL_FILE,
          data: b64,
          directory: 'DATA'
        });
        await setItem(META_KEY, { mime, size: blob.size, storage: 'capacitor' });
        return;
      } catch {}
    }

    const opfs = await getOpfsRoot();
    if (opfs) {
      try {
        const handle = await opfs.getFileHandle(ORIGINAL_FILE, { create: true });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        await setItem(META_KEY, { mime, size: blob.size, storage: 'opfs' });
        await idbDel('tmi');
        return;
      } catch {}
    }

    await idbSet('tmi', blob);
    await setItem(META_KEY, { mime, size: blob.size, storage: 'idb' });
  }

  async function loadOriginalBlob() {
    const meta = await getItem(META_KEY);

    if (isNative() && getPlugins().Filesystem) {
      try {
        const res = await getPlugins().Filesystem.readFile({
          path: ORIGINAL_FILE,
          directory: 'DATA'
        });
        if (res && res.data) {
          return await base64ToBlob(res.data, meta && meta.mime);
        }
      } catch {}
    }

    if (meta && meta.storage === 'opfs') {
      const opfs = await getOpfsRoot();
      if (opfs) {
        try {
          const handle = await opfs.getFileHandle(ORIGINAL_FILE);
          const file = await handle.getFile();
          const buf = await file.arrayBuffer();
          return new Blob([buf], { type: meta.mime || file.type || 'image/png' });
        } catch {}
      }
    }

    const stored = await idbGet('tmi');
    if (stored instanceof Blob) return stored;
    return null;
  }

  async function deleteOriginalBlob() {
    if (isNative() && getPlugins().Filesystem) {
      try {
        await getPlugins().Filesystem.deleteFile({ path: ORIGINAL_FILE, directory: 'DATA' });
      } catch {}
    }
    const opfs = await getOpfsRoot();
    if (opfs) {
      try {
        await opfs.removeEntry(ORIGINAL_FILE);
      } catch {}
    }
    await removeItem(META_KEY);
    await idbDel('tmi');
  }

  async function saveExportBlob(blob, fileName) {
    if (isNative() && getPlugins().Filesystem) {
      const { Filesystem, Share } = getPlugins();
      const b64 = await blobToBase64(blob);
      let writtenUri = null;
      try {
        const docRes = await Filesystem.writeFile({
          path: `LumaLab/${fileName}`,
          data: b64,
          directory: 'DOCUMENTS',
          recursive: true
        });
        writtenUri = docRes && docRes.uri;
      } catch {
        const cacheRes = await Filesystem.writeFile({
          path: fileName,
          data: b64,
          directory: 'CACHE'
        });
        writtenUri = cacheRes && cacheRes.uri;
      }
      if (Share && writtenUri) {
        await Share.share({
          title: fileName,
          url: writtenUri,
          dialogTitle: 'Save or Share Export'
        }).catch(() => {});
      }
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = fileName;
    a.href = url;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return {
    init,
    isNative,
    setItem,
    getItem,
    removeItem,
    saveOriginalBlob,
    loadOriginalBlob,
    deleteOriginalBlob,
    saveExportBlob
  };
})();