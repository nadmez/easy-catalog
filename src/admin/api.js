import {
  addAttribute,
  addCategory,
  addProduct,
  createEmptyCatalog,
  removeAttribute,
  removeCategory,
  removeProduct,
  replaceSiteSettings,
  updateAttribute,
  updateCategory,
  updateProduct,
  validateAndNormalizeCatalog,
} from "@/data/catalog-validation.js";
import { createSampleCatalog } from "@/data/sample-catalog.js";
import { setCachedCatalog } from "@/lib/catalog-cache";
import { auth, getRtdbUrl } from "@/lib/firebase";

function createApiError(message, status = 400, data = null) {
  const error = new Error(message);
  error.status = status;
  error.data = data;
  return error;
}

async function readResponseData(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

async function readRemoteCatalog(rtdbUrl) {
  const response = await fetch(`${rtdbUrl}/catalog.json`, {
    cache: "no-store",
  });
  const data = await readResponseData(response);
  if (!response.ok) {
    throw createApiError(
      data?.error || "Katalog yüklenemedi.",
      response.status,
      data
    );
  }
  return data;
}

async function writeRemoteCatalog(rtdbUrl, catalog) {
  const token = await auth?.currentUser?.getIdToken?.();
  if (!token) {
    throw createApiError("Oturum açmanız gerekiyor.", 401);
  }

  const version = new Date().toISOString();
  const nextCatalog = { ...catalog, version };
  const response = await fetch(
    `${rtdbUrl}/.json?auth=${encodeURIComponent(token)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        catalogVersion: version,
        catalog: nextCatalog,
      }),
    }
  );
  const data = await readResponseData(response);
  if (!response.ok) {
    throw createApiError(
      data?.error || "Katalog kaydedilemedi.",
      response.status,
      data
    );
  }
  await setCachedCatalog(version, nextCatalog);
  return nextCatalog;
}

function assertValidMutation(result) {
  if (!result?.ok || !result.catalog) {
    const message = result?.errors?.[0] || "Doğrulama hatası.";
    throw createApiError(message, 400, {
      error: message,
      errors: result?.errors || [message],
    });
  }
  return result.catalog;
}

export async function adminFetch(path, options = {}) {
  const rtdbUrl = getRtdbUrl();
  if (!rtdbUrl) {
    throw createApiError("Firebase veritabanı adresi tanımlı değil.", 500);
  }

  const method = (
    options.method || (options.body ? "POST" : "GET")
  ).toUpperCase();
  const body = options.body;

  if (method === "GET" && path === "/api/admin/catalog") {
    return readRemoteCatalog(rtdbUrl);
  }

  if (method === "PUT" && path === "/api/admin/catalog") {
    const nextCatalog = assertValidMutation(validateAndNormalizeCatalog(body));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  if (method === "POST" && path === "/api/admin/reset") {
    const raw =
      body?.mode === "sample" ? createSampleCatalog() : createEmptyCatalog();
    const nextCatalog = assertValidMutation(validateAndNormalizeCatalog(raw));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  if (method === "PUT" && path === "/api/admin/site-settings") {
    const current = await readRemoteCatalog(rtdbUrl);
    const nextCatalog = assertValidMutation(replaceSiteSettings(current, body));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  if (method === "POST" && path === "/api/admin/categories") {
    const current = await readRemoteCatalog(rtdbUrl);
    const nextCatalog = assertValidMutation(addCategory(current, body));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  const categoryMatch = path.match(/^\/api\/admin\/categories\/(\d+)$/);
  if (categoryMatch) {
    const id = Number(categoryMatch[1]);
    const current = await readRemoteCatalog(rtdbUrl);
    if (method === "PUT") {
      const nextCatalog = assertValidMutation(
        updateCategory(current, id, body)
      );
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
    if (method === "DELETE") {
      const nextCatalog = assertValidMutation(removeCategory(current, id));
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
  }

  if (method === "POST" && path === "/api/admin/attributes") {
    const current = await readRemoteCatalog(rtdbUrl);
    const nextCatalog = assertValidMutation(addAttribute(current, body));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  const attributeMatch = path.match(/^\/api\/admin\/attributes\/([^/]+)$/);
  if (attributeMatch) {
    const slug = decodeURIComponent(attributeMatch[1]);
    const current = await readRemoteCatalog(rtdbUrl);
    if (method === "PUT") {
      const nextCatalog = assertValidMutation(
        updateAttribute(current, slug, body)
      );
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
    if (method === "DELETE") {
      const nextCatalog = assertValidMutation(removeAttribute(current, slug));
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
  }

  if (method === "POST" && path === "/api/admin/products") {
    const current = await readRemoteCatalog(rtdbUrl);
    const nextCatalog = assertValidMutation(addProduct(current, body));
    return writeRemoteCatalog(rtdbUrl, nextCatalog);
  }

  const productMatch = path.match(/^\/api\/admin\/products\/(\d+)$/);
  if (productMatch) {
    const id = Number(productMatch[1]);
    const current = await readRemoteCatalog(rtdbUrl);
    if (method === "PUT") {
      const nextCatalog = assertValidMutation(updateProduct(current, id, body));
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
    if (method === "DELETE") {
      const nextCatalog = assertValidMutation(removeProduct(current, id));
      return writeRemoteCatalog(rtdbUrl, nextCatalog);
    }
  }

  throw createApiError(`Desteklenmeyen istek: ${method} ${path}`, 404);
}

export async function invalidateStorefrontCatalog(queryClient) {
  await queryClient.invalidateQueries({ queryKey: ["admin-catalog"] });
  await queryClient.invalidateQueries({ queryKey: ["catalog"] });
  await queryClient.invalidateQueries({ queryKey: ["products"] });
}
