import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  ChevronDown,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  SlidersHorizontal,
  Store,
  X,
} from "lucide-react";
import { useAdminAuth } from "@/components/admin/AdminAuthGate";
import { AdminFeedbackHost } from "@/components/admin/AdminFeedback";

const links = [
  { to: "/admin", label: "Dashboard", end: true, Icon: LayoutDashboard },
  { to: "/admin/kategoriler", label: "Kategoriler", Icon: FolderTree },
  { to: "/admin/nitelikler", label: "Nitelikler", Icon: SlidersHorizontal },
  { to: "/admin/urunler", label: "Ürünler", Icon: Package },
];

const settingsLinks = [
  { to: "/admin/ayarlar", label: "Site Ayarları", end: true },
  { to: "/admin/ayarlar/menu-kategorileri", label: "Menü Kategorileri" },
  { to: "/admin/ayarlar/vitrin", label: "Vitrin" },
];

function SettingsNav({ open, onToggle, submenuId, submenuTestId, onNavigate }) {
  const location = useLocation();
  const sectionActive = location.pathname.startsWith("/admin/ayarlar");

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={submenuId}
        onClick={onToggle}
        className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
          sectionActive
            ? "bg-stone-200 text-stone-900"
            : "text-stone-700 hover:bg-stone-100"
        }`}
      >
        <Settings className="h-4 w-4 shrink-0" />
        Ayarlar
        <ChevronDown
          className={`ml-auto h-4 w-4 shrink-0 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <div
          id={submenuId}
          data-testid={submenuTestId}
          className="mt-1 ml-4 space-y-1"
        >
          {settingsLinks.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                `flex items-center rounded-md px-3 py-2 text-sm font-medium ${
                  isActive
                    ? "bg-stone-900 text-white"
                    : "text-stone-700 hover:bg-stone-100"
                }`
              }
            >
              {link.label}
            </NavLink>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function AdminNav({
  settingsOpen,
  onToggleSettings,
  settingsSubmenuId,
  settingsSubmenuTestId,
  onNavigate,
}) {
  return (
    <nav className="mt-4 space-y-1" aria-label="Yönetim menüsü">
      {links.map((link) => (
        <NavLink
          key={link.to}
          to={link.to}
          end={link.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
              isActive
                ? "bg-stone-900 text-white"
                : "text-stone-700 hover:bg-stone-100"
            }`
          }
        >
          <link.Icon className="h-4 w-4 shrink-0" />
          {link.label}
        </NavLink>
      ))}
      <SettingsNav
        open={settingsOpen}
        onToggle={onToggleSettings}
        submenuId={settingsSubmenuId}
        submenuTestId={settingsSubmenuTestId}
        onNavigate={onNavigate}
      />
    </nav>
  );
}

export default function AdminLayout() {
  const { logout } = useAdminAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSettingsOpen, setDesktopSettingsOpen] = useState(true);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(true);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || typeof window.matchMedia !== "function") {
      return undefined;
    }

    const mediaQuery = window.matchMedia("(min-width: 768px)");
    if (!mediaQuery) {
      return undefined;
    }

    function handleMediaChange(event) {
      if (event.matches) {
        setMobileMenuOpen(false);
      }
    }

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleMediaChange);
      return () => {
        mediaQuery.removeEventListener("change", handleMediaChange);
      };
    }

    if (typeof mediaQuery.addListener === "function") {
      mediaQuery.addListener(handleMediaChange);
      return () => {
        mediaQuery.removeListener(handleMediaChange);
      };
    }

    return undefined;
  }, [mobileMenuOpen]);

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  function handleLogout() {
    setMobileMenuOpen(false);
    logout();
  }

  return (
    <div
      className="admin-pointer min-h-screen bg-stone-100 text-stone-900"
      data-testid="admin-shell"
    >
      <AdminFeedbackHost />
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col md:flex-row">
        <aside
          data-testid="admin-desktop-sidebar"
          className="hidden shrink-0 border-r border-stone-200 bg-white p-4 md:block md:w-56"
        >
          <p className="px-2 text-xs font-semibold tracking-wider text-stone-500 uppercase">
            Yönetim
          </p>
          <AdminNav
            settingsOpen={desktopSettingsOpen}
            onToggleSettings={() =>
              setDesktopSettingsOpen((current) => !current)
            }
            settingsSubmenuId="admin-settings-submenu"
            settingsSubmenuTestId="admin-settings-submenu"
          />
        </aside>
        <div className="min-w-0 flex-1">
          <header className="flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-3 md:px-6">
            <button
              type="button"
              data-testid="admin-mobile-menu-open"
              aria-label="Menüyü aç"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((current) => !current)}
              className="inline-flex items-center justify-center rounded-md border border-stone-200 p-2 text-stone-700 hover:bg-stone-100 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span
              data-testid="admin-mobile-brand"
              className="text-xs font-semibold tracking-wider text-stone-500 uppercase md:hidden"
            >
              Yönetim
            </span>
            <div className="ml-auto flex items-center gap-3">
              <a
                href="/"
                className="inline-flex items-center gap-2 text-sm font-medium text-stone-700 hover:text-stone-900"
              >
                <Store className="h-4 w-4" />
                Mağazayı Görüntüle
              </a>
              <button
                type="button"
                data-testid="admin-logout"
                onClick={handleLogout}
                className="inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-800 hover:bg-stone-50"
              >
                <LogOut className="h-4 w-4" />
                Çıkış
              </button>
            </div>
          </header>
          <main className="p-6">
            <Outlet />
          </main>
        </div>
      </div>

      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            data-testid="admin-mobile-backdrop"
            aria-label="Menüyü kapat"
            tabIndex={-1}
            onClick={closeMobileMenu}
            className="fixed inset-0 border-0 bg-stone-900/50 p-0 backdrop-blur-xs"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Yönetim menüsü"
            data-testid="admin-mobile-drawer"
            className="relative z-10 flex h-full w-72 max-w-full flex-col overflow-y-auto overscroll-contain bg-white p-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <p className="px-2 text-xs font-semibold tracking-wider text-stone-500 uppercase">
                Yönetim
              </p>
              <button
                type="button"
                data-testid="admin-mobile-menu-close"
                aria-label="Menüyü kapat"
                onClick={closeMobileMenu}
                className="inline-flex items-center justify-center rounded-md p-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <AdminNav
              settingsOpen={mobileSettingsOpen}
              onToggleSettings={() =>
                setMobileSettingsOpen((current) => !current)
              }
              settingsSubmenuId="admin-mobile-settings-submenu"
              settingsSubmenuTestId="admin-mobile-settings-submenu"
              onNavigate={closeMobileMenu}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
