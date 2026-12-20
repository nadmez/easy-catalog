import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { indexCatalog } from "@/data/catalog-query";
import { createSampleCatalog } from "@/data/sample-catalog";

const TEST_RTDB_URL =
  "https://demo-default-rtdb.europe-west1.firebasedatabase.app";
const CACHE_DB_NAME = "catalog-site-cache";
const CACHE_DB_VERSION = 1;
const CACHE_STORE_NAME = "catalog";
const CACHE_KEY = "current";
const CATALOG_CACHE_MODULE = "@/lib/catalog-cache";

function importModule(moduleId) {
  return import(moduleId);
}

function importCatalogCache() {
  return importModule(CATALOG_CACHE_MODULE);
}

const mockGetIdToken = vi.fn(async () => "test-id-token");
const mockFirebase = {
  auth: {
    currentUser: {
      uid: "admin-1",
      getIdToken: mockGetIdToken,
    },
  },
  getRtdbUrl: () =>
    (import.meta.env.VITE_FIREBASE_DATABASE_URL || "").replace(/\/+$/, ""),
};

vi.mock("@/lib/firebase", () => mockFirebase);

const hadOriginalIndexedDB = "indexedDB" in globalThis;
const originalIndexedDBDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  "indexedDB"
);

function cloneValue(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      if (typeof listener !== "function") return;
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    _dispatch(type, target) {
      const event = { type, target, currentTarget: target };
      const handler = target[`on${type}`];
      if (typeof handler === "function") {
        handler.call(target, event);
      }
      const registered = listeners.get(type);
      if (registered) {
        for (const fn of [...registered]) {
          fn.call(target, event);
        }
      }
    },
  };
}

