import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: async () => "test-token" } },
  RTDB_URL: "https://test-rtdb.example",
  getRtdbUrl: () => "https://test-rtdb.example",
}));

import AdminProductsPage from "@/pages/admin/AdminProductsPage";
import AdminProductEditorPage from "@/pages/admin/AdminProductEditorPage";
import AdminImageModal from "@/components/admin/AdminImageModal";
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

function mockCatalog(catalog, handler) {
  let currentCatalog = catalog;
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, options = {}) => {
      const method = options.method || "GET";
      if (method === "GET") return ok(currentCatalog);
      if (handler) {
        const result = await handler(String(url), options, method, (next) => {
          currentCatalog = next;
        });
        if (result) return result;
      }
      if (method === "PATCH" && options.body) {
        currentCatalog = JSON.parse(options.body).catalog;
      }
      return ok(currentCatalog);
    });
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location-path">{location.pathname}</p>;
}

function renderAdminRoutes(initialEntry) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/admin/urunler" element={<AdminProductsPage />} />
          <Route
            path="/admin/urunler/yeni"
            element={<AdminProductEditorPage />}
          />
          <Route
            path="/admin/urunler/:id"
            element={<AdminProductEditorPage />}
          />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function openFormSection(scope, name) {
  const trigger = within(scope).getByRole("button", { name });
  if (trigger.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(trigger);
  }
  return trigger.closest("section");
}

