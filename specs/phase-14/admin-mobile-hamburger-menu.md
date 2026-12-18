# Admin Mobile Hamburger Menu

## Summary

Replaces the cramped horizontal-scrolling admin navigation strip on small screens with a hamburger button in the top admin header bar that opens an accessible left slide-over navigation drawer below the `md` (`768px`) breakpoint, while preserving the persistent vertical sidebar on `md` and wider viewports.

## Scope

Covers mobile and responsive navigation in `src/components/admin/AdminLayout.js` and its unit/component tests in `src/**/*.test.js`. Does not modify authentication logic, admin page forms/tables, or storefront navigation.

## Acceptance criteria

- The system must keep `data-testid="admin-shell"` with the `admin-pointer` class on the outer admin layout container.
- The system must render the desktop sidebar `<aside>` (`data-testid="admin-desktop-sidebar"`) with the classes `hidden` and `md:block` (and `md:w-56`) so it is hidden below `768px` and displayed as a persistent sidebar from `768px` upward.
- The system must not render horizontal-scroll mobile navigation classes (`overflow-x-auto`) on the desktop sidebar navigation.
- Inside `data-testid="admin-desktop-sidebar"`, the system must render the `"Yönetim"` label and `<nav aria-label="Yönetim menüsü">` containing links for `"Dashboard"` (`/admin`), `"Kategoriler"` (`/admin/kategoriler`), `"Nitelikler"` (`/admin/nitelikler`), and `"Ürünler"` (`/admin/urunler`).
- Inside `data-testid="admin-desktop-sidebar"`, the system must keep the collapsible `"Ayarlar"` button (`aria-expanded="true"` initially, `aria-controls="admin-settings-submenu"`) and its submenu (`id="admin-settings-submenu"`, `data-testid="admin-settings-submenu"`) containing links for `"Site Ayarları"` (`/admin/ayarlar`), `"Menü Kategorileri"` (`/admin/ayarlar/menu-kategorileri`), and `"Vitrin"` (`/admin/ayarlar/vitrin`).
- On the left side of the top admin `<header>`, the system must render a hamburger menu button (`type="button"`, `data-testid="admin-mobile-menu-open"`, `aria-label="Menüyü aç"`) carrying the `md:hidden` class.
- The `data-testid="admin-mobile-menu-open"` button must render an SVG icon (`svg` element).
- The `data-testid="admin-mobile-menu-open"` button must set `aria-expanded="false"` when the mobile drawer is closed and `aria-expanded="true"` when the mobile drawer is open.
- Next to `data-testid="admin-mobile-menu-open"` on the left side of the top admin `<header>`, the system must render the `"Yönetim"` title (`data-testid="admin-mobile-brand"`) carrying the `md:hidden` class.
- On the right side of the top admin `<header>`, the system must keep the `"Mağazayı Görüntüle"` link (`href="/"`) and the `"Çıkış"` button (`data-testid="admin-logout"`).
- When the mobile menu is closed (initial render), the system must not render `data-testid="admin-mobile-drawer"` in the DOM.
- When `data-testid="admin-mobile-menu-open"` is clicked while closed, the system must render a left slide-over dialog (`role="dialog"`, `aria-modal="true"`, `aria-label="Yönetim menüsü"`, `data-testid="admin-mobile-drawer"`) inside a mobile-only overlay container carrying `md:hidden`.
- When `data-testid="admin-mobile-drawer"` is open, the system must render a backdrop element (`data-testid="admin-mobile-backdrop"`).
- Inside `data-testid="admin-mobile-drawer"`, the system must render a header area showing the text `"Yönetim"` and a close button (`type="button"`, `data-testid="admin-mobile-menu-close"`, `aria-label="Menüyü kapat"`) containing an SVG icon (`svg` element).
- Inside `data-testid="admin-mobile-drawer"`, the system must render links for `"Dashboard"` (`/admin`), `"Kategoriler"` (`/admin/kategoriler`), `"Nitelikler"` (`/admin/nitelikler`), and `"Ürünler"` (`/admin/urunler`), each containing an SVG icon (`svg` element).
- Inside `data-testid="admin-mobile-drawer"`, the system must render a collapsible `"Ayarlar"` button (`type="button"`, `aria-expanded="true"` by default, `aria-controls="admin-mobile-settings-submenu"`) and its submenu (`id="admin-mobile-settings-submenu"`, `data-testid="admin-mobile-settings-submenu"`) containing links for `"Site Ayarları"` (`/admin/ayarlar`), `"Menü Kategorileri"` (`/admin/ayarlar/menu-kategorileri`), and `"Vitrin"` (`/admin/ayarlar/vitrin`).
- Inside `data-testid="admin-mobile-drawer"`, the link matching the active route must receive the active classes `bg-stone-900` and `text-white`, and the `"Ayarlar"` toggle button must receive `bg-stone-200` and `text-stone-900` when the active pathname starts with `"/admin/ayarlar"`.
- Clicking the `"Ayarlar"` button inside `data-testid="admin-mobile-drawer"` must toggle `aria-expanded` between `"true"` and `"false"` and conditionally hide or show `data-testid="admin-mobile-settings-submenu"` without closing `data-testid="admin-mobile-drawer"`.
- When the `"Ayarlar"` submenu inside `data-testid="admin-mobile-drawer"` is toggled, `data-testid="admin-mobile-drawer"` is closed, and `data-testid="admin-mobile-drawer"` is reopened within the same mounted `AdminLayout` session, the mobile `"Ayarlar"` submenu must preserve its last expanded/collapsed state independently of `data-testid="admin-desktop-sidebar"`.
- Clicking any navigation link (`"Dashboard"`, `"Kategoriler"`, `"Nitelikler"`, `"Ürünler"`, `"Site Ayarları"`, `"Menü Kategorileri"`, or `"Vitrin"`) inside `data-testid="admin-mobile-drawer"` must navigate to that link's route and close `data-testid="admin-mobile-drawer"`.
- Clicking `data-testid="admin-mobile-menu-close"` must close `data-testid="admin-mobile-drawer"`.
- Clicking `data-testid="admin-mobile-backdrop"` must close `data-testid="admin-mobile-drawer"`.
- Pressing the `Escape` key while `data-testid="admin-mobile-drawer"` is open must close `data-testid="admin-mobile-drawer"`.

