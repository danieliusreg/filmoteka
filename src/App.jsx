import { Plus, FileUp } from "lucide-react";
import { AppProvider, useApp } from "./state/AppContext.jsx";
import { useRoute } from "./components/routing.js";
import { Sidebar, MobileTopBar, BottomNav } from "./components/Shell.jsx";
import { Dialog, Toasts } from "./components/ui.jsx";
import { MovieDialog } from "./dialogs/MovieDialog.jsx";
import { ImportDialog } from "./dialogs/ImportDialog.jsx";
import { FindPostersDialog } from "./dialogs/FindPostersDialog.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Library from "./pages/Library.jsx";
import Ranking from "./pages/Ranking.jsx";
import Statistics from "./pages/Statistics.jsx";
import SettingsPage from "./pages/Settings.jsx";

function AddMenu() {
  const { t, openDialog, closeDialog } = useApp();
  return (
    <Dialog title={t("action.add")} onClose={closeDialog} size="sm">
      <div className="add-menu">
        <button type="button" className="add-menu__item" onClick={() => openDialog("movie")}>
          <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>{t("action.addMovie")}</strong>
            <small>{t("addMenu.manual")}</small>
          </span>
        </button>
        <button type="button" className="add-menu__item" onClick={() => openDialog("import")}>
          <FileUp size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>{t("action.importCsv")}</strong>
            <small>{t("addMenu.letterboxd")}</small>
          </span>
        </button>
      </div>
    </Dialog>
  );
}

function Dialogs() {
  const { dialog } = useApp();
  if (!dialog) return null;
  const key = `${dialog.type}-${dialog.props.movieId || ""}`;
  switch (dialog.type) {
    case "movie":
      return <MovieDialog key={key} {...dialog.props} />;
    case "import":
      return <ImportDialog key={key} />;
    case "find-posters":
      return <FindPostersDialog key={key} {...dialog.props} />;
    case "add-menu":
      return <AddMenu key={key} />;
    default:
      return null;
  }
}

function Layout() {
  const route = useRoute();
  const { t } = useApp();
  const Page = { dashboard: Dashboard, library: Library, ranking: Ranking, results: Ranking, stats: Statistics, settings: SettingsPage }[route];
  return (
    <div className="app">
      <a
        href="#/"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault(); // hash routing: do not change the URL
          document.getElementById("main")?.focus();
        }}
      >
        {t("common.skipToContent")}
      </a>
      <Sidebar route={route} />
      <MobileTopBar route={route} />
      <main id="main" className="main" tabIndex={-1}>
        <Page route={route} />
      </main>
      <BottomNav route={route} />
      <Dialogs />
      <Toasts />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Layout />
    </AppProvider>
  );
}
