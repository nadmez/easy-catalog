# Admin Categories, Attributes, and Dashboard Save Spinner and Toasts

## Summary

Wires the shared admin blocking spinner overlay (`data-testid="admin-save-overlay"`) and bottom-right success toast (`data-testid="admin-toast"`) into all create, edit, delete, import, export, sample-load, and catalog-reset actions on `Kategoriler`, `Nitelikler`, and `Dashboard`.

## Scope

Split from the Phase 16 admin save-feedback rollout (2 of 3 sub-specs; depends on `src/components/admin/AdminFeedback.js` from `specs/phase-16/admin-feedback-and-settings.md`, alongside sibling `specs/phase-16/admin-products-feedback.md`). Covers `src/pages/admin/AdminCategoriesPage.js`, `src/pages/admin/AdminAttributesPage.js`, `src/pages/admin/AdminDashboardPage.js`, and unit/component tests in `src/**/*.test.js`.

## Acceptance criteria

- Submitting `"Kaydet"` in the `Yeni Kategori` or `Kategoriyi düzenle` modal on `src/pages/admin/AdminCategoriesPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` above the open modal (`z-[100]`) while `POST /api/admin/categories` or `PUT /api/admin/categories/:id` and catalog invalidation are pending.
- While a category modal save is in flight, pressing `Escape` must not close the category modal and re-submitting the form must not send a duplicate `adminFetch` request.
- When a category modal save succeeds, the system must unmount `data-testid="admin-save-overlay"`, close the category modal, keep rendering `"Kategori kaydedildi."` on the page, and display `data-testid="admin-toast"` with the text `"Kategori başarıyla kaydedildi."`.
- Confirming `"Sil"` in the `"Kategoriyi Sil"` `role="alertdialog"` on `src/pages/admin/AdminCategoriesPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `DELETE /api/admin/categories/:id` and catalog invalidation are pending.
- When a category deletion succeeds, the system must unmount `data-testid="admin-save-overlay"` and display `data-testid="admin-toast"` with the text `"Kategori başarıyla silindi."`.
- Submitting `"Kaydet"` in the `Yeni Nitelik` or `Niteliği düzenle` modal on `src/pages/admin/AdminAttributesPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` above the open modal (`z-[100]`) while `POST /api/admin/attributes` or `PUT /api/admin/attributes/:slug` and catalog invalidation are pending.
- While an attribute modal save is in flight, pressing `Escape` must not close the attribute modal and re-submitting the form must not send a duplicate `adminFetch` request.
- When an attribute modal save succeeds, the system must unmount `data-testid="admin-save-overlay"`, close the attribute modal, keep rendering `"Nitelik kaydedildi."` on the page, and display `data-testid="admin-toast"` with the text `"Nitelik başarıyla kaydedildi."`.
- Confirming `"Sil"` in the `"Niteliği Sil"` `role="alertdialog"` on `src/pages/admin/AdminAttributesPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `DELETE /api/admin/attributes/:slug` and catalog invalidation are pending.
- When an attribute deletion succeeds, the system must unmount `data-testid="admin-save-overlay"` and display `data-testid="admin-toast"` with the text `"Nitelik başarıyla silindi."`.
- Selecting a JSON file in `data-testid="admin-import-json"` (`JSON İçe Aktar`) on `src/pages/admin/AdminDashboardPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while reading/parsing the file, `PUT /api/admin/catalog`, and catalog invalidation are pending.
- When `JSON İçe Aktar` succeeds, the system must unmount `data-testid="admin-save-overlay"`, keep rendering `"Katalog içe aktarıldı."` in `data-testid="admin-dashboard-message"`, and display `data-testid="admin-toast"` with the text `"Katalog başarıyla içe aktarıldı."`.
- Clicking `data-testid="admin-load-sample"` (`Örnek Verileri Yükle`) on `src/pages/admin/AdminDashboardPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `POST /api/admin/reset` (`{ mode: "sample" }`) and catalog invalidation are pending.
- When `Örnek Verileri Yükle` succeeds, the system must unmount `data-testid="admin-save-overlay"`, keep rendering `"Örnek veriler yüklendi."` in `data-testid="admin-dashboard-message"`, and display `data-testid="admin-toast"` with the text `"Örnek veriler başarıyla yüklendi."`.
- Confirming `"Sıfırla"` in the `"Kataloğu Sıfırla"` `role="alertdialog"` on `src/pages/admin/AdminDashboardPage.js` must render `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `POST /api/admin/reset` (`{ mode: "empty" }`) and catalog invalidation are pending.
- When `Kataloğu Sıfırla` succeeds, the system must unmount `data-testid="admin-save-overlay"`, keep rendering `"Katalog sıfırlandı."` in `data-testid="admin-dashboard-message"`, and display `data-testid="admin-toast"` with the text `"Katalog başarıyla sıfırlandı."`.
- Clicking `data-testid="admin-export-json"` (`JSON Dışa Aktar`) on `src/pages/admin/AdminDashboardPage.js` must trigger the `catalog.json` `Blob` download without rendering `data-testid="admin-save-overlay"` and without making any non-GET `fetch` call, and must immediately display `data-testid="admin-toast"` with the text `"JSON başarıyla dışa aktarıldı."`.

## Edge cases and error handling

- When saving a category or attribute fails (`adminFetch` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, keep the modal open displaying the error message inside the modal, and must not render `data-testid="admin-toast"`.
- When deleting a category or attribute fails (`adminFetch` rejects), the system must immediately unmount `data-testid="admin-save-overlay"`, display the error message on the page, and must not render `data-testid="admin-toast"`.
- When opening a delete or reset `role="alertdialog"` or cancelling it via `"Vazgeç"`, the system must not render `data-testid="admin-save-overlay"` and must not render `data-testid="admin-toast"`.
- When an invalid JSON file is selected in `data-testid="admin-import-json"`, or when `PUT /api/admin/catalog` or `POST /api/admin/reset` fails on `AdminDashboardPage`, the system must immediately unmount `data-testid="admin-save-overlay"`, render the non-empty error message in `data-testid="admin-dashboard-message"`, and must not render `data-testid="admin-toast"`.
- When `data-testid="admin-import-json"` fires `change` with no selected file (`files` empty), the system must perform a safe no-op without rendering `data-testid="admin-save-overlay"` or `data-testid="admin-toast"`.

## Out of scope

- Admin login (`src/pages/admin/AdminLoginPage.js`).
- `Site Ayarları`, `Menü Kategorileri`, and `Vitrin` (covered in `specs/phase-16/admin-feedback-and-settings.md`).
- `Ürünler`, `AdminProductForm`, `AdminProductEditorPage`, and `AdminImageModal` (covered in `specs/phase-16/admin-products-feedback.md`).

## Context / notes

- Existing tests in `src/pages/admin/admin-categories.test.js`, `src/pages/admin/admin-attributes.test.js`, and `src/pages/admin/admin-panel.test.js` render `AdminCategoriesPage`, `AdminAttributesPage`, and `AdminDashboardPage` standalone without `AdminLayout` and assert on existing inline messages (`"Kategori kaydedildi."`, `"Nitelik kaydedildi."`, `"Örnek veriler yüklendi."`, `"Katalog içe aktarıldı."`, `"Katalog sıfırlandı."`); all existing assertions must continue passing.
- `AdminDialog` (`@radix-ui/react-dialog`) renders in a portal without an explicit high `z-index`, so `data-testid="admin-save-overlay"` at `z-[100]` sits visually and interactively above open category and attribute modals.
- All verification uses Vitest + `jsdom` + `@testing-library/react` (`pnpm test` across `src/**/*.test.js`).
