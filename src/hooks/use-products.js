import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { API_CATALOG_PATH, apiUrl } from "@/api/endpoints.js";
import { indexCatalog, queryProducts } from "@/data/catalog-query";
import { getCachedCatalog, setCachedCatalog } from "@/lib/catalog-cache";
import { getRtdbUrl } from "@/lib/firebase";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function fetchCatalogJson(url) {
  const response = await fetch(url, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch catalog.json: HTTP ${response.status} ${response.statusText || ""}`.trim()
    );
  }
  return response.json();
}

async function fetchRemoteCatalogVersion(rtdbUrl) {
  try {
    const response = await fetch(`${rtdbUrl}/catalogVersion.json`, {
      cache: "no-store",
    });
    if (!response.ok) {
      return { ok: false, version: null };
    }
    const value = await response.json();
    return {
      ok: true,
      version: typeof value === "string" && value.length > 0 ? value : null,
    };
  } catch {
    return { ok: false, version: null };
  }
}

export function catalogQueryOptions() {
  return {
    queryKey: ["catalog"],
    staleTime: Infinity,
    queryFn: async () => {
      const rtdbUrl = getRtdbUrl();
      if (!rtdbUrl) {
        const json = await fetchCatalogJson(apiUrl(API_CATALOG_PATH));
        return indexCatalog(json);
      }

      if (!globalThis.indexedDB) {
        const json = await fetchCatalogJson(`${rtdbUrl}/catalog.json`);
        return indexCatalog(json);
      }

      const [cached, versionCheck] = await Promise.all([
        getCachedCatalog(),
        fetchRemoteCatalogVersion(rtdbUrl),
      ]);

      if (
        cached &&
        versionCheck.version !== null &&
        cached.version === versionCheck.version
      ) {
        return indexCatalog(cached.catalog);
      }

      let json;
      try {
        json = await fetchCatalogJson(`${rtdbUrl}/catalog.json`);
      } catch (error) {
        if (cached && !versionCheck.ok) {
          return indexCatalog(cached.catalog);
        }
        throw error;
      }

      if (isPlainObject(json)) {
        const versionToCache =
          versionCheck.version ??
          (typeof json.version === "string" && json.version.length > 0
            ? json.version
            : null);
        if (versionToCache !== null) {
          await setCachedCatalog(versionToCache, json);
        }
      }

      return indexCatalog(json);
    },
  };
}

export function useCatalog() {
  return useQuery(catalogQueryOptions());
}

function normalizeProductQueryParams(params = {}) {
  const safe = params && typeof params === "object" ? params : {};
  const rawPage = Number(safe.page);
  const rawPerPage = Number(safe.perPage);

  return {
    categorySlug:
      typeof safe.categorySlug === "string" ? safe.categorySlug.trim() : "",
    inStockOnly: safe.inStockOnly === true,
    sort:
      typeof safe.sort === "string" && safe.sort.trim().length > 0
        ? safe.sort.trim()
        : "en-yeni",
    page:
      Number.isFinite(rawPage) && Math.floor(rawPage) >= 1
        ? Math.floor(rawPage)
        : 1,
    perPage: Number.isFinite(rawPerPage) && rawPerPage > 0 ? rawPerPage : 12,
    search: typeof safe.search === "string" ? safe.search.trim() : "",
    attributes:
      safe.attributes && typeof safe.attributes === "object"
        ? safe.attributes
        : {},
  };
}

export function useProducts(params = {}) {
  const queryClient = useQueryClient();
  const normalizedParams = normalizeProductQueryParams(params);

  return useQuery({
    queryKey: ["products", normalizedParams],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const indexedCatalog = await queryClient.query({
        ...catalogQueryOptions(),
        staleTime: "static",
      });
      return queryProducts(indexedCatalog, normalizedParams);
    },
  });
}