function expectSaveOverlayVisible() {
  const overlay = screen.getByTestId("admin-save-overlay");
  expect(overlay).toHaveClass("fixed", "inset-0", "z-[100]", "bg-stone-950/25");
  const spinner = screen.getByTestId("admin-save-spinner");
  expect(spinner).toHaveAttribute("role", "status");
  expect(spinner).toHaveAttribute("aria-label", "İşlem yapılıyor");
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("admin products, editor, and image modal save feedback", () => {
  it("shows blocking overlay while editing an existing product and renders unified toast inside admin-toast", async () => {
    const deferred = createDeferred();
    mockCatalog(
      createSampleCatalog(),
      async (_url, options, method, setCat) => {
        if (method === "PATCH") {
          await deferred.promise;
          setCat(JSON.parse(options.body).catalog);
          return ok({});
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler/102");
    await screen.findByTestId("admin-product-form");

    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-product-message")).toHaveTextContent(
      "Ürün kaydedildi."
    );
    const toast = screen.getByTestId("admin-toast");
    const productToasts = screen.getAllByTestId("admin-product-toast");
    expect(productToasts).toHaveLength(1);
    expect(within(toast).getByTestId("admin-product-toast")).toHaveTextContent(
      "Ürün Başarıyla Kaydedildi"
    );
  });

  it("shows blocking overlay while creating a product and preserves unified toast across navigation", async () => {
    const deferred = createDeferred();
    mockCatalog(
      createSampleCatalog(),
      async (_url, options, method, setCat) => {
        if (method === "PATCH") {
          await deferred.promise;
          setCat(JSON.parse(options.body).catalog);
          return ok({});
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler/yeni");
    await screen.findByTestId("admin-product-form");
    fireEvent.change(screen.getByTestId("admin-product-name"), {
      target: { value: "Yeni Feedback Ürün" },
    });

    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId("location-path")).toHaveTextContent(
        "/admin/urunler/104"
      );
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    const toast = screen.getByTestId("admin-toast");
    expect(screen.getAllByTestId("admin-product-toast")).toHaveLength(1);
    expect(within(toast).getByTestId("admin-product-toast")).toHaveTextContent(
      "Ürün Başarıyla Kaydedildi"
    );
  });

  it("auto-dismisses the product save toast after 3000ms and dismisses immediately on close click", async () => {
    mockCatalog(createSampleCatalog());
    renderAdminRoutes("/admin/urunler/102");
    await screen.findByTestId("admin-product-form");

    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId("admin-product-save"));
    await screen.findByTestId("admin-toast");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId("admin-toast")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-product-toast")).not.toBeInTheDocument();

    vi.useRealTimers();
    fireEvent.click(screen.getByTestId("admin-product-save"));
    await screen.findByTestId("admin-toast");

    fireEvent.click(screen.getByTestId("admin-toast-close"));
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("unmounts overlay and shows error without toast when product save fails", async () => {
    const deferred = createDeferred();
    mockCatalog(createSampleCatalog(), async (_url, _options, method) => {
      if (method === "PATCH") {
        await deferred.promise;
        return fail("Ürün kaydedilemedi.");
      }
      return null;
    });

    renderAdminRoutes("/admin/urunler/yeni");
    await screen.findByTestId("admin-product-form");
    fireEvent.change(screen.getByTestId("admin-product-name"), {
      target: { value: "Hata Ürün" },
    });

    fireEvent.click(screen.getByTestId("admin-product-save"));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    expect(
      await screen.findByTestId("admin-product-message")
    ).toHaveTextContent("Ürün kaydedilemedi.");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/admin/urunler/yeni"
    );
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-product-toast")).not.toBeInTheDocument();
  });

  it("shows blocking overlay and toast for Terim ekle, selects new term, and clears inputs", async () => {
    const deferred = createDeferred();
    mockCatalog(
      createSampleCatalog(),
      async (_url, options, method, setCat) => {
        if (method === "PATCH") {
          await deferred.promise;
          setCat(JSON.parse(options.body).catalog);
          return ok({});
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler/yeni");
    const form = await screen.findByTestId("admin-product-form");
    openFormSection(form, "Nitelikler");

    const termInput = within(form).getByLabelText("Yeni terim");
    const swatchInput = within(form).getByLabelText("Renk");
    fireEvent.change(termInput, { target: { value: "Altın" } });
    fireEvent.change(swatchInput, { target: { value: "#d4af37" } });

    fireEvent.click(within(form).getByRole("button", { name: "Terim ekle" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Terim başarıyla eklendi."
    );
    expect(within(form).getByRole("checkbox", { name: "Altın" })).toBeChecked();
    expect(within(form).getByLabelText("Yeni terim")).toHaveValue("");
    expect(within(form).getByLabelText("Renk")).toHaveValue("");
  });

  it("treats empty Terim ekle as a safe no-op and handles Terim ekle failure without toast", async () => {
    const deferred = createDeferred();
    const fetchMock = mockCatalog(
      createSampleCatalog(),
      async (_url, _options, method) => {
        if (method === "PATCH") {
          await deferred.promise;
          return fail("Terim eklenemedi.");
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler/yeni");
    const form = await screen.findByTestId("admin-product-form");
    openFormSection(form, "Nitelikler");

    fireEvent.change(within(form).getByLabelText("Yeni terim"), {
      target: { value: "   " },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Terim ekle" }));

    expect(
      fetchMock.mock.calls.filter(([, opts]) => opts?.method === "PATCH")
    ).toHaveLength(0);
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText("Yeni terim"), {
      target: { value: "Bakır" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Terim ekle" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    expect(
      await screen.findByTestId("admin-product-message")
    ).toHaveTextContent("Terim eklenemedi.");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("shows blocking overlay during Çoğalt and preserves toast across navigation", async () => {
    const deferred = createDeferred();
    mockCatalog(
      createSampleCatalog(),
      async (_url, options, method, setCat) => {
        if (method === "PATCH") {
          await deferred.promise;
          setCat(JSON.parse(options.body).catalog);
          return ok({});
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler");
    const row = await screen.findByTestId(
      "admin-product-row-klasik-tasarim-urun-01"
    );
    fireEvent.click(within(row).getByRole("button", { name: "Çoğalt" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId("location-path")).toHaveTextContent(
        "/admin/urunler/104"
      );
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Ürün başarıyla çoğaltıldı."
    );
  });

  it("unmounts overlay and shows error without toast when Çoğalt fails", async () => {
    const deferred = createDeferred();
    mockCatalog(createSampleCatalog(), async (_url, _options, method) => {
      if (method === "PATCH") {
        await deferred.promise;
        return fail("Kopyalama başarısız.");
      }
      return null;
    });

    renderAdminRoutes("/admin/urunler");
    const row = await screen.findByTestId(
      "admin-product-row-klasik-tasarim-urun-01"
    );
    fireEvent.click(within(row).getByRole("button", { name: "Çoğalt" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    expect(await screen.findByText("Kopyalama başarısız.")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-path")).toHaveTextContent(
      "/admin/urunler"
    );
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("shows blocking overlay during Sil confirmation and displays toast on success", async () => {
    const deferred = createDeferred();
    mockCatalog(
      createSampleCatalog(),
      async (_url, options, method, setCat) => {
        if (method === "PATCH") {
          await deferred.promise;
          setCat(JSON.parse(options.body).catalog);
          return ok({});
        }
        return null;
      }
    );

    renderAdminRoutes("/admin/urunler");
    const row = await screen.findByTestId(
      "admin-product-row-klasik-tasarim-urun-01"
    );
    fireEvent.click(within(row).getByRole("button", { name: "Sil" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    );
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(
      within(
        screen.getByTestId("admin-product-row-klasik-tasarim-urun-01")
      ).getByRole("button", { name: "Sil" })
    );
    const dialog2 = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog2).getByRole("button", { name: "Sil" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Ürün başarıyla silindi."
    );
  });

  it("unmounts overlay and shows error without toast when Sil fails", async () => {
    const deferred = createDeferred();
    mockCatalog(createSampleCatalog(), async (_url, _options, method) => {
      if (method === "PATCH") {
        await deferred.promise;
        return fail("Silme başarısız.");
      }
      return null;
    });

    renderAdminRoutes("/admin/urunler");
    const row = await screen.findByTestId(
      "admin-product-row-klasik-tasarim-urun-01"
    );
    fireEvent.click(within(row).getByRole("button", { name: "Sil" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));
    await waitFor(() => expectSaveOverlayVisible());

    await act(async () => {
      deferred.resolve();
    });

    expect(await screen.findByText("Silme başarısız.")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("shows toast without overlay when AdminImageModal saves standalone and suppresses toast on validation or close", () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <AdminImageModal
        open={true}
        mode="add"
        productSlug="avize"
        onSaved={onSaved}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    const input = screen.getByTestId("admin-image-url-input");
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "../secret/file.webp" } });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.change(input, {
      target: { value: "https://cdn.example.com/avize.webp" },
    });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(onSaved).toHaveBeenCalledWith("https://cdn.example.com/avize.webp");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Görsel başarıyla kaydedildi."
    );

    rerender(
      <AdminImageModal
        open={true}
        mode="edit"
        initialImage="avize/old.webp"
        productSlug="avize"
        onSaved={onSaved}
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByTestId("admin-toast-close"));
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("admin-image-url-input"), {
      target: { value: "avize/main.webp" },
    });
    fireEvent.click(screen.getByTestId("admin-image-save"));
    expect(onSaved).toHaveBeenCalledWith("avize/main.webp");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Görsel başarıyla kaydedildi."
    );
  });
});
