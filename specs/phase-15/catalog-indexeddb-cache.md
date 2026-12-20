# Version-Checked IndexedDB Catalog Cache

## Summary

Persists the raw `catalog.json` payload alongside its `catalogVersion` in the browser's IndexedDB (`catalog-site-cache`) so initial app loads validate `/catalogVersion.json` concurrently with reading IndexedDB and hydrate TanStack React Query's `["catalog"]` cache from IndexedDB whenever the exact version string matches, fetching and re-caching `/catalog.json` from Firebase Realtime Database only when the cache is missing, corrupted, or outdated.

## Scope

Covers a new IndexedDB persistence helper module `src/lib/catalog-cache.js`, version-checked hydration in `src/hooks/use-products.js` (`catalogQueryOptions`), write-through IndexedDB updates after successful admin mutations in `src/admin/api.js`, and dedicated unit/integration tests in `src/lib/catalog-cache.test.js` (leaving existing test files untouched as regression suites).

## Acceptance criteria

- `src/lib/catalog-cache.js` must export `getCachedCatalog()`, `setCachedCatalog(version, catalog)`, and `clearCachedCatalog()`.
- `src/lib/catalog-cache.js` must open the IndexedDB database named `"catalog-site-cache"` (version `1`) per operation, create the `"catalog"` object store in `onupgradeneeded` when missing, persist the active record under key `"current"`, and call `db.close()` once each transaction settles.
- `setCachedCatalog(version, catalog)` must store the raw (un-indexed) catalog payload as `{ version, catalog }` (preserving `version` strictly as-is without trimming) under key `"current"` in the `"catalog"` object store when `typeof version === "string" && version.length > 0` and `catalog` is a non-null non-array object, resolving once the `readwrite` transaction completes (`tx.oncomplete`).
- `getCachedCatalog()` must resolve to `{ version, catalog }` when a valid record exists under key `"current"` in the `"catalog"` object store.
- `getCachedCatalog()` must resolve to `null` when no record exists under key `"current"` in the `"catalog"` object store.
- `clearCachedCatalog()` must delete the `"current"` entry from the `"catalog"` object store in a `readwrite` transaction and resolve once `tx.oncomplete` fires.
- `catalogQueryOptions()` in `src/hooks/use-products.js` must preserve `queryKey: ["catalog"]` and `staleTime: Infinity` so TanStack React Query's in-memory session caching, request deduplication across `useCatalog()` consumers, and derived `useProducts(params)` queries (`["products", normalizedParams]` with `placeholderData: keepPreviousData`) continue working unchanged.
- When `getRtdbUrl()` is empty (`VITE_FIREBASE_DATABASE_URL` unset or blank), `catalogQueryOptions().queryFn` must bypass IndexedDB and `/catalogVersion.json` and fetch `apiUrl(API_CATALOG_PATH)` with `{ cache: "no-store" }`, returning `indexCatalog(json)`.
- When `getRtdbUrl()` is non-empty and `globalThis.indexedDB` is available, `catalogQueryOptions().queryFn` must start `getCachedCatalog()` and `fetch("${rtdbUrl}/catalogVersion.json", { cache: "no-store" })` concurrently (`Promise.all`).
- Version comparison must compare raw untrimmed strings strictly as-is (`typeof remoteVersion === "string" && remoteVersion.length > 0 && cached.version === remoteVersion`, so leading or trailing whitespace differences do not match).
- When `getCachedCatalog()` returns a valid `{ version, catalog }` record and `${rtdbUrl}/catalogVersion.json` resolves to a non-empty string strictly equal (`===`) to `cached.version`, `catalogQueryOptions().queryFn` must not fetch `${rtdbUrl}/catalog.json` and must return `indexCatalog(cached.catalog)`.
- When `getCachedCatalog()` returns `null` (cold IndexedDB) while `getRtdbUrl()` is non-empty and `globalThis.indexedDB` is available, `catalogQueryOptions().queryFn` must fetch `${rtdbUrl}/catalog.json` with `{ cache: "no-store" }`, `await setCachedCatalog(version, json)` (using the non-empty remote `catalogVersion` string as-is, or falling back to `json.version` as-is when `typeof json?.version === "string" && json.version.length > 0`), and return `indexCatalog(json)`.
- When `getCachedCatalog()` returns a record whose `version` is not strictly equal (`!==`) to the non-empty string returned by `${rtdbUrl}/catalogVersion.json`, `catalogQueryOptions().queryFn` must fetch `${rtdbUrl}/catalog.json` with `{ cache: "no-store" }`, `await setCachedCatalog(remoteVersion, json)` to overwrite IndexedDB, and return `indexCatalog(json)`.
- When an admin mutation in `src/admin/api.js` (`PUT /api/admin/catalog`, `POST /api/admin/reset`, `PUT /api/admin/site-settings`, or category/attribute/product `POST`/`PUT`/`DELETE`) succeeds in PATCHing Firebase RTDB, `src/admin/api.js` must `await setCachedCatalog(version, nextCatalog)` with the newly stamped `version` before resolving.
- `GET /api/admin/catalog` in `src/admin/api.js` must continue fetching `${rtdbUrl}/catalog.json` directly with `{ cache: "no-store" }` without reading from IndexedDB.
- `invalidateStorefrontCatalog(queryClient)` in `src/admin/api.js` must continue invalidating `["admin-catalog"]`, `["catalog"]`, and `["products"]`.

## Edge cases and error handling

