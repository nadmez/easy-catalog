import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const { logoutMock } = vi.hoisted(() => ({
  logoutMock: vi.fn(),
}));

vi.mock("@/components/admin/AdminAuthGate", () => ({
  useAdminAuth: () => ({ logout: logoutMock }),
}));

import AdminLayout from "@/components/admin/AdminLayout";

const ADMIN_ROUTES = [
  { path: "/admin", label: "Dashboard" },
  { path: "/admin/kategoriler", label: "Kategoriler" },
  { path: "/admin/nitelikler", label: "Nitelikler" },
  { path: "/admin/urunler", label: "Ürünler" },
  { path: "/admin/ayarlar", label: "Site Ayarları" },
  {
    path: "/admin/ayarlar/menu-kategorileri",
    label: "Menü Kategorileri",
  },
  { path: "/admin/ayarlar/vitrin", label: "Vitrin" },
];

const PRIMARY_NAV_ITEMS = [
  { label: "Dashboard", href: "/admin" },
  { label: "Kategoriler", href: "/admin/kategoriler" },
  { label: "Nitelikler", href: "/admin/nitelikler" },
  { label: "Ürünler", href: "/admin/urunler" },
];

const SETTINGS_SUBMENU_ITEMS = [
  { label: "Site Ayarları", href: "/admin/ayarlar" },
  { label: "Menü Kategorileri", href: "/admin/ayarlar/menu-kategorileri" },
  { label: "Vitrin", href: "/admin/ayarlar/vitrin" },
];

function RouteProbe({ label }) {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <div>
      <p data-testid="route-pathname">{location.pathname}</p>
      <p data-testid="route-label">{label}</p>
      <button
        type="button"
        data-testid="external-navigate-products"
        onClick={() => navigate("/admin/urunler")}
      >
        Ürünlere Git
      </button>
    </div>
  );
}

function renderAdminLayout(initialEntry = "/admin") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route element={<AdminLayout />}>
          {ADMIN_ROUTES.map((route) => (
            <Route
              key={route.path}
              path={route.path}
              element={<RouteProbe label={route.label} />}
            />
          ))}
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

