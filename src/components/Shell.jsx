import { LayoutDashboard, Library, ListOrdered, ChartColumn, Settings, Plus, FileUp } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { ROUTE_TO_HASH } from "./routing.js";

const NAV = [
  { route: "dashboard", icon: LayoutDashboard, key: "nav.dashboard" },
  { route: "library", icon: Library, key: "nav.library" },
  { route: "ranking", icon: ListOrdered, key: "nav.ranking", match: ["ranking", "results"] },
  { route: "stats", icon: ChartColumn, key: "nav.stats" },
  { route: "settings", icon: Settings, key: "nav.settings" },
];

export function Logo() {
  return (
    <a href="#/" className="logo" aria-label="Filmoteka">
      <svg className="logo__mark" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M3 8h18M3 16h18M8 3v5M16 3v5M8 16v5M16 16v5" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="1.8" fill="var(--accent)" stroke="none" />
      </svg>
      <span className="logo__text">Filmoteka</span>
    </a>
  );
}

function NavLink({ item, route, compact = false }) {
  const { t } = useApp();
  const active = (item.match || [item.route]).includes(route);
  const Icon = item.icon;
  return (
    <a href={ROUTE_TO_HASH[item.route]} className={`nav-link ${active ? "is-active" : ""}`} aria-current={active ? "page" : undefined}>
      <Icon size={compact ? 20 : 18} strokeWidth={1.75} aria-hidden="true" />
      <span className="nav-link__label">{t(item.key)}</span>
    </a>
  );
}

export function Sidebar({ route }) {
  const { t, openDialog, movies } = useApp();
  return (
    <aside className="sidebar">
      <Logo />
      <div className="sidebar__actions">
        <button type="button" className="btn btn--primary sidebar__add" onClick={() => openDialog("movie")}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          <span>{t("action.addMovie")}</span>
        </button>
        <button type="button" className="btn btn--ghost sidebar__import" onClick={() => openDialog("import")} aria-label={t("action.importCsv")} title={t("action.importCsv")}>
          <FileUp size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{t("action.importCsv")}</span>
        </button>
      </div>
      <nav className="sidebar__nav" aria-label={t("nav.main")}>
        {NAV.map((item) => (
          <NavLink key={item.route} item={item} route={route} />
        ))}
      </nav>
      <p className="sidebar__foot">{t("count.movies", { n: movies.length })}</p>
    </aside>
  );
}

export function MobileTopBar({ route }) {
  const { t, openDialog } = useApp();
  return (
    <header className="topbar">
      <Logo />
      <div className="topbar__actions">
        <button type="button" className="icon-btn icon-btn--accent" onClick={() => openDialog("add-menu")} aria-label={t("action.add")} title={t("action.add")}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <a href="#/settings" className={`icon-btn ${route === "settings" ? "is-active" : ""}`} aria-label={t("nav.settings")} title={t("nav.settings")}>
          <Settings size={20} strokeWidth={1.75} aria-hidden="true" />
        </a>
      </div>
    </header>
  );
}

export function BottomNav({ route }) {
  const { t } = useApp();
  return (
    <nav className="bottom-nav" aria-label={t("nav.main")}>
      {NAV.filter((i) => i.route !== "settings").map((item) => (
        <NavLink key={item.route} item={item} route={route} compact />
      ))}
    </nav>
  );
}
