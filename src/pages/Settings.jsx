import { useRef, useState } from "react";
import { Sun, Moon, Monitor, FileUp, Download, Archive, ArchiveRestore, Trash2, KeyRound, ExternalLink, CircleCheck, TriangleAlert, ImageDown } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, Segmented, Button, ConfirmDialog, downloadText, today } from "../components/ui.jsx";
import { collectionToCSV, rankingToCSV } from "../lib/csv/letterboxd.js";
import { parseBackup } from "../lib/storage/backup.js";
import { createTmdbClient, looksLikeKey } from "../lib/api/tmdb.js";

const APP_VERSION = "1.0.0";
// The official TMDB logo is not bundled yet (see README → "TMDB attribution").
// Drop an approved logo into src/assets/tmdb-logo.svg and it is shown here.
const TMDB_LOGO = Object.values(import.meta.glob("../assets/tmdb-logo.svg", { eager: true, query: "?url", import: "default" }))[0];

function Section({ title, children, id }) {
  return (
    <section className="settings-section" aria-labelledby={id}>
      <h2 id={id} className="settings-section__title">
        {title}
      </h2>
      <div className="settings-section__body">{children}</div>
    </section>
  );
}

function SettingRow({ label, hint, children }) {
  return (
    <div className="setting-row">
      <div className="setting-row__text">
        <span className="setting-row__label">{label}</span>
        {hint ? <span className="setting-row__hint">{hint}</span> : null}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

function TmdbSettings() {
  const { t, tmdbKey, setTmdbKey, notify, openDialog, movies } = useApp();
  const [value, setValue] = useState("");
  const [status, setStatus] = useState(null); // { tone, text }
  const [busy, setBusy] = useState(false);

  const saveKey = async () => {
    const key = value.trim();
    if (!looksLikeKey(key)) {
      setStatus({ tone: "error", text: t("tmdb.keyFormat") });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      await createTmdbClient(key).validate();
      setTmdbKey(key);
      setValue("");
      setStatus({ tone: "success", text: t("tmdb.keySaved") });
    } catch (e) {
      setStatus({ tone: "error", text: t(`tmdb.error.${e.code || "server"}`) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="muted small">{t("tmdb.explain")}</p>
      {tmdbKey ? (
        <SettingRow label={t("tmdb.keyActive")} hint={t("tmdb.keyStoredLocally")}>
          <code className="key-mask" aria-label={t("tmdb.keyMasked")}>
            ••••••••{tmdbKey.slice(-4).replace(/./g, "•")}
          </code>
          <Button
            variant="ghost-danger"
            onClick={() => {
              setTmdbKey("");
              notify(t("tmdb.keyRemoved"), "success");
            }}
          >
            {t("tmdb.removeKey")}
          </Button>
        </SettingRow>
      ) : (
        <form
          className="key-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveKey();
          }}
        >
          <label className="field">
            <span className="field__label">{t("tmdb.keyLabel")}</span>
            <input
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t("tmdb.keyPlaceholder")}
              data-testid="tmdb-key"
            />
          </label>
          <Button variant="primary" icon={KeyRound} type="submit" disabled={busy || !value.trim()}>
            {busy ? t("tmdb.checking") : t("tmdb.saveKey")}
          </Button>
        </form>
      )}
      {status ? (
        <div className={`notice notice--${status.tone}`} role="status">
          {status.tone === "success" ? <CircleCheck size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}
          <span>{status.text}</span>
        </div>
      ) : null}
      {tmdbKey && movies.length ? (
        <Button icon={ImageDown} onClick={() => openDialog("find-posters")}>
          {t("posters.find")}
        </Button>
      ) : null}
      <details className="howto">
        <summary>{t("tmdb.howTo")}</summary>
        <ol>
          <li>
            {t("tmdb.step1")}{" "}
            <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener noreferrer">
              themoviedb.org <ExternalLink size={12} aria-hidden="true" />
            </a>
          </li>
          <li>{t("tmdb.step2")}</li>
          <li>{t("tmdb.step3")}</li>
          <li>{t("tmdb.step4")}</li>
        </ol>
        <p className="muted small">{t("tmdb.privacy")}</p>
      </details>
    </>
  );
}

function DataSettings() {
  const { t, movies, rank, rankingStatus, movieMap, positions, openDialog, exportBackup, restoreBackup, deleteEverything, notify } = useApp();
  const [restore, setRestore] = useState(null); // parsed backup awaiting confirmation
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [wipeChecked, setWipeChecked] = useState(false);
  const fileRef = useRef(null);

  const exportCollection = () => downloadText(`filmoteka-collection-${today()}.csv`, collectionToCSV(movies, (id) => positions.get(id)));
  const exportRanking = () => downloadText(`filmoteka-ranking-${today()}.csv`, rankingToCSV(rank.result.map((id) => movieMap.get(id))));
  const backup = async () => {
    const data = await exportBackup();
    downloadText(`filmoteka-backup-${today()}.json`, JSON.stringify(data, null, 2), "application/json");
    notify(t("data.backupDone"), "success");
  };
  const onRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 200 * 1024 * 1024) return notify(t("data.restoreTooLarge"), "error");
    const parsed = parseBackup(await file.text());
    if (!parsed.ok) return notify(t(`data.restoreError.${parsed.error}`), "error");
    setRestore(parsed);
  };

  return (
    <>
      <SettingRow label={t("action.importCsv")} hint={t("data.importHint")}>
        <Button icon={FileUp} onClick={() => openDialog("import")}>
          {t("data.import")}
        </Button>
      </SettingRow>
      <SettingRow label={t("data.exportCollection")} hint={t("data.exportCollectionHint")}>
        <Button icon={Download} onClick={exportCollection} disabled={!movies.length} data-testid="export-collection">
          CSV
        </Button>
      </SettingRow>
      <SettingRow label={t("data.exportRanking")} hint={rankingStatus === "done" ? t("data.exportRankingHint") : t("data.exportRankingUnavailable")}>
        <Button icon={Download} onClick={exportRanking} disabled={rankingStatus !== "done"}>
          CSV
        </Button>
      </SettingRow>
      <SettingRow label={t("data.backup")} hint={t("data.backupHint")}>
        <Button icon={Archive} onClick={backup} data-testid="backup">
          JSON
        </Button>
      </SettingRow>
      <SettingRow label={t("data.restore")} hint={t("data.restoreHint")}>
        <Button icon={ArchiveRestore} onClick={() => fileRef.current?.click()}>
          {t("data.restoreButton")}
        </Button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onRestoreFile} data-testid="restore-input" />
      </SettingRow>
      <SettingRow label={t("data.deleteAll")} hint={t("data.deleteAllHint")}>
        <Button variant="ghost-danger" icon={Trash2} onClick={() => setConfirmWipe(true)}>
          {t("data.deleteAllButton")}
        </Button>
      </SettingRow>

      {restore ? (
        <ConfirmDialog
          title={t("data.restoreTitle")}
          message={t("data.restoreText", { n: restore.movies.length, current: movies.length })}
          confirmLabel={t("data.restoreButton")}
          onCancel={() => setRestore(null)}
          onConfirm={async () => {
            const r = restore;
            setRestore(null);
            await restoreBackup(r);
            notify(t("data.restored", { n: r.movies.length }), "success");
            if (r.skippedMovies || r.skippedPosters) notify(t("data.restoreSkipped", { movies: r.skippedMovies, posters: r.skippedPosters }), "info");
          }}
        />
      ) : null}
      {confirmWipe ? (
        <ConfirmDialog
          title={t("data.deleteAllTitle")}
          message={t("data.deleteAllText")}
          confirmLabel={t("data.deleteAllButton")}
          confirmDisabled={!wipeChecked}
          onCancel={() => {
            setConfirmWipe(false);
            setWipeChecked(false);
          }}
          onConfirm={async () => {
            setConfirmWipe(false);
            setWipeChecked(false);
            await deleteEverything();
            notify(t("data.deleted"), "success");
          }}
        >
          <label className="checkbox">
            <input type="checkbox" checked={wipeChecked} onChange={(e) => setWipeChecked(e.target.checked)} data-testid="wipe-check" />
            <span>{t("data.deleteAllCheck", { n: movies.length })}</span>
          </label>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

export default function SettingsPage() {
  const { t, settings, setSetting } = useApp();
  return (
    <div className="page page--narrow">
      <PageHeader title={t("nav.settings")} />

      <Section title={t("settings.appearance")} id="s-appearance">
        <SettingRow label={t("settings.theme")}>
          <Segmented
            label={t("settings.theme")}
            value={settings.theme}
            onChange={(v) => setSetting("theme", v)}
            options={[
              { value: "system", label: t("settings.themeSystem"), icon: Monitor },
              { value: "dark", label: t("settings.themeDark"), icon: Moon },
              { value: "light", label: t("settings.themeLight"), icon: Sun },
            ]}
          />
        </SettingRow>
        <SettingRow label={t("settings.language")}>
          <Segmented
            label={t("settings.language")}
            value={settings.lang}
            onChange={(v) => setSetting("lang", v)}
            options={[
              { value: "en", label: "English" },
              { value: "lt", label: "Lietuvių" },
            ]}
          />
        </SettingRow>
      </Section>

      <Section title={t("settings.tmdb")} id="s-tmdb">
        <TmdbSettings />
      </Section>

      <Section title={t("settings.data")} id="s-data">
        <DataSettings />
      </Section>

      <Section title={t("settings.about")} id="s-about">
        <p>{t("about.text")}</p>
        <p className="muted small">{t("about.local")}</p>
        <p className="muted small">{t("about.ai")}</p>
        <div className="attribution">
          {TMDB_LOGO ? <img src={TMDB_LOGO} alt="TMDB" className="attribution__logo" /> : null}
          <p className="small">
            {t("about.tmdbNotice")}{" "}
            <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer">
              The Movie Database (TMDB)
            </a>
          </p>
        </div>
        <p className="muted small">{t("about.licenses")}</p>
        <p className="muted small mono">v{APP_VERSION}</p>
      </Section>
    </div>
  );
}
