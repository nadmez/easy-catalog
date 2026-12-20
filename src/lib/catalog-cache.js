const DB_NAME = "catalog-site-cache";
const DB_VERSION = 1;
const STORE_NAME = "catalog";
const CACHE_KEY = "current";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

function isOptionalArray(value) {
  return value === undefined || Array.isArray(value);
}

function isValidCachedRecord(record) {
  if (!isPlainObject(record) || !isNonEmptyString(record.version)) {
    return false;
  }
  const { catalog } = record;
  if (!isPlainObject(catalog)) {
    return false;
  }
  return (
    isOptionalArray(catalog.categories) &&
    isOptionalArray(catalog.attributes) &&
    isOptionalArray(catalog.products)
  );
}

function openDb() {
  const idb = globalThis.indexedDB;
  if (!idb || typeof idb.open !== "function") {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (db) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };

    let req;
    try {
      req = idb.open(DB_NAME, DB_VERSION);
    } catch {
      finish(null);
      return;
    }

    req.onupgradeneeded = () => {
      try {
        const db = req.result;
        if (db && !db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      } catch {
        finish(null);
      }
    };

    req.onsuccess = () => {
      const db = req.result || null;
      if (settled) {
        db?.close?.();
        return;
      }
      finish(db);
    };

    req.onerror = () => {
      finish(null);
    };

    req.onblocked = () => {
      finish(null);
    };
  });
}

async function runStoreOperation(mode, operate) {
  const db = await openDb();
  if (!db) {
    return { ok: false, dbOpened: false, value: undefined };
  }

  let closed = false;
  const closeDb = () => {
    if (!closed) {
      closed = true;
      try {
        db.close();
      } catch {
        // Ignore close errors so cache failures remain non-fatal.
      }
    }
  };

  return new Promise((resolve) => {
    let settled = false;
    let reqFailed = false;
    let resultValue;

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      closeDb();
      resolve({ ok, dbOpened: true, value: resultValue });
    };

    let tx;
    try {
      tx = db.transaction(STORE_NAME, mode);
      tx.oncomplete = () => finish(!reqFailed);
      tx.onabort = () => finish(false);
      tx.onerror = () => finish(false);

      const store = tx.objectStore(STORE_NAME);
      const req = operate(store);
      req.onsuccess = () => {
        resultValue = req.result;
      };
      req.onerror = () => {
        reqFailed = true;
      };
    } catch {
      try {
        tx?.abort?.();
      } catch {
        // Ignore abort errors when cleaning up failed transaction startup.
      }
      finish(false);
    }
  });
}

export async function clearCachedCatalog() {
  await runStoreOperation("readwrite", (store) => store.delete(CACHE_KEY));
}

export async function setCachedCatalog(version, catalog) {
  if (!isNonEmptyString(version) || !isPlainObject(catalog)) {
    return;
  }
  await runStoreOperation("readwrite", (store) =>
    store.put({ version, catalog }, CACHE_KEY)
  );
}

export async function getCachedCatalog() {
  const result = await runStoreOperation("readonly", (store) =>
    store.get(CACHE_KEY)
  );
  if (!result.dbOpened) {
    return null;
  }
  if (!result.ok) {
    await clearCachedCatalog();
    return null;
  }
  if (result.value === undefined) {
    return null;
  }
  if (!isValidCachedRecord(result.value)) {
    await clearCachedCatalog();
    return null;
  }
  return {
    version: result.value.version,
    catalog: result.value.catalog,
  };
}
