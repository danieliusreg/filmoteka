import { useEffect, useRef, useState } from "react";
import { LoaderCircle, CircleCheck, TriangleAlert } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { Dialog, Button, ProgressBar } from "../components/ui.jsx";

/**
 * Looks up movies without TMDB data and stores the TMDB id, poster path and
 * genre ids (not the image itself). Can be cancelled at any time; results
 * found so far are kept.
 */
export function FindPostersDialog() {
  const { t, movies, tmdb, tmdbLang, updateMovie, closeDialog } = useApp();
  const [targets] = useState(() => movies.filter((m) => !m.tmdbId));
  const [state, setState] = useState({ phase: "ready", done: 0, found: 0, error: null });
  const abortRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let done = 0;
    let found = 0;
    setState({ phase: "running", done, found, error: null });
    const queue = [...targets];
    const worker = async () => {
      while (queue.length && !ctrl.signal.aborted) {
        const m = queue.shift();
        try {
          const r = await tmdb.findBestMatch(m.title, m.year, { language: tmdbLang, signal: ctrl.signal });
          if (r) {
            found++;
            updateMovie(m.id, { tmdbId: r.tmdbId, posterPath: r.posterPath, genreIds: r.genreIds, year: m.year ?? r.year });
          }
        } catch (e) {
          if (["invalidKey", "offline", "noKey"].includes(e.code)) {
            ctrl.abort();
            setState((s) => ({ ...s, phase: "error", error: t(`tmdb.error.${e.code}`) }));
            return;
          }
          if (e.code === "aborted") return;
          // notFound / server / rateLimited after retry: skip this movie
        }
        done++;
        setState((s) => (s.phase === "running" ? { ...s, done, found } : s));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setState((s) => (s.phase === "running" ? { ...s, phase: ctrl.signal.aborted ? "cancelled" : "finished", done, found } : s));
  };

  const cancel = () => {
    abortRef.current?.abort();
    setState((s) => ({ ...s, phase: "cancelled" }));
  };

  return (
    <Dialog
      title={t("posters.title")}
      onClose={closeDialog}
      size="sm"
      footer={
        state.phase === "ready" ? (
          <>
            <Button onClick={closeDialog}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={run} disabled={!tmdb || targets.length === 0}>
              {t("posters.start", { n: targets.length })}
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
      {tmdb && state.phase === "ready" ? <p className="muted">{targets.length ? t("posters.intro", { n: targets.length }) : t("posters.nothing")}</p> : null}
      {state.phase === "running" ? (
        <div className="stack">
          <p className="row">
            <LoaderCircle size={16} className="spin" aria-hidden="true" /> {t("posters.progress", { done: state.done, total: targets.length })}
          </p>
          <ProgressBar value={state.done} max={targets.length} label={t("posters.title")} />
        </div>
      ) : null}
      {["finished", "cancelled"].includes(state.phase) ? (
        <p className="row">
          <CircleCheck size={18} className="accent" aria-hidden="true" /> {t("posters.result", { found: state.found, total: state.done })}
        </p>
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