function hasAncestorWithClass(element, className) {
  let current = element.parentElement;
  while (current) {
    if (current.classList.contains(className)) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function installMatchMediaStub(initialMatches = false) {
  const listenersByQuery = new Map();
  const mqlByQuery = new Map();

  window.matchMedia = vi.fn((query) => {
    if (!listenersByQuery.has(query)) {
      listenersByQuery.set(query, new Set());
    }
    const listeners = listenersByQuery.get(query);

    if (!mqlByQuery.has(query)) {
      const mql = {
        matches: initialMatches,
        media: query,
        onchange: null,
        addEventListener: vi.fn((eventName, callback) => {
          if (eventName === "change") {
            listeners.add(callback);
          }
        }),
        removeEventListener: vi.fn((eventName, callback) => {
          if (eventName === "change") {
            listeners.delete(callback);
          }
        }),
        addListener: vi.fn((callback) => {
          listeners.add(callback);
        }),
        removeListener: vi.fn((callback) => {
          listeners.delete(callback);
        }),
        dispatchEvent: vi.fn(),
      };
      mqlByQuery.set(query, mql);
    }

    return mqlByQuery.get(query);
  });

  return {
    triggerChange(query, matches) {
      const mql = mqlByQuery.get(query);
      if (mql) {
        mql.matches = matches;
      }
      const event = { matches, media: query };
      const listeners = listenersByQuery.get(query);
      if (listeners) {
        listeners.forEach((listener) => listener(event));
      }
      if (mql && typeof mql.onchange === "function") {
        mql.onchange(event);
      }
    },
  };
}

const hadOwnMatchMedia = Object.prototype.hasOwnProperty.call(
  window,
  "matchMedia"
);
const originalMatchMedia = window.matchMedia;

afterEach(() => {
  vi.restoreAllMocks();
  logoutMock.mockReset();
  if (hadOwnMatchMedia) {
    window.matchMedia = originalMatchMedia;
  } else {
    delete window.matchMedia;
  }
});

describe("AdminLayout responsive desktop sidebar and mobile header", () => {
  it("keeps admin-shell with admin-pointer and renders persistent md desktop sidebar without horizontal scroll", () => {
    renderAdminLayout("/admin");

    const shell = screen.getByTestId("admin-shell");
    expect(shell).toHaveClass("admin-pointer");

    const sidebar = screen.getByTestId("admin-desktop-sidebar");
    expect(sidebar.tagName).toBe("ASIDE");
    expect(sidebar).toHaveClass("hidden", "md:block", "md:w-56");
    expect(sidebar).not.toHaveClass("overflow-x-auto");
    expect(sidebar.querySelector(".overflow-x-auto")).toBeNull();

    expect(within(sidebar).getByText("Yönetim")).toBeInTheDocument();

    const nav = within(sidebar).getByRole("navigation", {
      name: "Yönetim menüsü",
    });
    expect(nav.tagName).toBe("NAV");
    expect(nav).not.toHaveClass("overflow-x-auto");

    PRIMARY_NAV_ITEMS.forEach(({ label, href }) => {
      const link = within(nav).getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
    });

    const settingsBtn = within(sidebar).getByRole("button", {
      name: "Ayarlar",
    });
    expect(settingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(settingsBtn).toHaveAttribute(
      "aria-controls",
      "admin-settings-submenu"
    );

    const submenu = within(sidebar).getByTestId("admin-settings-submenu");
    expect(submenu).toHaveAttribute("id", "admin-settings-submenu");
    SETTINGS_SUBMENU_ITEMS.forEach(({ label, href }) => {
      const link = within(submenu).getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
    });
  });

  it("renders mobile hamburger button and Yönetim brand on the left of top header and store link + logout on the right", () => {
    renderAdminLayout("/admin");

    const shell = screen.getByTestId("admin-shell");
    const header = shell.querySelector("header");
    expect(header).not.toBeNull();

    const openBtn = within(header).getByTestId("admin-mobile-menu-open");
    expect(openBtn.tagName).toBe("BUTTON");
    expect(openBtn).toHaveAttribute("type", "button");
    expect(openBtn).toHaveAttribute("aria-label", "Menüyü aç");
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
    expect(openBtn).toHaveClass("md:hidden");
    expect(openBtn.querySelector("svg")).not.toBeNull();

    const mobileBrand = within(header).getByTestId("admin-mobile-brand");
    expect(mobileBrand).toHaveTextContent("Yönetim");
    expect(mobileBrand).toHaveClass("md:hidden");

    const storeLink = within(header).getByRole("link", {
      name: /Mağazayı Görüntüle/i,
    });
    expect(storeLink).toHaveAttribute("href", "/");

    const logoutBtn = within(header).getByTestId("admin-logout");
    expect(logoutBtn).toHaveTextContent("Çıkış");

    expect(
      openBtn.compareDocumentPosition(mobileBrand) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      mobileBrand.compareDocumentPosition(storeLink) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      storeLink.compareDocumentPosition(logoutBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});

describe("AdminLayout mobile slide-over navigation drawer", () => {
  it("does not render admin-mobile-drawer initially and opens an accessible md:hidden slide-over dialog with backdrop, icons, and links when hamburger is clicked", () => {
    const { container } = renderAdminLayout("/admin");

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("admin-mobile-backdrop")
    ).not.toBeInTheDocument();

    fireEvent.click(openBtn);

    expect(openBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("admin-mobile-backdrop")).toBeInTheDocument();

    const drawer = screen.getByTestId("admin-mobile-drawer");
    expect(drawer).toHaveAttribute("role", "dialog");
    expect(drawer).toHaveAttribute("aria-modal", "true");
    expect(drawer).toHaveAttribute("aria-label", "Yönetim menüsü");
    expect(hasAncestorWithClass(drawer, "md:hidden")).toBe(true);

    expect(within(drawer).getByText("Yönetim")).toBeInTheDocument();
    const closeBtn = within(drawer).getByTestId("admin-mobile-menu-close");
    expect(closeBtn.tagName).toBe("BUTTON");
    expect(closeBtn).toHaveAttribute("type", "button");
    expect(closeBtn).toHaveAttribute("aria-label", "Menüyü kapat");
    expect(closeBtn.querySelector("svg")).not.toBeNull();

    PRIMARY_NAV_ITEMS.forEach(({ label, href }) => {
      const link = within(drawer).getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
      expect(link.querySelector("svg")).not.toBeNull();
    });

    const mobileSettingsBtn = within(drawer).getByRole("button", {
      name: "Ayarlar",
    });
    expect(mobileSettingsBtn).toHaveAttribute("type", "button");
    expect(mobileSettingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(mobileSettingsBtn).toHaveAttribute(
      "aria-controls",
      "admin-mobile-settings-submenu"
    );

    const mobileSubmenu = within(drawer).getByTestId(
      "admin-mobile-settings-submenu"
    );
    expect(mobileSubmenu).toHaveAttribute(
      "id",
      "admin-mobile-settings-submenu"
    );
    SETTINGS_SUBMENU_ITEMS.forEach(({ label, href }) => {
      const link = within(mobileSubmenu).getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
    });

    // Verify no duplicate HTML id attributes when both desktop and mobile submenus are in the DOM
    expect(container.querySelectorAll("#admin-settings-submenu")).toHaveLength(
      1
    );
    expect(
      container.querySelectorAll("#admin-mobile-settings-submenu")
    ).toHaveLength(1);
    const allIds = Array.from(container.querySelectorAll("[id]")).map(
      (el) => el.id
    );
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("applies active route classes to the matching link and highlights Ayarlar toggle when pathname starts with /admin/ayarlar", () => {
    const { unmount } = renderAdminLayout("/admin/kategoriler");

    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    let drawer = screen.getByTestId("admin-mobile-drawer");

    const categoriesLink = within(drawer).getByRole("link", {
      name: "Kategoriler",
    });
    const dashboardLink = within(drawer).getByRole("link", {
      name: "Dashboard",
    });
    const settingsBtnOnCategories = within(drawer).getByRole("button", {
      name: "Ayarlar",
    });

    expect(categoriesLink).toHaveClass("bg-stone-900", "text-white");
    expect(dashboardLink).not.toHaveClass("bg-stone-900");
    expect(settingsBtnOnCategories).not.toHaveClass("bg-stone-200");

    unmount();

    renderAdminLayout("/admin/ayarlar/vitrin");
    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    drawer = screen.getByTestId("admin-mobile-drawer");

    const showcaseLink = within(drawer).getByRole("link", { name: "Vitrin" });
    const siteSettingsLink = within(drawer).getByRole("link", {
      name: "Site Ayarları",
    });
    const settingsBtnOnShowcase = within(drawer).getByRole("button", {
      name: "Ayarlar",
    });

    expect(showcaseLink).toHaveClass("bg-stone-900", "text-white");
    expect(siteSettingsLink).not.toHaveClass("bg-stone-900");
    expect(settingsBtnOnShowcase).toHaveClass("bg-stone-200", "text-stone-900");
  });

  it("toggles mobile Ayarlar submenu without closing the drawer and preserves its state across drawer close/reopen independently of desktop sidebar", () => {
    renderAdminLayout("/admin");

    const desktopSidebar = screen.getByTestId("admin-desktop-sidebar");
    const desktopSettingsBtn = within(desktopSidebar).getByRole("button", {
      name: "Ayarlar",
    });
    expect(desktopSettingsBtn).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    let drawer = screen.getByTestId("admin-mobile-drawer");
    let mobileSettingsBtn = within(drawer).getByRole("button", {
      name: "Ayarlar",
    });
    expect(mobileSettingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      within(drawer).getByTestId("admin-mobile-settings-submenu")
    ).toBeVisible();

    // Collapse mobile Ayarlar submenu: drawer stays open, desktop submenu stays expanded
    fireEvent.click(mobileSettingsBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();
    expect(mobileSettingsBtn).toHaveAttribute("aria-expanded", "false");
    const collapsedSubmenu = within(drawer).queryByTestId(
      "admin-mobile-settings-submenu"
    );
    if (collapsedSubmenu) {
      expect(collapsedSubmenu).not.toBeVisible();
    } else {
      expect(collapsedSubmenu).toBeNull();
    }
    expect(desktopSettingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      within(desktopSidebar).getByTestId("admin-settings-submenu")
    ).toBeInTheDocument();

    // Close and reopen mobile drawer: collapsed state is preserved
    fireEvent.click(within(drawer).getByTestId("admin-mobile-menu-close"));
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    drawer = screen.getByTestId("admin-mobile-drawer");
    mobileSettingsBtn = within(drawer).getByRole("button", { name: "Ayarlar" });
    expect(mobileSettingsBtn).toHaveAttribute("aria-expanded", "false");
    const reopenedCollapsedSubmenu = within(drawer).queryByTestId(
      "admin-mobile-settings-submenu"
    );
    if (reopenedCollapsedSubmenu) {
      expect(reopenedCollapsedSubmenu).not.toBeVisible();
    } else {
      expect(reopenedCollapsedSubmenu).toBeNull();
    }

    // Collapse desktop Ayarlar, expand mobile Ayarlar, close and reopen drawer
    fireEvent.click(desktopSettingsBtn);
    expect(desktopSettingsBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(mobileSettingsBtn);
    expect(mobileSettingsBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      within(drawer).getByTestId("admin-mobile-settings-submenu")
    ).toBeVisible();

    fireEvent.click(within(drawer).getByTestId("admin-mobile-menu-close"));
    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    drawer = screen.getByTestId("admin-mobile-drawer");
    expect(
      within(drawer).getByRole("button", { name: "Ayarlar" })
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      within(drawer).getByTestId("admin-mobile-settings-submenu")
    ).toBeVisible();
    expect(desktopSettingsBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("navigates and closes admin-mobile-drawer when clicking any of the 7 navigation links", () => {
    renderAdminLayout("/admin");

    const navigationSequence = [
      { label: "Kategoriler", path: "/admin/kategoriler" },
      { label: "Nitelikler", path: "/admin/nitelikler" },
      { label: "Ürünler", path: "/admin/urunler" },
      { label: "Site Ayarları", path: "/admin/ayarlar" },
      {
        label: "Menü Kategorileri",
        path: "/admin/ayarlar/menu-kategorileri",
      },
      { label: "Vitrin", path: "/admin/ayarlar/vitrin" },
      { label: "Dashboard", path: "/admin" },
    ];

    const openBtn = screen.getByTestId("admin-mobile-menu-open");

    navigationSequence.forEach(({ label, path }) => {
      fireEvent.click(openBtn);
      const drawer = screen.getByTestId("admin-mobile-drawer");
      fireEvent.click(within(drawer).getByRole("link", { name: label }));

      expect(
        screen.queryByTestId("admin-mobile-drawer")
      ).not.toBeInTheDocument();
      expect(openBtn).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByTestId("route-pathname")).toHaveTextContent(path);
    });
  });

  it("closes admin-mobile-drawer via close button, backdrop click, and Escape key", () => {
    renderAdminLayout("/admin");
    const openBtn = screen.getByTestId("admin-mobile-menu-open");

    // 1. Close button
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("admin-mobile-menu-close"));
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");

    // 2. Backdrop click
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("admin-mobile-backdrop"));
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");

    // 3. Escape key
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
  });
});

describe("AdminLayout mobile drawer edge cases", () => {
  it("performs a safe no-op when Escape is pressed while closed and cleans up keydown listeners on unmount", () => {
    const activeWindowKeydownHandlers = new Set();
    const activeDocumentKeydownHandlers = new Set();

    const origWindowAdd = window.addEventListener.bind(window);
    const origWindowRemove = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRemove = document.removeEventListener.bind(document);

    vi.spyOn(window, "addEventListener").mockImplementation(
      (type, listener, options) => {
        if (type === "keydown") {
          activeWindowKeydownHandlers.add(listener);
        }
        return origWindowAdd(type, listener, options);
      }
    );
    vi.spyOn(window, "removeEventListener").mockImplementation(
      (type, listener, options) => {
        if (type === "keydown") {
          activeWindowKeydownHandlers.delete(listener);
        }
        return origWindowRemove(type, listener, options);
      }
    );
    vi.spyOn(document, "addEventListener").mockImplementation(
      (type, listener, options) => {
        if (type === "keydown") {
          activeDocumentKeydownHandlers.add(listener);
        }
        return origDocAdd(type, listener, options);
      }
    );
    vi.spyOn(document, "removeEventListener").mockImplementation(
      (type, listener, options) => {
        if (type === "keydown") {
          activeDocumentKeydownHandlers.delete(listener);
        }
        return origDocRemove(type, listener, options);
      }
    );

    const { unmount } = renderAdminLayout("/admin");

    expect(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    }).not.toThrow();
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();

    // Open drawer before unmount to verify active keydown listener cleanup
    fireEvent.click(screen.getByTestId("admin-mobile-menu-open"));
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();
    expect(
      activeWindowKeydownHandlers.size + activeDocumentKeydownHandlers.size
    ).toBeGreaterThan(0);

    unmount();

    expect(activeWindowKeydownHandlers.size).toBe(0);
    expect(activeDocumentKeydownHandlers.size).toBe(0);
    expect(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    }).not.toThrow();
  });

  it("closes admin-mobile-drawer when clicking the link for the already-active route", () => {
    renderAdminLayout("/admin/kategoriler");

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    fireEvent.click(openBtn);
    const drawer = screen.getByTestId("admin-mobile-drawer");

    fireEvent.click(within(drawer).getByRole("link", { name: "Kategoriler" }));

    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("route-pathname")).toHaveTextContent(
      "/admin/kategoriler"
    );
  });

  it("closes admin-mobile-drawer automatically when location.pathname changes externally", () => {
    renderAdminLayout("/admin");

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("external-navigate-products"));

    expect(screen.getByTestId("route-pathname")).toHaveTextContent(
      "/admin/urunler"
    );
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("closes admin-mobile-drawer and invokes logout() when admin-logout is clicked while drawer is open", () => {
    renderAdminLayout("/admin");

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("admin-logout"));

    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("closes admin-mobile-drawer when (min-width: 768px) matchMedia listener fires with matches: true", () => {
    const media = installMatchMediaStub(false);
    renderAdminLayout("/admin");

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    fireEvent.click(openBtn);
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    act(() => {
      media.triggerChange("(min-width: 768px)", false);
    });
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    act(() => {
      media.triggerChange("(min-width: 768px)", true);
    });
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
    expect(openBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("renders and opens/closes admin-mobile-drawer without throwing when window.matchMedia is undefined", () => {
    window.matchMedia = undefined;
    expect(window.matchMedia).toBeUndefined();

    expect(() => renderAdminLayout("/admin")).not.toThrow();

    const openBtn = screen.getByTestId("admin-mobile-menu-open");
    expect(() => fireEvent.click(openBtn)).not.toThrow();
    expect(screen.getByTestId("admin-mobile-drawer")).toBeInTheDocument();

    expect(() =>
      fireEvent.click(screen.getByTestId("admin-mobile-menu-close"))
    ).not.toThrow();
    expect(screen.queryByTestId("admin-mobile-drawer")).not.toBeInTheDocument();
  });
});
