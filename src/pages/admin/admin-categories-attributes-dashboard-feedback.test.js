import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: async () => "test-token" } },
  RTDB_URL: "https://test-rtdb.example",
  getRtdbUrl: () => "https://test-rtdb.example",
}));

import AdminAttributesPage from "@/pages/admin/AdminAttributesPage";
import AdminCategoriesPage from "@/pages/admin/AdminCategoriesPage";
import AdminDashboardPage from "@/pages/admin/AdminDashboardPage";
import { createSampleCatalog } from "@/data/sample-catalog";

function ok(data) {
  return { ok: true, status: 200, text: async () => JSON.stringify(data) };
}

function fail(message, status = 400) {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify({ error: message }),
  };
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

function renderPage(ui) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

function patchCatalogs(fetchMock) {
  return fetchMock.mock.calls
    .filter(([, opts]) => opts?.method === "PATCH")
    .map(([, opts]) => JSON.parse(opts.body).catalog);
}

function mockDeferredWriteCatalog(
  initialCatalog,
  { deferInvalidation = false } = {}
) {
  let currentCatalog = initialCatalog;
  let seenPatch = false;
  let invalidationCount = 0;
  const patchDeferred = createDeferred();
  const invalidationDeferred = createDeferred();

  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, options = {}) => {
      const method = options.method || "GET";
      if (method === "PATCH") {
        seenPatch = true;
        if (options.body) {
          try {
            const parsed = JSON.parse(options.body);
            if (parsed?.catalog) currentCatalog = parsed.catalog;
          } catch {
            // ignore malformed mock body
          }
        }
        return patchDeferred.promise;
      }
      if (method === "GET" && seenPatch && deferInvalidation) {
        invalidationCount += 1;
        if (invalidationCount === 1) {
          return invalidationDeferred.promise;
        }
      }
      return ok(currentCatalog);
    });

  return {
    fetchMock,
    patchDeferred,
    invalidationDeferred,
    getCurrentCatalog: () => currentCatalog,
    getInvalidationCount: () => invalidationCount,
  };
}