function createInMemoryIndexedDb() {
  const databases = new Map();
  const openCalls = [];
  const connections = [];
  const transactions = [];
  const operations = [];
  const createStoreCalls = [];
  const failures = {
    open: null,
    get: null,
    put: null,
    delete: null,
  };

  function consumeFailure(kind) {
    const rule = failures[kind];
    if (!rule) return null;
    if (rule.once) {
      failures[kind] = null;
    }
    return rule.mode;
  }

  function ensureDatabaseState(name) {
    if (!databases.has(name)) {
      databases.set(name, {
        version: 0,
        stores: new Map(),
      });
    }
    return databases.get(name);
  }

  const indexedDB = {
    open(name, version = 1) {
      openCalls.push({ name, version });

      const openFailure = consumeFailure("open");
      if (openFailure === "sync-throw") {
        throw new Error("Simulated synchronous IndexedDB open error");
      }

      const openReq = {
        ...createEventTarget(),
        result: undefined,
        error: null,
        readyState: "pending",
      };

      if (openFailure === "blocked") {
        queueMicrotask(() => {
          openReq._dispatch("blocked", openReq);
        });
        return openReq;
      }

      if (openFailure === "error") {
        queueMicrotask(() => {
          openReq.readyState = "done";
          openReq.error = new Error("Simulated IndexedDB open error");
          openReq._dispatch("error", openReq);
        });
        return openReq;
      }

      const dbState = ensureDatabaseState(name);
      const connectionRecord = {
        name,
        version,
        closed: false,
        closeCalls: 0,
        closedAfterTxSettled: null,
        activeTransactions: [],
      };
      connections.push(connectionRecord);

      const objectStoreNames = {
        get length() {
          return dbState.stores.size;
        },
        contains(storeName) {
          return dbState.stores.has(storeName);
        },
        includes(storeName) {
          return dbState.stores.has(storeName);
        },
        item(index) {
          return Array.from(dbState.stores.keys())[index] ?? null;
        },
        [Symbol.iterator]() {
          return dbState.stores.keys();
        },
      };

      const db = {
        name,
        get version() {
          return dbState.version;
        },
        objectStoreNames,
        createObjectStore(storeName) {
          createStoreCalls.push({ dbName: name, storeName });
          if (dbState.stores.has(storeName)) {
            throw new Error(
              `ConstraintError: object store "${storeName}" already exists`
            );
          }
          dbState.stores.set(storeName, new Map());
          return { name: storeName };
        },
        close() {
          connectionRecord.closed = true;
          connectionRecord.closeCalls += 1;
          connectionRecord.closedAfterTxSettled =
            connectionRecord.activeTransactions.every((tx) => tx.settled);
        },
        transaction(storeNames, mode = "readonly") {
          if (connectionRecord.closed) {
            throw new Error("InvalidStateError: database connection is closed");
          }
          const normalizedStores = Array.isArray(storeNames)
            ? storeNames
            : [storeNames];
          for (const storeName of normalizedStores) {
            if (!dbState.stores.has(storeName)) {
              throw new Error(
                `NotFoundError: object store "${storeName}" was not found`
              );
            }
          }

          const txRecord = {
            dbName: name,
            storeNames: normalizedStores,
            mode,
            settled: false,
            completed: false,
            aborted: false,
          };
          transactions.push(txRecord);
          connectionRecord.activeTransactions.push(txRecord);

          const pendingMutations = [];
          const tx = {
            ...createEventTarget(),
            mode,
            error: null,
            db,
            abort() {
              if (txRecord.settled) return;
              txRecord.settled = true;
              txRecord.aborted = true;
              tx.error = tx.error || new Error("AbortError");
              queueMicrotask(() => {
                tx._dispatch("abort", tx);
              });
            },
            objectStore(storeName) {
              if (!normalizedStores.includes(storeName)) {
                throw new Error(
                  `NotFoundError: store "${storeName}" is not in transaction scope`
                );
              }

              function scheduleOperation(type, key, value) {
                if (
                  (type === "put" || type === "delete") &&
                  mode !== "readwrite"
                ) {
                  throw new Error(
                    `ReadOnlyError: cannot run "${type}" in "${mode}" transaction`
                  );
                }

                operations.push({ type, storeName, key, value });
                const req = {
                  ...createEventTarget(),
                  result: undefined,
                  error: null,
                  readyState: "pending",
                };

                const opFailure = consumeFailure(type);
                if (opFailure === "req-error") {
                  queueMicrotask(() => {
                    const err = new Error(`Simulated ${type} request error`);
                    req.readyState = "done";
                    req.error = err;
                    tx.error = err;
                    req._dispatch("error", req);
                    queueMicrotask(() => {
                      if (txRecord.settled) return;
                      txRecord.settled = true;
                      txRecord.aborted = true;
                      tx._dispatch("error", tx);
                      tx._dispatch("abort", tx);
                    });
                  });
                  return req;
                }

                if (opFailure === "tx-error") {
                  queueMicrotask(() => {
                    const err = new Error(
                      `Simulated ${type} transaction error`
                    );
                    tx.error = err;
                    txRecord.settled = true;
                    txRecord.aborted = true;
                    tx._dispatch("error", tx);
                    tx._dispatch("abort", tx);
                  });
                  return req;
                }

                if (opFailure === "tx-abort") {
                  queueMicrotask(() => {
                    const err = new Error(
                      `Simulated ${type} transaction abort`
                    );
                    tx.error = err;
                    txRecord.settled = true;
                    txRecord.aborted = true;
                    tx._dispatch("abort", tx);
                  });
                  return req;
                }

                if (type === "put") {
                  pendingMutations.push({
                    type: "put",
                    storeName,
                    key,
                    value: cloneValue(value),
                  });
                } else if (type === "delete") {
                  pendingMutations.push({
                    type: "delete",
                    storeName,
                    key,
                  });
                }

                queueMicrotask(() => {
                  if (txRecord.aborted) return;
                  const storeMap = dbState.stores.get(storeName);
                  if (type === "get") {
                    const raw = storeMap.has(key)
                      ? storeMap.get(key)
                      : undefined;
                    req.result =
                      raw !== undefined ? cloneValue(raw) : undefined;
                  } else if (type === "put") {
                    req.result = key;
                  } else if (type === "delete") {
                    req.result = undefined;
                  }
                  req.readyState = "done";
                  req._dispatch("success", req);

                  queueMicrotask(() => {
                    if (txRecord.settled) return;
                    for (const mutation of pendingMutations) {
                      const targetStore = dbState.stores.get(
                        mutation.storeName
                      );
                      if (mutation.type === "put") {
                        targetStore.set(mutation.key, mutation.value);
                      } else if (mutation.type === "delete") {
                        targetStore.delete(mutation.key);
                      }
                    }
                    txRecord.settled = true;
                    txRecord.completed = true;
                    tx._dispatch("complete", tx);
                  });
                });

                return req;
              }

              return {
                name: storeName,
                get(key) {
                  return scheduleOperation("get", key);
                },
                put(value, key) {
                  return scheduleOperation("put", key, value);
                },
                delete(key) {
                  return scheduleOperation("delete", key);
                },
              };
            },
          };

          return tx;
        },
      };

      queueMicrotask(() => {
        if (dbState.version < version) {
          dbState.version = version;
          openReq.result = db;
          openReq._dispatch("upgradeneeded", openReq);
        }
        queueMicrotask(() => {
          openReq.readyState = "done";
          openReq.result = db;
          openReq._dispatch("success", openReq);
        });
      });

      return openReq;
    },
  };

  return {
    indexedDB,
    openCalls,
    connections,
    transactions,
    operations,
    createStoreCalls,
    setFailure(kind, mode, { once = false } = {}) {
      failures[kind] = mode ? { mode, once } : null;
    },
    seedRaw(
      key,
      value,
      {
        dbName = CACHE_DB_NAME,
        version = CACHE_DB_VERSION,
        storeName = CACHE_STORE_NAME,
      } = {}
    ) {
      const dbState = ensureDatabaseState(dbName);
      if (dbState.version < version) {
        dbState.version = version;
      }
      if (!dbState.stores.has(storeName)) {
        dbState.stores.set(storeName, new Map());
      }
      dbState.stores.get(storeName).set(key, value);
    },
    precreateStoreWithoutUpgrade(
      storeName = CACHE_STORE_NAME,
      dbName = CACHE_DB_NAME
    ) {
      const dbState = ensureDatabaseState(dbName);
      dbState.version = 0;
      dbState.stores.set(storeName, new Map());
    },
    getRaw(
      key = CACHE_KEY,
      { dbName = CACHE_DB_NAME, storeName = CACHE_STORE_NAME } = {}
    ) {
      return databases.get(dbName)?.stores.get(storeName)?.get(key);
    },
    hasKey(
      key = CACHE_KEY,
      { dbName = CACHE_DB_NAME, storeName = CACHE_STORE_NAME } = {}
    ) {
      return Boolean(databases.get(dbName)?.stores.get(storeName)?.has(key));
    },
  };
}

