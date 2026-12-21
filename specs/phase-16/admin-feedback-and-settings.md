# Admin Save Spinner Overlay, Toast System, and Settings Feedback

## Summary

Introduces a shared admin interaction-blocking spinner overlay (`bg-stone-950/25`, centered spinner) and a bottom-right auto-dismissing toast notification system across the admin shell, and integrates them into all `Ayarlar` pages (`Site Ayarları`, `Menü Kategorileri`, and `Vitrin`).

## Scope

Split from the Phase 16 admin save-feedback rollout (1 of 3 sub-specs; sibling specs are `specs/phase-16/admin-categories-attributes-dashboard-feedback.md` and `specs/phase-16/admin-products-feedback.md`). Covers `src/components/admin/AdminFeedback.js`, `src/components/admin/AdminLayout.js`, `src/pages/admin/use-admin-settings-form.js`, `src/pages/admin/AdminSettingsPage.js`, `src/pages/admin/AdminMenuCategoriesPage.js`, `src/pages/admin/AdminShowcasePage.js`, and unit/component tests in `src/**/*.test.js`.

## Acceptance criteria

- The system must provide a shared admin feedback module (`src/components/admin/AdminFeedback.js`) mounted in `src/components/admin/AdminLayout.js` that also renders its overlay and toast automatically when an admin page or modal is rendered standalone without `AdminLayout` in unit tests.
- When no async admin write operation is in flight, the system must not render `data-testid="admin-save-overlay"` in the DOM.
- While an async admin write operation is in flight, the system must render a full-viewport overlay (`data-testid="admin-save-overlay"`) carrying the classes `fixed`, `inset-0`, `z-[100]`, and `bg-stone-950/25`.
- Inside `data-testid="admin-save-overlay"`, the system must render a centered spinner container (`data-testid="admin-save-spinner"`, `role="status"`, `aria-label="İşlem yapılıyor"`) containing an animated SVG icon (`svg` element with the `animate-spin` class) and no visible caption text.
- While `data-testid="admin-save-overlay"` is mounted, clicking or pressing pointer events on `data-testid="admin-save-overlay"` must be absorbed without triggering underlying buttons, links, or backdrop dismissals.
- While `data-testid="admin-save-overlay"` is mounted, `keydown` events on `document` / `window` for `Escape`, `Enter`, `" "` (Space), and `Tab` must be intercepted in the capture phase (`preventDefault` and `stopPropagation`) so open dialogs cannot be dismissed and background controls cannot be activated via keyboard.
- When no toast notification is active, the system must not render `data-testid="admin-toast"` in the DOM.
- When a toast notification is triggered, the system must render `data-testid="admin-toast"` (`role="status"`, `aria-live="polite"`) positioned at the bottom-right (`fixed`, `right-4`, `bottom-4`) with dark stone styling (`bg-stone-900`, `text-white`).
- Inside `data-testid="admin-toast"`, the system must render a check SVG icon (`svg` element), the Turkish notification message text, and a close button (`type="button"`, `data-testid="admin-toast-close"`, `aria-label="Bildirimi kapat"`) containing an SVG icon (`svg` element) with no visible button text.
- `data-testid="admin-toast"` must automatically dismiss and unmount from the DOM after `3000` ms.
- Clicking `data-testid="admin-toast-close"` must immediately dismiss and unmount `data-testid="admin-toast"` before the `3000` ms timer elapses.
- Navigating between `/admin/*` routes inside `AdminLayout` while `data-testid="admin-toast"` is visible must keep `data-testid="admin-toast"` mounted until dismissed or its `3000` ms timer expires.
- Submitting `"Ayarları kaydet"` on `Site Ayarları` (`src/pages/admin/AdminSettingsPage.js`), `Menü Kategorileri` (`src/pages/admin/AdminMenuCategoriesPage.js`), or `Vitrin` (`src/pages/admin/AdminShowcasePage.js`) must display `data-testid="admin-save-overlay"` and `data-testid="admin-save-spinner"` while `PUT /api/admin/site-settings` and catalog invalidation are pending.
- When `"Ayarları kaydet"` succeeds on `Site Ayarları`, `Menü Kategorileri`, or `Vitrin`, the system must unmount `data-testid="admin-save-overlay"`, keep rendering `Ayarlar kaydedildi.` inside `data-testid="admin-settings-message"`, and display `data-testid="admin-toast"` with the text `"Ayarlar başarıyla kaydedildi."`.
- Clicking `"Vitrin ekle"` on `Vitrin` (`src/pages/admin/AdminShowcasePage.js`) must append the new showcase row without rendering `data-testid="admin-save-overlay"` and must immediately display `data-testid="admin-toast"` with the text `"Vitrin eklendi."`.
- Confirming `"Sil"` inside the `"Vitrini Sil"` confirmation dialog on `Vitrin` must remove the showcase row without rendering `data-testid="admin-save-overlay"` and must immediately display `data-testid="admin-toast"` with the text `"Vitrin silindi."`.

## Edge cases and error handling

- When `"Ayarları kaydet"` fails (`PUT /api/admin/site-settings` rejects or returns an error status), the system must immediately unmount `data-testid="admin-save-overlay"`, must not render `data-testid="admin-toast"`, and must render the error message inside `data-testid="admin-settings-message"`.
- When `"Ayarları kaydet"` is triggered again while a settings save is already in flight, the system must ignore the duplicate submission so `PUT /api/admin/site-settings` is not called a second time.
- When a new toast is triggered while an earlier `data-testid="admin-toast"` is still visible, the system must immediately replace the displayed message with the new message and reset the `3000` ms auto-dismiss timer from zero.
- When `"Vitrini sil"` is clicked on `Vitrin` to open the `role="alertdialog"` confirmation, or when `"Vazgeç"` is clicked to cancel it, the system must not display `data-testid="admin-toast"` and must not display `data-testid="admin-save-overlay"`.
- When all mounted admin components unmount (such as between unit tests), any active toast timer, busy overlay state, and capture-phase `keydown` listener must be cleaned up without leaking into subsequent renders.
- Even when multiple components subscribing to the shared admin feedback helper are mounted simultaneously, at most one `data-testid="admin-save-overlay"` and at most one `data-testid="admin-toast"` may exist in the DOM at any time.

## Out of scope

- Admin login (`src/pages/admin/AdminLoginPage.js`) and logout (`AdminAuthGate`).
- `Kategoriler`, `Nitelikler`, and `Dashboard` feedback wiring (covered in `specs/phase-16/admin-categories-attributes-dashboard-feedback.md`).
- `Ürünler`, `AdminProductForm`, `AdminProductEditorPage`, and `AdminImageModal` feedback wiring (covered in `specs/phase-16/admin-products-feedback.md`).
- Storefront pages and components.

## Context / notes

- Existing settings and layout unit tests live in `src/pages/admin/admin-settings.test.js` and `src/components/admin/admin-layout.test.js` and must continue passing without regression.
- `AdminSettingsPage`, `AdminMenuCategoriesPage`, and `AdminShowcasePage` all share `useAdminSettingsForm()` in `src/pages/admin/use-admin-settings-form.js`.
- Icons use `lucide-react` (for example `Loader2` with `animate-spin` for the spinner, `CheckCircle2` or `Check` for the toast icon, and `X` for `admin-toast-close`).
- All verification uses Vitest + `jsdom` + `@testing-library/react` (`pnpm test` across `src/**/*.test.js`).