async function expectBlockingOverlay() {
  const overlay = await screen.findByTestId("admin-save-overlay");
  expect(overlay).toHaveClass("fixed", "inset-0", "z-[100]", "bg-stone-950/25");
  const spinner = within(overlay).getByTestId("admin-save-spinner");
  expect(spinner).toHaveAttribute("role", "status");
  expect(spinner).toHaveAttribute("aria-label", "İşlem yapılıyor");
  return overlay;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AdminCategoriesPage save spinner and toasts", () => {
  it("shows blocking overlay during Yeni Kategori save and invalidation, blocks Escape and duplicate submits, and shows toast on success", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminCategoriesPage />);
    await screen.findByText("Örnek Koleksiyon");

    fireEvent.click(screen.getByRole("button", { name: "Yeni Kategori" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Yeni Kategori")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByTestId("admin-category-name"), {
      target: { value: "Özel Koleksiyon" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    const callsDuringPatch = fetchMock.mock.calls.length;
    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Kaydet",
      })
    );
    fireEvent.submit(screen.getByTestId("admin-category-form"));
    expect(fetchMock.mock.calls).toHaveLength(callsDuringPatch);
    expect(patchCatalogs(fetchMock)).toHaveLength(1);

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Kategori kaydedildi.")).toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Kategori başarıyla kaydedildi."
    );
    expect(patchCatalogs(fetchMock)).toHaveLength(1);
  });

  it("shows blocking overlay during Kategoriyi düzenle PUT save, blocks Escape and duplicate submits, and shows toast on success", async () => {
    const { fetchMock, patchDeferred, getCurrentCatalog } =
      mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminCategoriesPage />);
    await screen.findByText("Örnek Koleksiyon");

    fireEvent.click(screen.getAllByRole("button", { name: "Düzenle" })[1]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Kategoriyi düzenle")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByTestId("admin-category-name"), {
      target: { value: "Klasik Seri Güncel" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.submit(screen.getByTestId("admin-category-form"));
    expect(patchCatalogs(fetchMock)).toHaveLength(1);

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Kategori kaydedildi.")).toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Kategori başarıyla kaydedildi."
    );
    expect(patchCatalogs(fetchMock)).toHaveLength(1);
  });

  it("shows no overlay or toast on opening or cancelling Kategoriyi Sil, shows overlay during DELETE and invalidation, and shows toast on success", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminCategoriesPage />);
    await screen.findByText("Örnek Koleksiyon");

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const cancelDialog = await screen.findByRole("alertdialog");
    expect(
      within(cancelDialog).getByText("Kategoriyi Sil")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(
      within(cancelDialog).getByRole("button", { name: "Vazgeç" })
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(patchCatalogs(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Sil" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Kategori başarıyla silindi."
    );
  });

  it("unmounts overlay, keeps modal open with error, and renders no toast when category save fails", async () => {
    const { patchDeferred } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminCategoriesPage />);
    await screen.findByText("Örnek Koleksiyon");

    fireEvent.click(screen.getByRole("button", { name: "Yeni Kategori" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByTestId("admin-category-name"), {
      target: { value: "Hatalı Kategori" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Kategori kaydedilemedi."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    const openDialog = screen.getByRole("dialog");
    expect(
      within(openDialog).getByText("Kategori kaydedilemedi.")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("unmounts overlay, renders error on page, and renders no toast when category deletion fails", async () => {
    const { patchDeferred } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminCategoriesPage />);
    await screen.findByText("Örnek Koleksiyon");

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Sil" }));

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Kategori silinemedi."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("Kategori silinemedi.")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });
});

describe("AdminAttributesPage save spinner and toasts", () => {
  it("shows blocking overlay during Yeni Nitelik save and invalidation, blocks Escape and duplicate submits, and shows toast on success", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminAttributesPage />);
    await screen.findByText("Renk");

    fireEvent.click(screen.getByRole("button", { name: "Yeni Nitelik" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Yeni Nitelik")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByTestId("admin-attribute-name"), {
      target: { value: "Doku" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    const callsDuringPatch = fetchMock.mock.calls.length;
    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Kaydet",
      })
    );
    fireEvent.submit(screen.getByTestId("admin-attribute-form"));
    expect(fetchMock.mock.calls).toHaveLength(callsDuringPatch);
    expect(patchCatalogs(fetchMock)).toHaveLength(1);

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Nitelik kaydedildi.")).toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Nitelik başarıyla kaydedildi."
    );
    expect(patchCatalogs(fetchMock)).toHaveLength(1);
  });

  it("shows blocking overlay during Niteliği düzenle PUT save, blocks Escape and duplicate submits, and shows toast on success", async () => {
    const { fetchMock, patchDeferred, getCurrentCatalog } =
      mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminAttributesPage />);
    await screen.findByText("Renk");

    fireEvent.click(screen.getAllByRole("button", { name: "Düzenle" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Niteliği düzenle")).toBeInTheDocument();

    fireEvent.change(within(dialog).getByTestId("admin-attribute-name"), {
      target: { value: "Renk Seçimi" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.submit(screen.getByTestId("admin-attribute-form"));
    expect(patchCatalogs(fetchMock)).toHaveLength(1);

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Nitelik kaydedildi.")).toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Nitelik başarıyla kaydedildi."
    );
    expect(patchCatalogs(fetchMock)).toHaveLength(1);
  });

  it("shows no overlay or toast on opening or cancelling Niteliği Sil, shows overlay during DELETE and invalidation, and shows toast on success", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminAttributesPage />);
    await screen.findByText("Renk");

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const cancelDialog = await screen.findByRole("alertdialog");
    expect(within(cancelDialog).getByText("Niteliği Sil")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(
      within(cancelDialog).getByRole("button", { name: "Vazgeç" })
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(patchCatalogs(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Sil" }));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Nitelik başarıyla silindi."
    );
  });

  it("unmounts overlay, keeps modal open with error, and renders no toast when attribute save fails", async () => {
    const { patchDeferred } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminAttributesPage />);
    await screen.findByText("Renk");

    fireEvent.click(screen.getByRole("button", { name: "Yeni Nitelik" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByTestId("admin-attribute-name"), {
      target: { value: "Hatalı Nitelik" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Nitelik kaydedilemedi."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    const openDialog = screen.getByRole("dialog");
    expect(
      within(openDialog).getByText("Nitelik kaydedilemedi.")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("unmounts overlay, renders error on page, and renders no toast when attribute deletion fails", async () => {
    const { patchDeferred } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminAttributesPage />);
    await screen.findByText("Renk");

    fireEvent.click(screen.getAllByRole("button", { name: "Sil" })[0]);
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Sil" }));

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Nitelik silinemedi."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("Nitelik silinemedi.")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });
});

describe("AdminDashboardPage save spinner and toasts", () => {
  it("shows blocking overlay across file read, PUT /api/admin/catalog, and invalidation for JSON İçe Aktar, then renders inline message and toast", async () => {
    const catalog = createSampleCatalog();
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(catalog, { deferInvalidation: true });

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    const fileTextDeferred = createDeferred();
    const file = { text: () => fileTextDeferred.promise };
    fireEvent.change(screen.getByTestId("admin-import-json"), {
      target: { files: [file] },
    });

    await expectBlockingOverlay();
    expect(patchCatalogs(fetchMock)).toHaveLength(0);

    const imported = { ...catalog, products: [] };
    await act(async () => {
      fileTextDeferred.resolve(JSON.stringify(imported));
    });
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-dashboard-message")).toHaveTextContent(
      "Katalog içe aktarıldı."
    );
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Katalog başarıyla içe aktarıldı."
    );
  });

  it("shows blocking overlay during Örnek Verileri Yükle and invalidation, then renders inline message and toast", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    fireEvent.click(screen.getByTestId("admin-load-sample"));

    await expectBlockingOverlay();
    await waitFor(() => expect(patchCatalogs(fetchMock)).toHaveLength(1));

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-dashboard-message")).toHaveTextContent(
      "Örnek veriler yüklendi."
    );
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Örnek veriler başarıyla yüklendi."
    );
  });

  it("shows no overlay or toast on opening or cancelling Kataloğu Sıfırla, shows overlay during empty reset and invalidation, and renders inline message and toast", async () => {
    const {
      fetchMock,
      patchDeferred,
      invalidationDeferred,
      getCurrentCatalog,
      getInvalidationCount,
    } = mockDeferredWriteCatalog(createSampleCatalog(), {
      deferInvalidation: true,
    });

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    fireEvent.click(screen.getByTestId("admin-reset-empty"));
    const cancelDialog = await screen.findByRole("alertdialog");
    expect(
      within(cancelDialog).getByText("Kataloğu Sıfırla")
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(
      within(cancelDialog).getByRole("button", { name: "Vazgeç" })
    );
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(patchCatalogs(fetchMock)).toHaveLength(0);

    fireEvent.click(screen.getByTestId("admin-reset-empty"));
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: "Sıfırla" })
    );

    await expectBlockingOverlay();
    await waitFor(() => {
      const patches = patchCatalogs(fetchMock);
      expect(patches).toHaveLength(1);
      expect(patches[0].products).toEqual([]);
      expect(patches[0].categories).toEqual([]);
    });

    await act(async () => {
      patchDeferred.resolve(ok(getCurrentCatalog()));
    });
    await waitFor(() => expect(getInvalidationCount()).toBe(1));
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      invalidationDeferred.resolve(ok(getCurrentCatalog()));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-dashboard-message")).toHaveTextContent(
      "Katalog sıfırlandı."
    );
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Katalog başarıyla sıfırlandı."
    );
  });

  it("exports catalog.json without rendering overlay or making non-GET fetch calls and immediately shows toast", async () => {
    const catalog = createSampleCatalog();
    const { fetchMock } = mockDeferredWriteCatalog(catalog);
    if (typeof URL.createObjectURL !== "function") {
      URL.createObjectURL = vi.fn(() => "blob:mock-catalog");
    }
    if (typeof URL.revokeObjectURL !== "function") {
      URL.revokeObjectURL = vi.fn();
    }
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-catalog");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");
    fetchMock.mockClear();

    fireEvent.click(screen.getByTestId("admin-export-json"));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    const nonGetCalls = fetchMock.mock.calls.filter(
      ([, opts]) => (opts?.method || "GET") !== "GET"
    );
    expect(nonGetCalls).toHaveLength(0);
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "JSON başarıyla dışa aktarıldı."
    );
  });

  it("unmounts overlay, renders error message, and shows no toast when imported file is invalid JSON", async () => {
    const { fetchMock } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    const fileTextDeferred = createDeferred();
    const file = { text: () => fileTextDeferred.promise };
    fireEvent.change(screen.getByTestId("admin-import-json"), {
      target: { files: [file] },
    });

    await expectBlockingOverlay();

    await act(async () => {
      fileTextDeferred.resolve("{gecersiz json");
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByTestId("admin-dashboard-message").textContent.trim()
    ).not.toBe("");
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(patchCatalogs(fetchMock)).toHaveLength(0);
  });

  it("unmounts overlay, renders error message, and shows no toast when PUT /api/admin/catalog fails", async () => {
    const catalog = createSampleCatalog();
    const { patchDeferred } = mockDeferredWriteCatalog(catalog);

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    const file = { text: async () => JSON.stringify(catalog) };
    fireEvent.change(screen.getByTestId("admin-import-json"), {
      target: { files: [file] },
    });

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Katalog içe aktarılamadı."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-dashboard-message")).toHaveTextContent(
      "Katalog içe aktarılamadı."
    );
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("unmounts overlay, renders error message, and shows no toast when POST /api/admin/reset fails", async () => {
    const { patchDeferred } = mockDeferredWriteCatalog(createSampleCatalog());

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");

    fireEvent.click(screen.getByTestId("admin-load-sample"));

    await expectBlockingOverlay();

    await act(async () => {
      patchDeferred.resolve(fail("Sıfırlama başarısız."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-dashboard-message")).toHaveTextContent(
      "Sıfırlama başarısız."
    );
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("performs a safe no-op without overlay, toast, or fetch when admin-import-json fires change with empty files", async () => {
    const catalog = createSampleCatalog();
    let initialLoaded = false;
    const unexpectedGet = createDeferred();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => {
        if (!initialLoaded) {
          initialLoaded = true;
          return ok(catalog);
        }
        return unexpectedGet.promise;
      });

    renderPage(<AdminDashboardPage />);
    await screen.findByTestId("admin-metric-products");
    fetchMock.mockClear();

    fireEvent.change(screen.getByTestId("admin-import-json"), {
      target: { files: [] },
    });

    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    await act(async () => {});

    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("admin-dashboard-message")
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-load-sample")).not.toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      unexpectedGet.resolve(ok(catalog));
    });
  });
});