function installIndexedDbStub() {
  const controller = createInMemoryIndexedDb();
  Object.defineProperty(globalThis, "indexedDB", {
    value: controller.indexedDB,
    configurable: true,
    writable: true,
  });
  return controller;
}

function jsonResponse(data, status = 200, statusText = "") {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => (data === undefined ? "" : JSON.stringify(data)),
    json: async () => data,
  };
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockFirebase.auth.currentUser = {
    uid: "admin-1",
    getIdToken: mockGetIdToken,
  };
  mockGetIdToken.mockResolvedValue("test-id-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mockGetIdToken.mockReset();

  if (hadOriginalIndexedDB && originalIndexedDBDescriptor) {
    Object.defineProperty(globalThis, "indexedDB", originalIndexedDBDescriptor);
  } else {
    delete globalThis.indexedDB;
  }
});

describe("src/lib/catalog-cache.js", () => {
  it("opens 'catalog-site-cache' (v1), creates the 'catalog' store on upgrade when missing, closes db per operation, and returns null when empty", async () => {
    const idb = installIndexedDbStub();
    const { getCachedCatalog, setCachedCatalog, clearCachedCatalog } =
      await importCatalogCache();

    expect(typeof getCachedCatalog).toBe("function");
    expect(typeof setCachedCatalog).toBe("function");
    expect(typeof clearCachedCatalog).toBe("function");

    const initial = await getCachedCatalog();
    expect(initial).toBeNull();
    expect(idb.openCalls).toEqual([
      { name: CACHE_DB_NAME, version: CACHE_DB_VERSION },
    ]);
    expect(idb.createStoreCalls).toEqual([
      { dbName: CACHE_DB_NAME, storeName: CACHE_STORE_NAME },
    ]);
    expect(idb.connections).toHaveLength(1);
    expect(idb.connections[0].closed).toBe(true);
    expect(idb.connections[0].closedAfterTxSettled).toBe(true);
  });

  it("checks objectStoreNames.contains('catalog') during onupgradeneeded instead of recreating an existing store", async () => {
    const idb = installIndexedDbStub();
    idb.precreateStoreWithoutUpgrade(CACHE_STORE_NAME, CACHE_DB_NAME);

    const { getCachedCatalog } = await importCatalogCache();
    const cached = await getCachedCatalog();

    expect(cached).toBeNull();
    expect(idb.createStoreCalls).toHaveLength(0);
    expect(idb.connections[0].closed).toBe(true);
  });

  it("stores raw { version, catalog } under key 'current' preserving untrimmed version as-is, awaits tx.oncomplete, and closes db on every operation", async () => {
    const idb = installIndexedDbStub();
    const { getCachedCatalog, setCachedCatalog, clearCachedCatalog } =
      await importCatalogCache();

    const rawCatalog = createSampleCatalog();
    const untrimmedVersion = "  2026-12-18T08:00:00.000Z  ";

    await setCachedCatalog(untrimmedVersion, rawCatalog);

    expect(idb.transactions).toHaveLength(1);
    expect(idb.transactions[0].mode).toBe("readwrite");
    expect(idb.transactions[0].completed).toBe(true);
    expect(idb.connections[0].closed).toBe(true);

    const storedRaw = idb.getRaw(CACHE_KEY);
    expect(storedRaw).toEqual({
      version: untrimmedVersion,
      catalog: rawCatalog,
    });
    expect(storedRaw.catalog.productsBySlug).toBeUndefined();

    const readBack = await getCachedCatalog();
    expect(readBack).toEqual({
      version: untrimmedVersion,
      catalog: rawCatalog,
    });
    expect(idb.connections[1].closed).toBe(true);

    idb.seedRaw("unrelated-key", { keep: true });
    await clearCachedCatalog();

    expect(idb.transactions[2].mode).toBe("readwrite");
    expect(idb.transactions[2].completed).toBe(true);
    expect(idb.connections[2].closed).toBe(true);
    expect(idb.hasKey(CACHE_KEY)).toBe(false);
    expect(idb.hasKey("unrelated-key")).toBe(true);

    expect(await getCachedCatalog()).toBeNull();
  });

  it("accepts a cached catalog object whose optional categories/attributes/products arrays are omitted (as in empty Firebase RTDB nodes)", async () => {
    installIndexedDbStub();
    const { getCachedCatalog, setCachedCatalog } = await importCatalogCache();

    const minimalRtdbCatalog = {
      version: "2026-12-18T09:00:00.000Z",
      siteSettings: { siteName: "Minimal Mağaza" },
    };

    await setCachedCatalog(minimalRtdbCatalog.version, minimalRtdbCatalog);
    expect(await getCachedCatalog()).toEqual({
      version: minimalRtdbCatalog.version,
      catalog: minimalRtdbCatalog,
    });
  });

  it("skips writing when setCachedCatalog receives an empty/non-string version or a null/primitive/array catalog", async () => {
    const idb = installIndexedDbStub();
    const { setCachedCatalog } = await importCatalogCache();
    const validCatalog = createSampleCatalog();

    await setCachedCatalog("", validCatalog);
    await setCachedCatalog(null, validCatalog);
    await setCachedCatalog(undefined, validCatalog);
    await setCachedCatalog(123, validCatalog);
    await setCachedCatalog("v1", null);
    await setCachedCatalog("v1", undefined);
    await setCachedCatalog("v1", []);
    await setCachedCatalog("v1", "not-an-object");
    await setCachedCatalog("v1", 42);

    expect(idb.hasKey(CACHE_KEY)).toBe(false);
  });

  it("explicitly deletes malformed records under 'current' via clearCachedCatalog() and resolves to null", async () => {
    const idb = installIndexedDbStub();
    const { getCachedCatalog } = await importCatalogCache();
    const validCatalog = createSampleCatalog();

    const malformedRecords = [
      null,
      "corrupt-string",
      42,
      ["array-record"],
      { catalog: validCatalog },
      { version: "", catalog: validCatalog },
      { version: 999, catalog: validCatalog },
      { version: "v1" },
      { version: "v1", catalog: null },
      { version: "v1", catalog: "not-object" },
      { version: "v1", catalog: [] },
      {
        version: "v1",
        catalog: { ...validCatalog, categories: "not-an-array" },
      },
      {
        version: "v1",
        catalog: { ...validCatalog, attributes: { invalid: true } },
      },
      {
        version: "v1",
        catalog: { ...validCatalog, products: null },
      },
    ];

    for (const malformed of malformedRecords) {
      idb.operations.length = 0;
      idb.seedRaw(CACHE_KEY, malformed);
      expect(idb.hasKey(CACHE_KEY)).toBe(true);

      const result = await getCachedCatalog();
      expect(result).toBeNull();
      expect(idb.hasKey(CACHE_KEY)).toBe(false);
      expect(
        idb.operations.some(
          (op) =>
            op.type === "delete" &&
            op.storeName === CACHE_STORE_NAME &&
            op.key === CACHE_KEY
        )
      ).toBe(true);
    }

    expect(idb.connections.every((conn) => conn.closed)).toBe(true);
  });

  it("attempts to delete 'current' via clearCachedCatalog() and resolves to null when get('current') fires onerror or readonly tx aborts", async () => {
    const idb = installIndexedDbStub();
    const { getCachedCatalog } = await importCatalogCache();

    for (const failureMode of ["req-error", "tx-abort"]) {
      idb.operations.length = 0;
      idb.seedRaw(CACHE_KEY, {
        version: "v1",
        catalog: createSampleCatalog(),
      });
      idb.setFailure("get", failureMode, { once: true });

      const result = await getCachedCatalog();
      expect(result).toBeNull();
      expect(idb.hasKey(CACHE_KEY)).toBe(false);
      expect(
        idb.operations.some(
          (op) =>
            op.type === "delete" &&
            op.storeName === CACHE_STORE_NAME &&
            op.key === CACHE_KEY
        )
      ).toBe(true);
    }

    expect(idb.connections.every((conn) => conn.closed)).toBe(true);
  });

  it("resolves cleanly without throwing when globalThis.indexedDB is undefined", async () => {
    delete globalThis.indexedDB;
    const { getCachedCatalog, setCachedCatalog, clearCachedCatalog } =
      await importCatalogCache();

    await expect(getCachedCatalog()).resolves.toBeNull();
    await expect(
      setCachedCatalog("v1", createSampleCatalog())
    ).resolves.toBeUndefined();
    await expect(clearCachedCatalog()).resolves.toBeUndefined();
  });

  it("treats indexedDB.open onblocked as a non-fatal cache miss without hanging", async () => {
    const idb = installIndexedDbStub();
    idb.setFailure("open", "blocked");
    const { getCachedCatalog, setCachedCatalog, clearCachedCatalog } =
      await importCatalogCache();

    await expect(getCachedCatalog()).resolves.toBeNull();
    await expect(
      setCachedCatalog("v1", createSampleCatalog())
    ).resolves.toBeUndefined();
    await expect(clearCachedCatalog()).resolves.toBeUndefined();
  });

  it("catches open errors (sync throw or onerror) and readwrite transaction errors (req.onerror, tx.onerror, tx.onabort), closing db and resolving", async () => {
    const idb = installIndexedDbStub();
    const { getCachedCatalog, setCachedCatalog, clearCachedCatalog } =
      await importCatalogCache();
    const sample = createSampleCatalog();

    for (const openFailure of ["sync-throw", "error"]) {
      idb.setFailure("open", openFailure);
      await expect(getCachedCatalog()).resolves.toBeNull();
      await expect(setCachedCatalog("v1", sample)).resolves.toBeUndefined();
      await expect(clearCachedCatalog()).resolves.toBeUndefined();
    }
    idb.setFailure("open", null);

    for (const writeFailure of ["req-error", "tx-error", "tx-abort"]) {
      idb.setFailure("put", writeFailure, { once: true });
      await expect(setCachedCatalog("v1", sample)).resolves.toBeUndefined();

      idb.setFailure("delete", writeFailure, { once: true });
      await expect(clearCachedCatalog()).resolves.toBeUndefined();
    }

    expect(idb.connections.every((conn) => conn.closed)).toBe(true);
  });
});

