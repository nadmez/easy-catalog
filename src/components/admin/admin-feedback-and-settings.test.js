import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: async () => "test-token" } },
  RTDB_URL: "https://test-rtdb.example",
  getRtdbUrl: () => "https://test-rtdb.example",
}));

import AdminLayout from "@/components/admin/AdminLayout";
import AdminMenuCategoriesPage from "@/pages/admin/AdminMenuCategoriesPage";
import AdminSettingsPage from "@/pages/admin/AdminSettingsPage";
import AdminShowcasePage from "@/pages/admin/AdminShowcasePage";
import { createSampleCatalog } from "@/data/sample-catalog";

function ok(data) {
  return { ok: true, status: 200, text: async () => JSON.stringify(data) };
}

function failResponse(message, status = 500) {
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

function patchCalls(fetchMock) {
  return fetchMock.mock.calls.filter(([, opts]) => opts?.method === "PATCH");
}

const ADMIN_FEEDBACK_MODULE = "@/components/admin/AdminFeedback";

function importAdminFeedback() {
  return import(/* @vite-ignore */ ADMIN_FEEDBACK_MODULE);
}

function mockCatalogWithDeferredPatch(catalog, deferredPatch) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((_url, opts) => {
    if (opts?.method === "PATCH") {
      return deferredPatch.promise;
    }
    return Promise.resolve(ok(catalog));
  });
}

function renderInsideAdminLayout(routesUi, initialRoute) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route element={<AdminLayout />}>{routesUi}</Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function renderStandalonePage(element, initialRoute = "/admin/ayarlar") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialRoute]}>{element}</MemoryRouter>
    </QueryClientProvider>
  );
}

function assertSaveOverlayStructure() {
  const overlays = screen.getAllByTestId("admin-save-overlay");
  expect(overlays).toHaveLength(1);
  const overlay = overlays[0];
  expect(overlay).toHaveClass("fixed", "inset-0", "z-[100]", "bg-stone-950/25");
  expect(overlay.textContent?.trim() ?? "").toBe("");

  const spinner = within(overlay).getByTestId("admin-save-spinner");
  expect(spinner).toHaveAttribute("role", "status");
  expect(spinner).toHaveAttribute("aria-label", "İşlem yapılıyor");
  expect(spinner.textContent?.trim() ?? "").toBe("");

  const spinnerSvg = spinner.querySelector("svg");
  expect(spinnerSvg).not.toBeNull();
  expect(spinnerSvg).toHaveClass("animate-spin");

  return overlay;
}