## Edge cases and error handling

- When `Escape` is pressed while `data-testid="admin-mobile-drawer"` is closed, the system must perform a safe no-op without throwing and must clean up any `keydown` listeners when `AdminLayout` unmounts.
- When clicking the link for the route that is already active inside `data-testid="admin-mobile-drawer"` (where `location.pathname` does not change), the system must still close `data-testid="admin-mobile-drawer"`.
- When `location.pathname` changes externally while `data-testid="admin-mobile-drawer"` is open (such as programmatic or history navigation), the system must automatically close `data-testid="admin-mobile-drawer"`.
- When `data-testid="admin-logout"` (`"Çıkış"`) is clicked while `data-testid="admin-mobile-drawer"` is open, the system must close `data-testid="admin-mobile-drawer"` and invoke `logout()` from `useAdminAuth()`.
- When `data-testid="admin-mobile-drawer"` is open, the desktop settings submenu (`id="admin-settings-submenu"`) and the mobile settings submenu (`id="admin-mobile-settings-submenu"`) must never share duplicate HTML `id` attributes in the DOM.
- When `window.matchMedia` is available and a `(min-width: 768px)` media query listener fires with `matches: true` while `data-testid="admin-mobile-drawer"` is open, the system must close `data-testid="admin-mobile-drawer"`.
- When `window.matchMedia` is `undefined` (as in default `jsdom` environments), `AdminLayout` must render and open/close the mobile drawer without throwing.

## Out of scope

- Changes to `AdminAuthGate` or Firebase `signOut` error handling.
- Moving `"Mağazayı Görüntüle"` or `"Çıkış"` out of the top admin `<header>` into the mobile drawer.
- Layout, padding, table, or form changes inside individual admin pages (`AdminDashboardPage`, `AdminCategoriesPage`, `AdminAttributesPage`, `AdminProductsPage`, `AdminProductEditorPage`, `AdminSettingsPage`, `AdminMenuCategoriesPage`, `AdminShowcasePage`, `AdminLoginPage`).
- Storefront navigation (`Header`, `MobileDrawer`, `MobileFilterDrawer`), including the separate storefront search/hamburger overlap item in `TODO.md`.

## Context / notes

- Primary target file: `src/components/admin/AdminLayout.js`, with dedicated unit/component tests in `src/components/admin/admin-layout.test.js`.
- Existing admin layout tests live in `src/pages/admin/admin-panel.test.js` and `src/pages/admin/admin-settings.test.js` (`describe("admin settings submenu", ...)` asserts on `screen.getByRole("button", { name: "Ayarlar" })` and `screen.getByTestId("admin-settings-submenu")` when the mobile drawer is closed; keeping `data-testid="admin-mobile-drawer"` unmounted when closed preserves full compatibility with those tests).
- Storefront slide-over drawer prior art for backdrop, close button, `Escape` handling, and link-click dismissal lives in `src/components/layout/MobileDrawer.js` and `src/components/catalog/MobileFilterDrawer.js`.
- Icons across the admin panel use `lucide-react` (e.g., `Menu` and `X` alongside the existing `LayoutDashboard`, `FolderTree`, `SlidersHorizontal`, `Package`, `Settings`, `ChevronDown`, `Store`, and `LogOut` icons).
- All verification uses Vitest + `jsdom` + `@testing-library/react` (`pnpm test` across `src/**/*.test.js`).
