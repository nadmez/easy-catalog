# Admin Products, Product Editor, and Image Modal Save Spinner and Toasts

## Summary

Wires the shared admin blocking spinner overlay (`data-testid="admin-save-overlay"`) and unified bottom-right toast (`data-testid="admin-toast"`) into product create/edit saves, inline attribute term creation (`Terim ekle`), product duplication (`Çoğalt`), product deletion (`Sil`), and product image modal saves (`Görsel ekle / düzenle`), replacing the legacy non-dismissing product editor toast while preserving `data-testid="admin-product-toast"` compatibility.

## Scope

Split from the Phase 16 admin save-feedback rollout (3 of 3 sub-specs; depends on `src/components/admin/AdminFeedback.js` from `specs/phase-16/admin-feedback-and-settings.md`, alongside sibling `specs/phase-16/admin-categories-attributes-dashboard-feedback.md`). Covers `src/pages/admin/AdminProductsPage.js`, `src/pages/admin/AdminProductEditorPage.js`, `src/components/admin/AdminProductForm.js`, `src/components/admin/AdminImageModal.js`, and unit/component tests in `src/**/*.test.js`.

## Acceptance criteria

- Submitting `data-testid="admin-product-save"` (`Ürünü kaydet`) on `src/components/admin/AdminProductForm.js` (for both create at `/admin/urunler/yeni` and edit at `/admin/urunler/:id`) must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `POST /api/admin/products` or `PUT /api/admin/products/:id` and catalog invalidation are pending.
- When `"Ürünü kaydet"` succeeds on an existing product (`PUT /api/admin/products/:id`), the system must unmount `data-testid="admin-save-overlay"`, keep rendering `"Ürün kaydedildi."` in `data-testid="admin-product-message"`, and display the unified toast (`data-testid="admin-toast"`) containing `data-testid="admin-product-toast"` with the text `"Ürün Başarıyla Kaydedildi"`.
- When `"Ürünü kaydet"` succeeds on a new product (`POST /api/admin/products`), the system must unmount `data-testid="admin-save-overlay"`, navigate to `/admin/urunler/:createdId`, and keep displaying the unified toast (`data-testid="admin-toast"`) containing `data-testid="admin-product-toast"` with the text `"Ürün Başarıyla Kaydedildi"` across the route transition (both inside `AdminLayout` and in standalone `Routes` renders).
- The unified product save toast must auto-dismiss after `3000` ms and dismiss immediately when `data-testid="admin-toast-close"` is clicked, replacing the legacy non-dismissing local toast div in `src/pages/admin/AdminProductEditorPage.js` so duplicate toasts are never rendered.
- Clicking `"Terim ekle"` in `src/components/admin/AdminProductForm.js` with a selected attribute and a non-empty term name must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `PUT /api/admin/attributes/:slug` and catalog invalidation are pending.
- When `"Terim ekle"` succeeds, the system must unmount `data-testid="admin-save-overlay"`, select the new term on the form, clear the inline term inputs, and display `data-testid="admin-toast"` with the text `"Terim başarıyla eklendi."`.
- Clicking `"Çoğalt"` (`aria-label="Çoğalt"`) on a product row in `src/pages/admin/AdminProductsPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `POST /api/admin/products` and catalog invalidation are pending.
- When `"Çoğalt"` succeeds, the system must unmount `data-testid="admin-save-overlay"`, display `data-testid="admin-toast"` with the text `"Ürün başarıyla çoğaltıldı."`, and navigate to `/admin/urunler/:createdId` with the toast remaining visible after navigation.
- Confirming `"Sil"` in the `"Ürünü Sil"` `role="alertdialog"` on `src/pages/admin/AdminProductsPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `DELETE /api/admin/products/:id` and catalog invalidation are pending.
- When a product deletion succeeds, the system must unmount `data-testid="admin-save-overlay"` and display `data-testid="admin-toast"` with the text `"Ürün başarıyla silindi."`.
- Submitting `data-testid="admin-image-save"` (`Kaydet`) with a valid external `http(s)://` URL or valid relative asset path in `src/components/admin/AdminImageModal.js` must invoke `onSaved(value)` without rendering `data-testid="admin-save-overlay"` and must immediately display `data-testid="admin-toast"` with the text `"Görsel başarıyla kaydedildi."`.

## Edge cases and error handling

- When `"Ürünü kaydet"` fails (`POST` or `PUT` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, stay on the editor page, render the API error message in `data-testid="admin-product-message"`, and must not render `data-testid="admin-toast"` or `data-testid="admin-product-toast"`.
- When `"Terim ekle"` is clicked with an empty or whitespace-only term name (or when no matching attribute exists), the system must perform a safe no-op without rendering `data-testid="admin-save-overlay"`, calling `adminFetch`, or displaying `data-testid="admin-toast"`.
- When `"Terim ekle"` fails (`PUT /api/admin/attributes/:slug` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, render the error message in `data-testid="admin-product-message"`, and must not render `data-testid="admin-toast"`.
- When `"Çoğalt"` fails (`POST /api/admin/products` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, stay on `/admin/urunler`, render the error message on `AdminProductsPage`, and must not render `data-testid="admin-toast"`.
- When deleting a product fails (`DELETE /api/admin/products/:id` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, render the error message on `AdminProductsPage`, and must not render `data-testid="admin-toast"`.
- When opening the `"Ürünü Sil"` `role="alertdialog"` or cancelling it via `"Vazgeç"`, the system must not render `data-testid="admin-save-overlay"` and must not render `data-testid="admin-toast"`.
- When `data-testid="admin-image-save"` (`Kaydet`) in `AdminImageModal` fails validation (empty input, non-`http(s)` scheme such as `javascript:`, or path traversal `..` / `\`), the system must render the `role="alert"` validation message inside the modal, must not call `onSaved`, must not render `data-testid="admin-save-overlay"`, and must not render `data-testid="admin-toast"`.
- When `AdminImageModal` is closed via `"Kapat"`, `"Vazgeç"`, or `Escape`, the system must not render `data-testid="admin-toast"`.

## Out of scope

- Admin login (`src/pages/admin/AdminLoginPage.js`).
- Local form-only helpers inside `AdminProductForm` that do not persist or complete a modal dialog (`Varyasyonları Oluştur`, `Toplu uygula`, `Madde ekle`, `Satır ekle`, `Ana Görsel Yap`, `Yukarı Taşı`, HTML formatting buttons, and `Önizleme`).
- `Site Ayarları`, `Menü Kategorileri`, and `Vitrin` (covered in `specs/phase-16/admin-feedback-and-settings.md`).
- `Kategoriler`, `Nitelikler`, and `Dashboard` (covered in `specs/phase-16/admin-categories-attributes-dashboard-feedback.md`).

## Context / notes

- Existing tests in `src/pages/admin/admin-product-editor.test.js`, `src/pages/admin/admin-products.test.js`, and `src/components/admin/admin-image-modal.test.js` must continue passing without regression.
- Specifically, `src/pages/admin/admin-product-editor.test.js` asserts `expect(screen.getByTestId("admin-product-toast")).toHaveTextContent("Ürün Başarıyla Kaydedildi")` after both edit (`PUT`) and create (`POST` + navigate to `/admin/urunler/:id`), while `src/components/admin/admin-image-modal.test.js` queries validation errors via `screen.getByRole("alert")` (the toast uses `role="status"`, avoiding any role collision).
- All verification uses Vitest + `jsdom` + `@testing-library/react` (`pnpm test` across `src/**/*.test.js`).