- When `globalThis.indexedDB` is `undefined` (such as environments without IndexedDB support or default `jsdom`), `getCachedCatalog()` must resolve to `null`, `setCachedCatalog()` and `clearCachedCatalog()` must resolve without throwing, and `catalogQueryOptions().queryFn` must skip `${rtdbUrl}/catalogVersion.json` and fetch `${rtdbUrl}/catalog.json` directly with `{ cache: "no-store" }`.
- When `indexedDB.open` fires `onblocked`, `openDb` must treat it as a non-fatal cache miss (resolving without hanging) so `getCachedCatalog()`, `setCachedCatalog()`, `clearCachedCatalog()`, and app startup never hang when another tab blocks the database.
- When `indexedDB.open` fires `onerror` or throws synchronously, or when a `readwrite` transaction fires `tx.onerror`, `tx.onabort`, or `req.onerror` (for example due to quota limits or private-browsing restrictions), `setCachedCatalog()` and `clearCachedCatalog()` must catch the error, close `db` if opened, and resolve without rejecting so storefront queries and admin mutations never fail due to IndexedDB errors.
- When key `"current"` in IndexedDB holds a malformed record (non-object or array record, missing or empty/non-string `version`, missing/non-object/array `catalog`, or any defined `categories`, `attributes`, or `products` field on `catalog` that is not an `Array`), `getCachedCatalog()` must explicitly delete the `"current"` entry via `clearCachedCatalog()` and resolve to `null` so `catalogQueryOptions().queryFn` fetches fresh `${rtdbUrl}/catalog.json`.
- When the IndexedDB `get("current")` request fires `onerror` (or its `readonly` transaction aborts), `getCachedCatalog()` must attempt to delete the `"current"` entry via `clearCachedCatalog()` and resolve to `null` without throwing.
- When `${rtdbUrl}/catalogVersion.json` returns `null`, `""`, or a non-string JSON value while `globalThis.indexedDB` is available, `catalogQueryOptions().queryFn` must treat the version check as a miss, fetch `${rtdbUrl}/catalog.json`, `await setCachedCatalog(json.version, json)` when `typeof json?.version === "string" && json.version.length > 0`, and return `indexCatalog(json)`.
- When `${rtdbUrl}/catalog.json` returns HTTP `200` with `null` or a non-object/array JSON value (for example an empty RTDB node), `catalogQueryOptions().queryFn` must skip `setCachedCatalog()` and return `indexCatalog(json)` directly.
- When a freshly fetched `catalog.json` object has neither a non-empty string remote `catalogVersion` nor a non-empty string `json.version`, `catalogQueryOptions().queryFn` must skip `setCachedCatalog()` and still return `indexCatalog(json)`.
- When both `${rtdbUrl}/catalogVersion.json` and `${rtdbUrl}/catalog.json` fail (network rejection or `!response.ok`) and `getCachedCatalog()` returned a valid `{ version, catalog }` record, `catalogQueryOptions().queryFn` must return `indexCatalog(cached.catalog)` as an offline fallback instead of throwing.
- When `${rtdbUrl}/catalogVersion.json` succeeds with a new non-empty version string (`remoteVersion !== cached.version`) and `${rtdbUrl}/catalog.json` fails (`!response.ok` or network error), `catalogQueryOptions().queryFn` must throw an `Error` (including the HTTP status code when `!response.ok`) rather than returning the known-outdated cached catalog.
- When no valid cached catalog exists in IndexedDB and fetching `${rtdbUrl}/catalog.json` (or fallback `apiUrl(API_CATALOG_PATH)`) fails with `!response.ok` or a network error, `catalogQueryOptions().queryFn` must throw an `Error` (including the HTTP status code when `!response.ok`) so TanStack React Query enters its error state.

## Out of scope

- Adding third-party IndexedDB wrapper libraries or `fake-indexeddb` to `package.json`.
- Trimming or normalizing version strings (raw strings are compared and stored strictly as-is).
- Persisting TanStack React Query's derived `["products", normalizedParams]` or `["admin-catalog"]` caches to IndexedDB or `localStorage`.
- Caching product images or binary assets in IndexedDB or a Service Worker.
- UI changes to storefront or admin components.

## Context / notes

- Global TanStack React Query settings live in `src/main.js` (`staleTime: Infinity`, `refetchOnWindowFocus: false`).
- Storefront catalog and product hooks live in `src/hooks/use-products.js` and `src/hooks/use-cached-catalog.js`, transforming raw catalog JSON into `Map`/`Set`-indexed structures via `indexCatalog` in `src/data/catalog-query.js`.
- Firebase RTDB URL resolution uses `getRtdbUrl()` from `src/lib/firebase.js`, and admin mutations stamp `version = new Date().toISOString()` and PATCH `{ catalogVersion: version, catalog: nextCatalog }` in `src/admin/api.js`.
- All new unit and integration tests for Phase 15 must be placed in `src/lib/catalog-cache.test.js` using a zero-dependency in-memory `indexedDB` stub that fires `req.onsuccess` and `tx.oncomplete` asynchronously via microtasks and restores `globalThis.indexedDB` in `afterEach`; existing test files (`src/hooks/catalog-hooks-and-routes.test.js`, `src/admin/api.test.js`, `src/pages/home-page-and-polish.test.js`, etc.) remain untouched as regression suites.
- All verification uses Vitest + `jsdom` + `@testing-library/react` (`pnpm test` across `src/**/*.test.js`).