describe("src/hooks/use-products.js with IndexedDB version-checked cache", () => {
  it("bypasses IndexedDB and /catalogVersion.json when VITE_FIREBASE_DATABASE_URL is empty, fetching local /data/catalog.json", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "");
    const idb = installIndexedDbStub();
    idb.seedRaw(CACHE_KEY, {
      version: "cached-v1",
      catalog: createSampleCatalog(),
    });

    const localCatalog = {
      ...createSampleCatalog(),
      version: "local-v1",
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(localCatalog));

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const options = catalogQueryOptions();
    expect(options.queryKey).toEqual(["catalog"]);
    expect(options.staleTime).toBe(Infinity);

    const result = await options.queryFn();
    expect(idb.openCalls).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:4173/data/catalog.json",
      { cache: "no-store" }
    );
    expect(result.version).toBe("local-v1");
    expect(result.productsBySlug).toBeInstanceOf(Map);
  });

  it("skips /catalogVersion.json and fetches ${rtdbUrl}/catalog.json directly when globalThis.indexedDB is undefined", async () => {
    delete globalThis.indexedDB;
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", `${TEST_RTDB_URL}/`);

    const remoteCatalog = createSampleCatalog();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(remoteCatalog));

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const result = await catalogQueryOptions().queryFn();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
      cache: "no-store",
    });
    expect(result.productsById.size).toBe(remoteCatalog.products.length);
  });

  it("starts getCachedCatalog() and fetch('${rtdbUrl}/catalogVersion.json', { cache: 'no-store' }) concurrently via Promise.all", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();
    const sample = createSampleCatalog();
    idb.seedRaw(CACHE_KEY, { version: "v-concurrent", catalog: sample });

    const deferredVersion = createDeferred();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return deferredVersion.promise;
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const queryPromise = catalogQueryOptions().queryFn();
    queryPromise.catch(() => {});

    await Promise.resolve();

    // Both IndexedDB open and fetch(/catalogVersion.json) must have started
    // while both async operations are still in flight.
    expect(idb.openCalls).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${TEST_RTDB_URL}/catalogVersion.json`,
      { cache: "no-store" }
    );

    deferredVersion.resolve(jsonResponse("v-concurrent"));
    const indexed = await queryPromise;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(indexed.productsBySlug.size).toBe(sample.products.length);
  });

  it("hydrates from IndexedDB without fetching /catalog.json when cached.version strictly matches /catalogVersion.json", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    installIndexedDbStub();

    const { setCachedCatalog } = await importCatalogCache();
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    const cachedCatalog = createSampleCatalog();
    await setCachedCatalog("2026-12-18T10:00:00.000Z", cachedCatalog);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("2026-12-18T10:00:00.000Z");
        }
        throw new Error(`Should not fetch ${url} on warm cache hit`);
      });

    const indexed = await catalogQueryOptions().queryFn();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${TEST_RTDB_URL}/catalogVersion.json`,
      { cache: "no-store" }
    );
    expect(indexed).toEqual(indexCatalog(cachedCatalog));
  });

  it("fetches /catalog.json on cold IndexedDB, awaits setCachedCatalog with remoteVersion (or json.version fallback), and returns indexCatalog(json)", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();

    const remoteCatalog = {
      ...createSampleCatalog(),
      version: "json-version-v1",
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("remote-version-v2");
        }
        if (url === `${TEST_RTDB_URL}/catalog.json`) {
          return jsonResponse(remoteCatalog);
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const indexed = await catalogQueryOptions().queryFn();

    expect(fetchMock).toHaveBeenCalledWith(
      `${TEST_RTDB_URL}/catalogVersion.json`,
      { cache: "no-store" }
    );
    expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
      cache: "no-store",
    });
    expect(idb.getRaw(CACHE_KEY)).toEqual({
      version: "remote-version-v2",
      catalog: remoteCatalog,
    });
    expect(indexed).toEqual(indexCatalog(remoteCatalog));
  });

  it("overwrites IndexedDB when cached.version mismatches remoteVersion, comparing raw untrimmed strings strictly (whitespace differences do not match)", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();

    const { setCachedCatalog } = await importCatalogCache();
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    const staleCatalog = createSampleCatalog();
    const updatedCatalog = {
      ...createSampleCatalog(),
      version: "v1 ",
      products: [createSampleCatalog().products[0]],
    };

    await setCachedCatalog("v1", staleCatalog);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("v1 ");
        }
        if (url === `${TEST_RTDB_URL}/catalog.json`) {
          return jsonResponse(updatedCatalog);
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

    const indexed = await catalogQueryOptions().queryFn();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
      cache: "no-store",
    });
    expect(idb.getRaw(CACHE_KEY)).toEqual({
      version: "v1 ",
      catalog: updatedCatalog,
    });
    expect(indexed.products).toHaveLength(1);
  });

  it("deletes malformed IndexedDB record, fetches fresh /catalog.json, and re-caches valid payload", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();

    idb.seedRaw(CACHE_KEY, {
      version: "v1",
      catalog: { products: "corrupted-products-field" },
    });

    const freshCatalog = { ...createSampleCatalog(), version: "v1" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("v1");
        }
        if (url === `${TEST_RTDB_URL}/catalog.json`) {
          return jsonResponse(freshCatalog);
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const indexed = await catalogQueryOptions().queryFn();

    expect(
      idb.operations.some((op) => op.type === "delete" && op.key === CACHE_KEY)
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
      cache: "no-store",
    });
    expect(idb.getRaw(CACHE_KEY)).toEqual({
      version: "v1",
      catalog: freshCatalog,
    });
    expect(indexed.productsById.size).toBe(freshCatalog.products.length);
  });

  it("treats null, empty string, or non-string /catalogVersion.json values as a miss and caches using json.version when valid", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();
    const { setCachedCatalog } = await importCatalogCache();
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    for (const invalidRemoteVersion of [null, "", 12345, { v: "1" }]) {
      await setCachedCatalog("old-v1", createSampleCatalog());

      const freshCatalog = {
        ...createSampleCatalog(),
        version: "fallback-json-v2",
      };
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (url) => {
          if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
            return jsonResponse(invalidRemoteVersion);
          }
          if (url === `${TEST_RTDB_URL}/catalog.json`) {
            return jsonResponse(freshCatalog);
          }
          throw new Error(`Unexpected URL: ${url}`);
        });

      const indexed = await catalogQueryOptions().queryFn();

      expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
        cache: "no-store",
      });
      expect(idb.getRaw(CACHE_KEY)).toEqual({
        version: "fallback-json-v2",
        catalog: freshCatalog,
      });
      expect(indexed.version).toBe("fallback-json-v2");
      fetchMock.mockRestore();
    }
  });

  it("skips setCachedCatalog() and returns indexCatalog(json) when /catalog.json returns HTTP 200 with null or a non-object/array value", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);

    for (const emptyPayload of [null, [], "primitive-payload"]) {
      const idb = installIndexedDbStub();
      vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("v1");
        }
        if (url === `${TEST_RTDB_URL}/catalog.json`) {
          return jsonResponse(emptyPayload);
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const { catalogQueryOptions } = await importModule(
        "@/hooks/use-products"
      );
      const indexed = await catalogQueryOptions().queryFn();

      expect(idb.hasKey(CACHE_KEY)).toBe(false);
      expect(idb.operations.some((op) => op.type === "put")).toBe(false);
      expect(indexed).toEqual(indexCatalog(emptyPayload));
      vi.restoreAllMocks();
    }
  });

  it("skips setCachedCatalog() and returns indexCatalog(json) when neither remote catalogVersion nor json.version is a non-empty string", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();

    const versionlessCatalog = {
      categories: createSampleCatalog().categories,
      attributes: createSampleCatalog().attributes,
      products: createSampleCatalog().products,
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
        return jsonResponse(null);
      }
      if (url === `${TEST_RTDB_URL}/catalog.json`) {
        return jsonResponse(versionlessCatalog);
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const indexed = await catalogQueryOptions().queryFn();

    expect(idb.hasKey(CACHE_KEY)).toBe(false);
    expect(idb.operations.some((op) => op.type === "put")).toBe(false);
    expect(indexed.productsById.size).toBe(versionlessCatalog.products.length);
  });

  it("returns indexCatalog(cached.catalog) as an offline fallback when both /catalogVersion.json and /catalog.json fail and valid cache exists", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    installIndexedDbStub();

    const { setCachedCatalog } = await importCatalogCache();
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    const cachedCatalog = createSampleCatalog();
    await setCachedCatalog("offline-v1", cachedCatalog);

    // Case 1: Network rejection on both requests
    const networkFetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const fromNetworkFailure = await catalogQueryOptions().queryFn();
    expect(fromNetworkFailure).toEqual(indexCatalog(cachedCatalog));
    networkFetch.mockRestore();

    // Case 2: HTTP !response.ok on both requests
    const httpErrorFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ error: "Unavailable" }, 503));
    const fromHttpFailure = await catalogQueryOptions().queryFn();
    expect(fromHttpFailure).toEqual(indexCatalog(cachedCatalog));
    httpErrorFetch.mockRestore();
  });

  it("throws an Error (including HTTP status on !response.ok) instead of serving known-outdated cache when /catalogVersion.json returns a new version and /catalog.json fails", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    installIndexedDbStub();

    const { setCachedCatalog } = await importCatalogCache();
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");
    await setCachedCatalog("v1-old", createSampleCatalog());

    const httpFetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("v2-new");
        }
        return jsonResponse({ error: "Bad Gateway" }, 502, "Bad Gateway");
      });

    await expect(catalogQueryOptions().queryFn()).rejects.toThrow(/502/);
    httpFetch.mockRestore();

    const netFetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse("v2-new");
        }
        throw new TypeError("Network dropped during catalog download");
      });

    await expect(catalogQueryOptions().queryFn()).rejects.toThrow(
      /Network dropped/
    );
    netFetch.mockRestore();
  });

  it("throws an Error (with HTTP status when !response.ok) when no valid cached catalog exists and fetching /catalog.json fails", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    installIndexedDbStub();

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    const httpFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        jsonResponse({ error: "Service Unavailable" }, 503, "Unavailable")
      );
    await expect(catalogQueryOptions().queryFn()).rejects.toThrow(/503/);
    httpFetch.mockRestore();

    const netFetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new TypeError("Offline with cold cache"));
    await expect(catalogQueryOptions().queryFn()).rejects.toThrow(
      /Offline with cold cache/
    );
    netFetch.mockRestore();
  });

  it("recovers gracefully without hanging or rejecting when IndexedDB is blocked or setCachedCatalog encounters a write failure", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();
    const sample = createSampleCatalog();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
        return jsonResponse(sample.version);
      }
      return jsonResponse(sample);
    });

    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    idb.setFailure("open", "blocked");
    const fromBlocked = await catalogQueryOptions().queryFn();
    expect(fromBlocked.productsById.size).toBe(sample.products.length);

    idb.setFailure("open", null);
    idb.setFailure("put", "tx-abort", { once: true });
    const fromQuotaAbort = await catalogQueryOptions().queryFn();
    expect(fromQuotaAbort.productsById.size).toBe(sample.products.length);
  });

  it("deduplicates concurrent useCatalog() and useProducts() queries in TanStack React Query and preserves keepPreviousData across filter changes", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    installIndexedDbStub();

    const { setCachedCatalog } = await importCatalogCache();
    const { useCatalog, useProducts } = await import("@/hooks/use-products");

    const sample = createSampleCatalog();
    await setCachedCatalog(sample.version, sample);

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url) => {
        if (url === `${TEST_RTDB_URL}/catalogVersion.json`) {
          return jsonResponse(sample.version);
        }
        throw new Error(`Unexpected fetch to ${url}`);
      });

    const queryClient = createTestQueryClient();
    const wrapper = ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result, rerender } = renderHook(
      ({ params }) => ({
        catalogA: useCatalog(),
        catalogB: useCatalog(),
        products: useProducts(params),
      }),
      {
        wrapper,
        initialProps: {
          params: { categorySlug: "ornek-koleksiyon", sort: "fiyat-artan" },
        },
      }
    );

    await waitFor(() => {
      expect(result.current.catalogA.isSuccess).toBe(true);
      expect(result.current.catalogB.isSuccess).toBe(true);
      expect(result.current.products.isSuccess).toBe(true);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.products.data.items.map((p) => p.id)).toEqual([
      102, 101, 103,
    ]);

    rerender({
      params: {
        categorySlug: "ornek-koleksiyon",
        inStockOnly: true,
        sort: "fiyat-artan",
      },
    });

    await waitFor(() => {
      expect(result.current.products.data.items.map((p) => p.id)).toEqual([
        102, 101,
      ]);
    });

    // Session cache (staleTime: Infinity) ensures no additional version checks
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("src/admin/api.js IndexedDB write-through and direct GET", () => {
  it("fetches GET /api/admin/catalog directly from RTDB /catalog.json without reading IndexedDB", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();
    idb.seedRaw(CACHE_KEY, {
      version: "stale-cached-version",
      catalog: { ...createSampleCatalog(), products: [] },
    });

    const remoteSample = createSampleCatalog();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse(remoteSample));

    const { adminFetch } = await import("@/admin/api");
    const result = await adminFetch("/api/admin/catalog");

    expect(idb.openCalls).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledWith(`${TEST_RTDB_URL}/catalog.json`, {
      cache: "no-store",
    });
    expect(result).toEqual(remoteSample);
  });

  it("awaits setCachedCatalog(version, nextCatalog) before resolving across all admin mutation routes and hydrates storefront cache on invalidation", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();

    let remoteCatalog = createSampleCatalog();
    let remoteVersion = remoteCatalog.version;

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (url, opts = {}) => {
        const method = (opts.method || "GET").toUpperCase();
        if (method === "GET" && url === `${TEST_RTDB_URL}/catalog.json`) {
          return jsonResponse(remoteCatalog);
        }
        if (
          method === "GET" &&
          url === `${TEST_RTDB_URL}/catalogVersion.json`
        ) {
          return jsonResponse(remoteVersion);
        }
        if (method === "PATCH") {
          const body = JSON.parse(opts.body);
          remoteVersion = body.catalogVersion;
          remoteCatalog = body.catalog;
          return jsonResponse(body);
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      });

    const { adminFetch, invalidateStorefrontCatalog } =
      await import("@/admin/api");
    const { catalogQueryOptions } = await importModule("@/hooks/use-products");

    async function expectWriteThrough(promise) {
      const updated = await promise;
      expect(typeof updated.version).toBe("string");
      expect(updated.version.length).toBeGreaterThan(0);
      expect(updated.version).toBe(remoteVersion);
      // Synchronous check on backing store proves setCachedCatalog was awaited
      expect(idb.getRaw(CACHE_KEY)).toEqual({
        version: updated.version,
        catalog: updated,
      });
      return updated;
    }

    await expectWriteThrough(
      adminFetch("/api/admin/categories", {
        method: "POST",
        body: { name: "Yeni Kategori" },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/categories/1", {
        method: "PUT",
        body: { name: "Güncellenmiş Koleksiyon" },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/categories/6", {
        method: "DELETE",
      })
    );

    await expectWriteThrough(
      adminFetch("/api/admin/attributes", {
        method: "POST",
        body: { name: "Stil", terms: [{ name: "Modern" }] },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/attributes/renk", {
        method: "PUT",
        body: { name: "Gövde Rengi", slug: "renk" },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/attributes/boyut", {
        method: "DELETE",
      })
    );

    await expectWriteThrough(
      adminFetch("/api/admin/products", {
        method: "POST",
        body: {
          name: "Yeni Ürün",
          priceMin: 750,
          priceMax: 750,
          inStock: true,
        },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/products/101", {
        method: "PUT",
        body: { name: "Güncel Ürün 101" },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/products/101", {
        method: "DELETE",
      })
    );

    await expectWriteThrough(
      adminFetch("/api/admin/site-settings", {
        method: "PUT",
        body: { ...remoteCatalog.siteSettings, siteName: "Yeni Mağaza Adı" },
      })
    );
    await expectWriteThrough(
      adminFetch("/api/admin/catalog", {
        method: "PUT",
        body: { ...remoteCatalog },
      })
    );
    const finalCatalog = await expectWriteThrough(
      adminFetch("/api/admin/reset", {
        method: "POST",
        body: { mode: "sample" },
      })
    );

    // Verify invalidateStorefrontCatalog invalidates all 3 query keys and subsequent
    // storefront fetch hits warm IndexedDB without downloading /catalog.json
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    await invalidateStorefrontCatalog(queryClient);

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["admin-catalog"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["catalog"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["products"] });

    fetchMock.mockClear();
    const hydrated = await queryClient.fetchQuery(catalogQueryOptions());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${TEST_RTDB_URL}/catalogVersion.json`,
      { cache: "no-store" }
    );
    expect(hydrated.version).toBe(finalCatalog.version);
  });

  it("does not overwrite IndexedDB when an admin mutation fails validation or RTDB PATCH, and does not reject admin mutations when IndexedDB write fails", async () => {
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", TEST_RTDB_URL);
    const idb = installIndexedDbStub();
    const initialSample = createSampleCatalog();
    idb.seedRaw(CACHE_KEY, {
      version: "initial-v1",
      catalog: initialSample,
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_url, opts = {}) => {
        if ((opts.method || "GET").toUpperCase() === "PATCH") {
          return jsonResponse({ error: "Permission denied" }, 403);
        }
        return jsonResponse(initialSample);
      });

    const { adminFetch } = await import("@/admin/api");

    await expect(
      adminFetch("/api/admin/categories", {
        method: "POST",
        body: { name: "" },
      })
    ).rejects.toMatchObject({ status: 400 });
    expect(idb.getRaw(CACHE_KEY)?.version).toBe("initial-v1");

    await expect(
      adminFetch("/api/admin/reset", {
        method: "POST",
        body: { mode: "empty" },
      })
    ).rejects.toMatchObject({ status: 403 });
    expect(idb.getRaw(CACHE_KEY)?.version).toBe("initial-v1");

    // Now allow RTDB PATCH to succeed while IndexedDB put aborts
    fetchMock.mockImplementation(async (_url, opts = {}) => {
      if ((opts.method || "GET").toUpperCase() === "PATCH") {
        return jsonResponse({});
      }
      return jsonResponse(initialSample);
    });
    idb.setFailure("put", "tx-abort", { once: true });

    const updated = await adminFetch("/api/admin/reset", {
      method: "POST",
      body: { mode: "empty" },
    });
    expect(updated.products).toHaveLength(0);
  });
});