function assertToastStructure(expectedMessage) {
  const toasts = screen.getAllByTestId("admin-toast");
  expect(toasts).toHaveLength(1);
  const toast = toasts[0];
  expect(toast).toHaveAttribute("role", "status");
  expect(toast).toHaveAttribute("aria-live", "polite");
  expect(toast).toHaveClass(
    "fixed",
    "right-4",
    "bottom-4",
    "bg-stone-900",
    "text-white"
  );
  expect(toast).toHaveTextContent(expectedMessage);

  const closeButton = within(toast).getByTestId("admin-toast-close");
  expect(closeButton.tagName).toBe("BUTTON");
  expect(closeButton).toHaveAttribute("type", "button");
  expect(closeButton).toHaveAttribute("aria-label", "Bildirimi kapat");
  expect(closeButton.textContent?.trim() ?? "").toBe("");
  expect(closeButton.querySelector("svg")).not.toBeNull();

  const nonCloseSvgs = Array.from(toast.querySelectorAll("svg")).filter(
    (svg) => !closeButton.contains(svg)
  );
  expect(nonCloseSvgs.length).toBeGreaterThanOrEqual(1);

  return { toast, closeButton };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("AdminFeedback shared helper and host contract", () => {
  it("renders neither overlay nor toast when idle and mounts overlay + toast via runWithFeedback", async () => {
    const { AdminFeedbackHost, useAdminFeedback } = await importAdminFeedback();
    const deferredTask = createDeferred();
    let api;

    function FeedbackHarness() {
      api = useAdminFeedback();
      return (
        <div>
          <AdminFeedbackHost />
          <span data-testid="busy-flag">{String(api.isBusy)}</span>
        </div>
      );
    }

    render(<FeedbackHarness />);

    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(screen.getByTestId("busy-flag")).toHaveTextContent("false");

    let taskResultPromise;
    act(() => {
      taskResultPromise = api.runWithFeedback(() => deferredTask.promise, {
        toastMessage: "İşlem başarıyla tamamlandı.",
        toastTestId: "custom-toast-message",
      });
    });

    assertSaveOverlayStructure();
    expect(screen.getByTestId("busy-flag")).toHaveTextContent("true");
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    await act(async () => {
      deferredTask.resolve("saved-result");
      await taskResultPromise;
    });

    await expect(taskResultPromise).resolves.toBe("saved-result");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.getByTestId("busy-flag")).toHaveTextContent("false");

    const { toast } = assertToastStructure("İşlem başarıyla tamamlandı.");
    expect(within(toast).getByTestId("custom-toast-message")).toHaveTextContent(
      "İşlem başarıyla tamamlandı."
    );
  });

  it("unmounts overlay immediately and rethrows without showing a toast when runWithFeedback task rejects", async () => {
    const { AdminFeedbackHost, useAdminFeedback } = await importAdminFeedback();
    const deferredTask = createDeferred();
    let api;

    function FeedbackHarness() {
      api = useAdminFeedback();
      return <AdminFeedbackHost />;
    }

    render(<FeedbackHarness />);

    let rejectedError = null;
    let runPromise;
    act(() => {
      runPromise = api
        .runWithFeedback(() => deferredTask.promise, {
          toastMessage: "Kaydedildi.",
        })
        .catch((err) => {
          rejectedError = err;
        });
    });

    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    await act(async () => {
      deferredTask.reject(new Error("Kayıt başarısız."));
      await runPromise;
    });

    expect(rejectedError).toBeInstanceOf(Error);
    expect(rejectedError.message).toBe("Kayıt başarısız.");
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("absorbs pointer/click events on admin-save-overlay and intercepts Escape, Enter, Space, and Tab in capture phase", async () => {
    const { AdminFeedbackHost, useAdminFeedback } = await importAdminFeedback();
    const deferredTask = createDeferred();
    const parentClickSpy = vi.fn();
    const parentMouseDownSpy = vi.fn();
    const parentPointerDownSpy = vi.fn();
    const documentBubbleKeySpy = vi.fn();
    const windowBubbleKeySpy = vi.fn();
    let api;

    function FeedbackHarness() {
      api = useAdminFeedback();
      return (
        <div
          onClick={parentClickSpy}
          onMouseDown={parentMouseDownSpy}
          onPointerDown={parentPointerDownSpy}
        >
          <button type="button" data-testid="underlying-btn">
            Arka Plan Düğmesi
          </button>
          <AdminFeedbackHost />
        </div>
      );
    }

    render(<FeedbackHarness />);
    document.addEventListener("keydown", documentBubbleKeySpy);
    window.addEventListener("keydown", windowBubbleKeySpy);

    try {
      let pendingRun;
      act(() => {
        pendingRun = api.runWithFeedback(() => deferredTask.promise);
      });

      const overlay = assertSaveOverlayStructure();

      fireEvent.pointerDown(overlay);
      fireEvent.mouseDown(overlay);
      fireEvent.click(overlay);

      expect(parentPointerDownSpy).not.toHaveBeenCalled();
      expect(parentMouseDownSpy).not.toHaveBeenCalled();
      expect(parentClickSpy).not.toHaveBeenCalled();

      const underlyingButton = screen.getByTestId("underlying-btn");
      for (const blockedKey of ["Escape", "Enter", " ", "Tab"]) {
        const keyEvent = new KeyboardEvent("keydown", {
          key: blockedKey,
          bubbles: true,
          cancelable: true,
        });
        const notCancelled = underlyingButton.dispatchEvent(keyEvent);
        expect(notCancelled).toBe(false);
        expect(keyEvent.defaultPrevented).toBe(true);
      }

      expect(documentBubbleKeySpy).not.toHaveBeenCalled();
      expect(windowBubbleKeySpy).not.toHaveBeenCalled();

      await act(async () => {
        deferredTask.resolve();
        await pendingRun;
      });

      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();

      const afterEvent = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      underlyingButton.dispatchEvent(afterEvent);
      expect(afterEvent.defaultPrevented).toBe(false);
      expect(documentBubbleKeySpy).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", documentBubbleKeySpy);
      window.removeEventListener("keydown", windowBubbleKeySpy);
    }
  });

  it("auto-dismisses toast after 3000 ms, resets timer on toast replacement, and supports immediate close and dismissToast", async () => {
    vi.useFakeTimers();
    const { AdminFeedbackHost, useAdminFeedback } = await importAdminFeedback();
    let api;

    function FeedbackHarness() {
      api = useAdminFeedback();
      return <AdminFeedbackHost />;
    }

    render(<FeedbackHarness />);

    act(() => {
      api.showToast("İlk bildirim.");
    });
    assertToastStructure("İlk bildirim.");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    assertToastStructure("İlk bildirim.");

    // Replace active toast at 2000 ms -> message updates and 3000 ms timer resets from zero
    act(() => {
      api.showToast("İkinci bildirim.");
    });
    assertToastStructure("İkinci bildirim.");
    expect(screen.getByTestId("admin-toast")).not.toHaveTextContent(
      "İlk bildirim."
    );

    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "İkinci bildirim."
    );

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    // Immediate close via admin-toast-close button before 3000 ms
    act(() => {
      api.showToast("Kapatılacak bildirim.");
    });
    const { closeButton } = assertToastStructure("Kapatılacak bildirim.");
    fireEvent.click(closeButton);
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    // Immediate close via dismissToast()
    act(() => {
      api.showToast("Programatik kapatma.");
    });
    assertToastStructure("Programatik kapatma.");
    act(() => {
      api.dismissToast();
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("deduplicates overlay and toast when multiple hosts/consumers are mounted and cleans up timers, overlay state, and listeners on unmount", async () => {
    vi.useFakeTimers();
    const { AdminFeedbackHost, useAdminFeedback } = await importAdminFeedback();
    const deferredTask = createDeferred();
    let firstApi;
    let secondApi;

    function FirstConsumer() {
      firstApi = useAdminFeedback();
      return <AdminFeedbackHost />;
    }

    function SecondConsumer() {
      secondApi = useAdminFeedback();
      return <AdminFeedbackHost />;
    }

    const { unmount } = render(
      <div>
        <FirstConsumer />
        <SecondConsumer />
        <AdminFeedbackHost />
      </div>
    );

    act(() => {
      firstApi.runWithFeedback(() => deferredTask.promise);
      secondApi.showToast("Tekil bildirim.");
    });

    expect(screen.getAllByTestId("admin-save-overlay")).toHaveLength(1);
    expect(screen.getAllByTestId("admin-toast")).toHaveLength(1);

    unmount();

    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    // Capture-phase keydown listener must be cleaned up after full unmount
    const escapeAfterUnmount = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(escapeAfterUnmount);
    expect(escapeAfterUnmount.defaultPrevented).toBe(false);

    // Subsequent fresh render must start completely clean without leaked overlay or toast
    render(<AdminFeedbackHost />);
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });
});

describe("Site Ayarları, Menü Kategorileri, and Vitrin save feedback", () => {
  it("shows blocking spinner overlay while Site Ayarları save and catalog invalidation are pending, suppresses duplicate submits, blocks Escape drawer close, and shows success toast", async () => {
    const catalog = createSampleCatalog();
    const deferredPatch = createDeferred();
    const deferredInvalidationGet = createDeferred();
    let getCount = 0;

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((_url, opts) => {
        if (opts?.method === "PATCH") {
          return deferredPatch.promise;
        }
        getCount += 1;
        // getCount 1: initial query; getCount 2: readRemoteCatalog inside PUT; getCount 3+: invalidate() refetch
        if (getCount === 3) {
          return deferredInvalidationGet.promise;
        }
        return Promise.resolve(ok(catalog));
      });

    renderInsideAdminLayout(
      <Route path="/admin/ayarlar" element={<AdminSettingsPage />} />,
      "/admin/ayarlar"
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Site Ayarları" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    // Open mobile drawer before saving to prove Escape interception prevents drawer dismissal while busy
    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("admin-setting-siteName"), {
      target: { value: "Yeni Mağaza Adı" },
    });

    const saveButton = screen.getByRole("button", { name: "Ayarları kaydet" });
    const form = screen.getByTestId("admin-site-settings");
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(patchCalls(fetchMock)).toHaveLength(1);
    });
    const overlay = assertSaveOverlayStructure();
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    // Duplicate click and duplicate form submit while save is in flight must be ignored
    fireEvent.click(saveButton);
    fireEvent.submit(form);
    expect(patchCalls(fetchMock)).toHaveLength(1);

    // Clicking overlay or pressing Escape must not dismiss the open mobile drawer
    fireEvent.click(overlay);
    const escapeEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(escapeEvent);
    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    // Resolve PATCH while catalog invalidation refetch is still pending -> overlay stays mounted
    await act(async () => {
      deferredPatch.resolve(ok(catalog));
    });
    await waitFor(() => {
      expect(getCount).toBeGreaterThanOrEqual(3);
    });
    expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();

    // Finish catalog invalidation -> overlay unmounts, inline message and toast appear
    await act(async () => {
      deferredInvalidationGet.resolve(ok(catalog));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Ayarlar kaydedildi."
    );
    assertToastStructure("Ayarlar başarıyla kaydedildi.");
  });

  it("shows blocking spinner overlay and success toast when saving Menü Kategorileri", async () => {
    const catalog = createSampleCatalog();
    const deferredPatch = createDeferred();
    const fetchMock = mockCatalogWithDeferredPatch(catalog, deferredPatch);

    renderInsideAdminLayout(
      <Route
        path="/admin/ayarlar/menu-kategorileri"
        element={<AdminMenuCategoriesPage />}
      />,
      "/admin/ayarlar/menu-kategorileri"
    );

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Menü Kategorileri",
      })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Örnek Koleksiyon" }));
    const saveButton = screen.getByRole("button", { name: "Ayarları kaydet" });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(patchCalls(fetchMock)).toHaveLength(1);
    });
    assertSaveOverlayStructure();

    // Duplicate submit while in flight is ignored
    fireEvent.submit(screen.getByTestId("admin-menu-categories"));
    expect(patchCalls(fetchMock)).toHaveLength(1);

    await act(async () => {
      deferredPatch.resolve(ok(catalog));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Ayarlar kaydedildi."
    );
    assertToastStructure("Ayarlar başarıyla kaydedildi.");
  });

  it("shows blocking spinner overlay and success toast when saving Vitrin, and shows instant toasts without overlay on Vitrin ekle and confirmed Sil", async () => {
    const catalog = createSampleCatalog();
    const deferredPatch = createDeferred();
    const fetchMock = mockCatalogWithDeferredPatch(catalog, deferredPatch);

    renderInsideAdminLayout(
      <Route path="/admin/ayarlar/vitrin" element={<AdminShowcasePage />} />,
      "/admin/ayarlar/vitrin"
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Vitrin" })
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText("Vitrin başlığı")).toHaveLength(1);

    // Opening delete confirmation dialog and cancelling via Vazgeç shows neither overlay nor toast
    fireEvent.click(screen.getByRole("button", { name: "Vitrini sil" }));
    const cancelDialog = await screen.findByRole("alertdialog");
    expect(cancelDialog).toHaveTextContent("Vitrini Sil");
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
    expect(screen.getAllByLabelText("Vitrin başlığı")).toHaveLength(1);

    // Switch to fake timers to test Vitrin ekle toast, replacement by Vitrin silindi, and 3000 ms auto-dismiss
    vi.useFakeTimers();

    fireEvent.click(screen.getByRole("button", { name: "Vitrin ekle" }));
    expect(screen.getAllByLabelText("Vitrin başlığı")).toHaveLength(2);
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    expect(patchCalls(fetchMock)).toHaveLength(0);
    assertToastStructure("Vitrin eklendi.");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Vitrin eklendi."
    );

    // Confirming Sil replaces Vitrin eklendi. with Vitrin silindi. and resets 3000 ms timer
    fireEvent.click(screen.getAllByRole("button", { name: "Vitrini sil" })[0]);
    const confirmDialog = screen.getByRole("alertdialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Sil" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Vitrin başlığı")).toHaveLength(1);
    expect(screen.queryByTestId("admin-save-overlay")).not.toBeInTheDocument();
    assertToastStructure("Vitrin silindi.");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId("admin-toast")).toHaveTextContent(
      "Vitrin silindi."
    );

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();

    vi.useRealTimers();

    // Saving Vitrin displays overlay while PATCH is pending and toast upon success
    fireEvent.change(screen.getByLabelText("Vitrin başlığı"), {
      target: { value: "Güncel Vitrin" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ayarları kaydet" }));

    await waitFor(() => {
      expect(patchCalls(fetchMock)).toHaveLength(1);
    });
    assertSaveOverlayStructure();

    await act(async () => {
      deferredPatch.resolve(ok(catalog));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Ayarlar kaydedildi."
    );
    assertToastStructure("Ayarlar başarıyla kaydedildi.");
  });

  it("unmounts overlay, omits toast, and renders inline error message when Ayarları kaydet fails with HTTP error or network rejection", async () => {
    const catalog = createSampleCatalog();
    const deferredHttpError = createDeferred();
    mockCatalogWithDeferredPatch(catalog, deferredHttpError);

    const { unmount } = renderInsideAdminLayout(
      <Route path="/admin/ayarlar" element={<AdminSettingsPage />} />,
      "/admin/ayarlar"
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Site Ayarları" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ayarları kaydet" }));

    await waitFor(() => {
      expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();
    });

    await act(async () => {
      deferredHttpError.resolve(
        failResponse("Sunucu ayarları kaydedemedi.", 500)
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Sunucu ayarları kaydedemedi."
    );

    unmount();
    vi.restoreAllMocks();

    // Second failure mode: network promise rejection
    const deferredNetworkReject = createDeferred();
    mockCatalogWithDeferredPatch(catalog, deferredNetworkReject);

    renderInsideAdminLayout(
      <Route path="/admin/ayarlar/vitrin" element={<AdminShowcasePage />} />,
      "/admin/ayarlar/vitrin"
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Vitrin" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ayarları kaydet" }));

    await waitFor(() => {
      expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();
    });

    await act(async () => {
      deferredNetworkReject.reject(new Error("Ağ bağlantısı kesildi."));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Ağ bağlantısı kesildi."
    );
  });

  it("keeps admin-toast mounted across /admin/* route navigations inside AdminLayout until 3000 ms elapses or closed", async () => {
    const catalog = createSampleCatalog();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => ok(catalog));

    renderInsideAdminLayout(
      <>
        <Route path="/admin" element={<h1>Panel Özeti</h1>} />
        <Route path="/admin/ayarlar" element={<AdminSettingsPage />} />
        <Route
          path="/admin/ayarlar/menu-kategorileri"
          element={<AdminMenuCategoriesPage />}
        />
        <Route path="/admin/ayarlar/vitrin" element={<AdminShowcasePage />} />
      </>,
      "/admin/ayarlar/vitrin"
    );

    expect(
      await screen.findByRole("heading", { level: 1, name: "Vitrin" })
    ).toBeInTheDocument();

    vi.useFakeTimers();

    fireEvent.click(screen.getByRole("button", { name: "Vitrin ekle" }));
    assertToastStructure("Vitrin eklendi.");

    const sidebar = screen.getByTestId("admin-desktop-sidebar");

    fireEvent.click(
      within(sidebar).getByRole("link", { name: "Site Ayarları" })
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Site Ayarları" })
    ).toBeInTheDocument();
    assertToastStructure("Vitrin eklendi.");

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    fireEvent.click(
      within(sidebar).getByRole("link", { name: "Menü Kategorileri" })
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Menü Kategorileri" })
    ).toBeInTheDocument();
    assertToastStructure("Vitrin eklendi.");

    fireEvent.click(within(sidebar).getByRole("link", { name: "Dashboard" }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Panel Özeti" })
    ).toBeInTheDocument();
    assertToastStructure("Vitrin eklendi.");

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId("admin-toast")).not.toBeInTheDocument();
  });

  it("renders overlay and toast automatically when settings pages are rendered standalone without AdminLayout", async () => {
    const catalog = createSampleCatalog();
    const deferredSettingsPatch = createDeferred();
    mockCatalogWithDeferredPatch(catalog, deferredSettingsPatch);

    const { unmount } = renderStandalonePage(<AdminSettingsPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Site Ayarları" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-shell")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ayarları kaydet" }));

    await waitFor(() => {
      expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();
    });
    assertSaveOverlayStructure();

    await act(async () => {
      deferredSettingsPatch.resolve(ok(catalog));
    });

    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("admin-settings-message")).toHaveTextContent(
      "Ayarlar kaydedildi."
    );
    assertToastStructure("Ayarlar başarıyla kaydedildi.");

    unmount();
    vi.restoreAllMocks();

    // Standalone AdminShowcasePage without AdminLayout
    const deferredMenuPatch = createDeferred();
    mockCatalogWithDeferredPatch(catalog, deferredMenuPatch);
    const { unmount: unmountMenu } = renderStandalonePage(
      <AdminMenuCategoriesPage />,
      "/admin/ayarlar/menu-kategorileri"
    );

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Menü Kategorileri",
      })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ayarları kaydet" }));
    await waitFor(() => {
      expect(screen.getByTestId("admin-save-overlay")).toBeInTheDocument();
    });
    await act(async () => {
      deferredMenuPatch.resolve(ok(catalog));
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("admin-save-overlay")
      ).not.toBeInTheDocument();
    });
    assertToastStructure("Ayarlar başarıyla kaydedildi.");

    unmountMenu();
    vi.restoreAllMocks();

    vi.spyOn(globalThis, "fetch").mockImplementation(async () => ok(catalog));
    renderStandalonePage(<AdminShowcasePage />, "/admin/ayarlar/vitrin");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Vitrin" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vitrin ekle" }));
    assertToastStructure("Vitrin eklendi.");
  });
});
