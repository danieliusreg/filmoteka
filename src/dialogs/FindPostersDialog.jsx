import { useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, CircleCheck, TriangleAlert, Info } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { Dialog, Button, ProgressBar } from "../components/ui.jsx";

const hasOwnPoster = (m) => m.hasUpload || Boolean(m.posterUrl);

/**
 * Automatic TMDB lookup.
 *   missing – movies without any poster (including earlier "unsure" ones)
 *   recheck – movies matched automatically before; re-checked with the
 *             stricter matcher (fixes wrong matches from the first version)
 * Posters the user uploaded, linked or picked by hand are never touched.
 * Only reliable matches are applied; the rest is marked "needs review".
 */
export function FindPostersDialog() {
  const { t, movies, tmdb, updateMovie, closeDialog, openDialog } = useApp();
  const groups = useMemo(
    () => ({
      missing: movies.filter((m) => !hasOwnPoster(m) && !m.posterPath && m.posterSource !== "manual"),
      recheck: movies.filter((m) => !hasOwnPoster(m) && m.posterSource === "auto" && m.tmdbId),
    }),
    [movies],
  );
  const manualCount = movies.filter((m) => hasOwnPoster(m) || m.posterSource === "manual").length;
  const [scope, setScope] = useState(groups.missing.length ? "missing" : "recheck");
  const [state, setState] = useState({ phase: "ready", done: 0, found: 0, changed: 0, unsure: [], error: null });
  const [targets, setTargets] = useState([]);
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    const list = groups[scope];
    setTargets(list);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let done = 0;
    let found = 0;
    let changed = 0;
    const unsure = [];
    setState({ phase: "running", done, found, changed, unsure, error: null });
    const queue = [...list];
    const worker = async () => {
      while (queue.length && !ctrl.signal.aborted) {
        const m = queue.shift();
        try {
          // English search: Letterboxd titles are English/original titles.
          const r = await tmdb.match(m.title, m.year, { language: "en-US", signal: ctrl.signal });
          if (r.status === "match") {
            found++;
            const res = r.result;
            if (res.tmdbId !== m.tmdbId || res.type !== m.tmdbType || res.posterPath !== m.posterPath || m.matchStatus) {
              changed++;
              updateMovie(m.id, { tmdbId: res.tmdbId, tmdbType: res.type, posterPath: res.posterPath, genreIds: res.genreIds, year: m.year ?? res.year, posterSource: "auto", matchStatus: null });
            }
          } else {
            unsure.push(m);
            updateMovie(m.id, { matchStatus: "unsure" });
          }
        } catch (e) {
          if (["invalidKey", "offline", "noKey"].includes(e.code)) {
            ctrl.abort();
            setState((s) => ({ ...s, phase: "error", error: t(`tmdb.error.${e.code}`) }));
            return;
          }
          if (e.code === "aborted") return;
        }
        done++;
        setState((s) => (s.phase === "running" ? { ...s, done, found, changed, unsure: [...unsure] } : s));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setState((s) => (s.phase === "running" ? { ...s, phase: ctrl.signal.aborted ? "cancelled" : "finished", done, found, changed, unsure: [...unsure] } : s));
  };

  const cancel = () => {
    abortRef.current?.abort();
    setState((s) => ({ ...s, phase: "cancelled" }));
  };

  const ready = state.phase === "ready";
  return (
    <Dialog
      title={t("posters.title")}
      onClose={closeDialog}
      footer={
        ready ? (
          <>
            <Button onClick={closeDialog}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={run} disabled={!tmdb || groups[scope].length === 0} data-testid="posters-start">
              {t("posters.start", { n: groups[scope].length })}
            </Button>
          </>
        ) : state.phase === "running" ? (
          <Button onClick={cancel}>{t("common.stop")}</Button>
        ) : (
          <Button variant="primary" onClick={closeDialog}>
            {t("common.done")}
          </Button>
        )
      }
    >
      {!tmdb ? <p className="muted">{t("posters.noKey")}</p> : null}
      {tmdb && ready ? (
        <fieldset className="radio-cards">
          <legend className="field__label">{t("posters.scope")}</legend>
          <label className={`radio-card ${scope === "missing" ? "is-active" : ""}`}>
            <input type="radio" name="scope" checked={scope === "missing"} onChange={() => setScope("missing")} />
            <span>
              <strong>{t("posters.missing", { n: groups.missing.length })}</strong>
              <small>{t("posters.missingHint")}</small>
            </span>
          </label>
          <label className={`radio-card ${scope === "recheck" ? "is-active" : ""}`}>
            <input type="radio" name="scope" checked={scope === "recheck"} onChange={() => setScope("recheck")} data-testid="scope-recheck" />
            <span>
              <strong>{t("posters.recheck", { n: groups.recheck.length })}</strong>
              <small>{t("posters.recheckHint")}</small>
            </span>
          </label>
          {manualCount ? (
            <p className="muted small row">
              <Info size={14} aria-hidden="true" /> {t("posters.manualKept", { n: manualCount })}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      {state.phase === "running" ? (
        <div className="stack">
          <p className="row">
            <LoaderCircle size={16} className="spin" aria-hidden="true" /> {t("posters.progress", { done: state.done, total: targets.length })}
          </p>
          <ProgressBar value={state.done} max={targets.length} label={t("posters.title")} />
        </div>
      ) : null}
      {["finished", "cancelled"].includes(state.phase) ? (
        <div className="stack">
          <p className="row" data-testid="posters-result">
            <CircleCheck size={18} className="accent" aria-hidden="true" /> {t("posters.result2", { found: state.found, changed: state.changed, unsure: state.unsure.length, total: state.done })}
          </p>
          {state.unsure.length ? (
            <div className="stack">
              <p className="muted small">{t("posters.reviewIntro")}</p>
              <ul className="review-list" data-testid="review-list">
                {state.unsure.slice(0, 50).map((m) => (
                  <li key={m.id}>
                    <span>
                      {m.title} <span className="muted mono small">{m.year ?? ""}</span>
                    </span>
                    <Button size="sm" onClick={() => openDialog("movie", { movieId: m.id })}>
                      {t("posters.choose")}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
      {state.phase === "error" ? (
        <div className="notice notice--error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{state.error}</span>
        </div>
      ) : null}
      <p className="muted small">{t("posters.attribution")}</p>
    </Dialog>
  );
}
