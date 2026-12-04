import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListOrdered, Undo2, RotateCcw, Download, ArrowRight, Keyboard, Trophy, Plus, SkipForward, Equal, Zap, Crown, Layers, Info, FileUp, ArrowUpDown, Star } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, Button, EmptyState, ProgressBar, ConfirmDialog, downloadText, today } from "../components/ui.jsx";
import { Poster } from "../components/Poster.jsx";
import { ReorderList } from "../components/ReorderList.jsx";
import { estimateMode, groupByRating, RATING_STEPS, MODES } from "../lib/ranking/store.js";
import { mergeSortMax } from "../lib/ranking/engine.js";
import { rankingToCSV } from "../lib/csv/letterboxd.js";
import { starLabel } from "../lib/movies.js";
import { navigate } from "../components/routing.js";

const COOLDOWN_MS = 320;
const SECONDS_PER_CHOICE = 5; // rough average used for the time estimate
const MODE_ICON = { quick: Zap, top10: Crown, full: Layers };

export function RatingLabel({ rating }) {
  const { t } = useApp();
  if (rating === "none" || rating === null || rating === undefined) return <span>{t("rating.none")}</span>;
  return (
    <span className="stars" aria-label={t("rating.aria", { n: rating })} title={t("rating.aria", { n: rating })}>
      {starLabel(rating)}
    </span>
  );
}

const minutes = (n) => Math.max(1, Math.round((n * SECONDS_PER_CHOICE) / 60));

// ── Mode picker ───────────────────────────────────────────────────────────

function defaultQuickRatings(groups) {
  const top = groups.filter((g) => g.rating !== "none" && g.rating >= 4).map((g) => g.rating);
  if (groups.filter((g) => top.includes(g.rating)).reduce((n, g) => n + g.ids.length, 0) >= 2) return top;
  const out = [];
  let n = 0;
  for (const g of groups) {
    if (g.rating === "none") continue;
    out.push(g.rating);
    n += g.ids.length;
    if (n >= 10) break;
  }
  return out;
}

function ModePicker({ onClose }) {
  const { t, movies, ranking, views, rankCtx, startMode, setActiveMode, setModeOptions, openDialog } = useApp();
  const ids = useMemo(() => movies.map((m) => m.id), [movies]);
  const groups = useMemo(() => groupByRating(ids, rankCtx.ratingOf), [ids, rankCtx]);
  const rated = movies.filter((m) => m.rating).length;
  const [mode, setMode] = useState(ranking?.active && views[ranking.active] ? ranking.active : rated ? "quick" : "top10");
  const [quickRatings, setQuickRatings] = useState(() => views.quick?.session.ratings || defaultQuickRatings(groups));
  const [minRating, setMinRating] = useState(() => views.top10?.session.minRating ?? null);
  const [confirmRestart, setConfirmRestart] = useState(false);

  const opts = mode === "quick" ? { ratings: quickRatings } : mode === "top10" ? { minRating } : {};
  const estimates = useMemo(() => {
    const out = {};
    out.full = estimateMode("full", ids, {}, ranking, rankCtx);
    out.top10 = estimateMode("top10", ids, { minRating: mode === "top10" ? minRating : views.top10?.session.minRating ?? null }, ranking, rankCtx);
    out.quick = estimateMode("quick", ids, { ratings: quickRatings }, ranking, rankCtx);
    return out;
  }, [ids, ranking, rankCtx, mode, minRating, quickRatings, views]);

  const existing = views[mode];
  const optionsChanged =
    existing &&
    ((mode === "quick" && [...quickRatings].sort().join() !== [...(existing.session.ratings || [])].sort().join()) ||
      (mode === "top10" && minRating !== existing.session.minRating));
  const est = estimates[mode];
  const canStart = mode === "quick" ? rated > 0 && est.count >= 1 : (mode === "top10" ? est.count : movies.length) >= 2;

  const start = () => {
    startMode(mode, opts);
    onClose?.();
  };

  const thresholds = [4.5, 4, 3.5, 3, 2.5].map((r) => ({ r, n: movies.filter((m) => m.rating >= r).length })).filter((x) => x.n >= 2 && x.n < movies.length);

  return (
    <section className="mode-picker" aria-labelledby="mode-picker-title">
      <h2 id="mode-picker-title" className="section__title">
        {t("modes.title")}
      </h2>
      <div className="mode-cards" role="radiogroup" aria-label={t("modes.title")}>
        {MODES.map((m) => {
          const Icon = MODE_ICON[m];
          const e = estimates[m];
          const v = views[m];
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`mode-card ${mode === m ? "is-active" : ""}`}
              onClick={() => setMode(m)}
              data-testid={`mode-${m}`}
            >
              <span className="mode-card__head">
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                <strong>{t(`mode.${m}.name`)}</strong>
                {v ? <span className="pill">{v.done ? t("ranking.status.done") : t("ranking.status.inProgress")}</span> : null}
              </span>
              <span className="mode-card__text">{t(`mode.${m}.text`)}</span>
              <span className="mode-card__est mono">
                {m === "quick" && !rated ? t("modes.needsRatings") : t("modes.upTo", { n: e.worst, min: minutes(e.worst) })}
              </span>
            </button>
          );
        })}
      </div>

      <div className="card mode-config">
        {mode === "quick" ? (
          rated === 0 ? (
            <div className="stack">
              <div className="notice notice--accent">
                <Info size={16} aria-hidden="true" />
                <span>{t("modes.quick.noRatings")}</span>
              </div>
              <div className="row-wrap">
                <Button variant="primary" icon={FileUp} onClick={() => openDialog("import")}>
                  {t("modes.quick.importRatings")}
                </Button>
                <Button onClick={() => setMode("top10")}>{t("mode.top10.name")}</Button>
                <Button onClick={() => setMode("full")}>{t("mode.full.name")}</Button>
              </div>
            </div>
          ) : (
            <fieldset className="group-picker">
              <legend className="field__label">{t("modes.quick.groups")}</legend>
              <div className="group-picker__list">
                {groups.map((g) => {
                  const checked = quickRatings.includes(g.rating);
                  return (
                    <label key={g.rating} className={`group-option ${checked ? "is-active" : ""}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setQuickRatings((list) => (e.target.checked ? [...list, g.rating] : list.filter((r) => r !== g.rating)))}
                        data-testid={`group-${g.rating}`}
                      />
                      <RatingLabel rating={g.rating} />
                      <span className="muted small">{t("count.movies", { n: g.ids.length })}</span>
                      <span className="muted small mono group-option__cost">≤ {mergeSortMax(g.ids.length)}</span>
                    </label>
                  );
                })}
              </div>
              <p className="muted small">{t("modes.quick.approx")}</p>
            </fieldset>
          )
        ) : null}

        {mode === "top10" ? (
          <fieldset className="group-picker">
            <legend className="field__label">{t("modes.top10.candidates")}</legend>
            <div className="group-picker__list">
              <label className={`group-option ${minRating === null ? "is-active" : ""}`}>
                <input type="radio" name="cand" checked={minRating === null} onChange={() => setMinRating(null)} />
                <span>{t("modes.top10.all")}</span>
                <span className="muted small">{t("count.movies", { n: movies.length })}</span>
              </label>
              {thresholds.map(({ r, n }) => (
                <label key={r} className={`group-option ${minRating === r ? "is-active" : ""}`}>
                  <input type="radio" name="cand" checked={minRating === r} onChange={() => setMinRating(r)} data-testid={`min-${r}`} />
                  <span>
                    {t("modes.top10.ratedFrom")} <RatingLabel rating={r} />
                  </span>
                  <span className="muted small">{t("count.movies", { n })}</span>
                </label>
              ))}
            </div>
            {minRating !== null ? (
              <div className="notice notice--warning">
                <Info size={16} aria-hidden="true" />
                <span>{t("modes.top10.dependsOnSelection", { r: starLabel(minRating) })}</span>
              </div>
            ) : null}
          </fieldset>
        ) : null}

        {mode === "full" ? <p className="muted">{t("modes.full.detail")}</p> : null}

        {canStart ? (
          <p className="mode-config__est" data-testid="mode-estimate">
            {t("modes.estimate", { count: est.count, worst: est.worst, min: est.min, max: est.max, time: minutes((est.min + est.max) / 2) })}
          </p>
        ) : null}
        {est.max < est.worst && canStart ? <p className="muted small">{t("modes.reuse")}</p> : null}

        <div className="row-wrap mode-config__actions">
          {onClose ? <Button onClick={onClose}>{t("common.cancel")}</Button> : null}
          {existing ? (
            <>
              <Button icon={RotateCcw} variant="ghost" onClick={() => setConfirmRestart(true)} disabled={!canStart}>
                {t("ranking.restart")}
              </Button>
              {optionsChanged ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    setActiveMode(mode);
                    setModeOptions(opts);
                    onClose?.();
                  }}
                  data-testid="apply-options"
                >
                  {t("modes.apply")}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={ArrowRight}
                  onClick={() => {
                    setActiveMode(mode);
                    onClose?.();
                  }}
                  data-testid="continue-mode"
                >
                  {existing.done ? t("ranking.viewResults") : t("ranking.continue")}
                </Button>
              )}
            </>
          ) : mode === "quick" && !rated ? null : (
            <Button variant="primary" icon={ListOrdered} onClick={start} disabled={!canStart} data-testid="start-ranking">
              {t("modes.start", { mode: t(`mode.${mode}.name`) })}
            </Button>
          )}
        </div>
      </div>

      {confirmRestart ? (
        <ConfirmDialog
          title={t("ranking.restartTitle")}
          message={t("ranking.restartText", { n: existing.answeredInMode })}
          confirmLabel={t("ranking.restart")}
          onCancel={() => setConfirmRestart(false)}
          onConfirm={() => {
            setConfirmRestart(false);
            start();
          }}
        />
      ) : null}
    </section>
  );
}

// ── Comparing ─────────────────────────────────────────────────────────────

function NewMoviesBanner() {
  const { t, unranked, view, rankNewMovies } = useApp();
  if (!view || unranked.length === 0) return null;
  return (
    <div className="notice notice--accent banner" role="status" data-testid="new-movies-banner">
      <Plus size={16} aria-hidden="true" />
      <span>{t("ranking.newMovies", { n: unranked.length })}</span>
      <Button size="sm" variant="primary" onClick={rankNewMovies}>
        {t("ranking.includeNew")}
      </Button>
    </div>
  );
}

function Choice({ movie, side, onPick, disabled, keyHint }) {
  const { t } = useApp();
  return (
    <button
      type="button"
      className={`choice choice--${side}`}
      onClick={onPick}
      aria-disabled={disabled}
      aria-label={t("ranking.pickLabel", { title: movie.title, year: movie.year ?? "" })}
      data-testid={`choice-${side}`}
    >
      <Poster movie={movie} size="w500" eager />
      <span className="choice__meta">
        <span className="choice__title">{movie.title}</span>
        <span className="choice__year">
          {movie.year ?? "—"}
          {movie.rating ? (
            <>
              {" · "}
              <RatingLabel rating={movie.rating} />
            </>
          ) : null}
        </span>
      </span>
      <kbd className="choice__key" aria-hidden="true">
        {keyHint}
      </kbd>
    </button>
  );
}

function Duel() {
  const { t, view, movieMap, choose, undo, skipPair, tiePair, activeMode } = useApp();
  const [cooldown, setCooldown] = useState(false);
  const last = useRef(0);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const [a, b] = view.pair;
  const left = movieMap.get(a);
  const right = movieMap.get(b);

  const guard = useCallback((fn) => {
    const now = Date.now();
    // Ignore the second half of a double click (it would land on the next pair).
    if (now - last.current < COOLDOWN_MS) return;
    last.current = now;
    fn();
    setCooldown(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCooldown(false), COOLDOWN_MS);
  }, []);
  const pick = useCallback((w, l) => guard(() => choose(w, l)), [guard, choose]);
  const doSkip = useCallback(() => guard(skipPair), [guard, skipPair]);

  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.key === "ArrowLeft" || e.key === "1") {
        e.preventDefault();
        pick(a, b);
      } else if (e.key === "ArrowRight" || e.key === "2") {
        e.preventDefault();
        pick(b, a);
      } else if (k === "s") {
        e.preventDefault();
        doSkip();
      } else if (e.key === "Backspace" || k === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [a, b, pick, undo, doSkip]);

  if (!left || !right) return null;
  const total = view.answeredInMode + view.remainingMax;
  return (
    <section className="duel-wrap" aria-labelledby="duel-q">
      <div className="duel-head">
        <h2 id="duel-q" className="duel-q">
          {t("ranking.question")}
        </h2>
        <div className="duel-progress">
          <ProgressBar value={view.answeredInMode} max={total} label={t("ranking.progress")} />
          <p className="muted small mono" data-testid="progress-text">
            {t("ranking.progressText", { done: view.answeredInMode, min: view.remainingMin, max: view.remainingMax })}
          </p>
        </div>
      </div>
      {view.onlySkipped ? (
        <div className="notice notice--accent banner" role="status" data-testid="only-skipped">
          <Info size={16} aria-hidden="true" />
          <span>{t("ranking.onlySkipped")}</span>
          <Button size="sm" icon={Equal} onClick={() => guard(tiePair)} data-testid="tie">
            {t("ranking.tie")}
          </Button>
        </div>
      ) : null}
      <div className={`duel ${cooldown ? "is-cooling" : ""}`} key={`${a}|${b}`}>
        <Choice movie={left} side="left" keyHint="←" onPick={() => pick(a, b)} disabled={cooldown} />
        <span className="duel__or" aria-hidden="true">
          {t("ranking.or")}
        </span>
        <Choice movie={right} side="right" keyHint="→" onPick={() => pick(b, a)} disabled={cooldown} />
      </div>
      <div className="duel-actions">
        <Button icon={Undo2} onClick={undo} disabled={view.answeredInMode === 0} data-testid="undo">
          {t("ranking.undo")}
        </Button>
        <Button icon={SkipForward} onClick={doSkip} data-testid="skip">
          {t("ranking.skip")}
        </Button>
        <p className="muted small hide-mobile row">
          <Keyboard size={14} aria-hidden="true" /> {t("ranking.keys")}
        </p>
      </div>
      {activeMode === "quick" ? <p className="muted small center">{t("modes.quick.approxShort")}</p> : null}
    </section>
  );
}

function Compare({ onChangeMode }) {
  const { t, view, undo, isAlive, activeMode } = useApp();
  const session = view.session;
  const removed = [...session.order, ...session.inserts].filter((id) => !isAlive(id)).length;

  if (view.done) {
    return (
      <>
        <NewMoviesBanner />
        <section className="card intro-card" data-testid="ranking-done">
          <Trophy size={28} strokeWidth={1.5} className="accent" aria-hidden="true" />
          <h2 className="card__title">{t(`ranking.doneTitle_${activeMode}`)}</h2>
          <p className="muted">{t("ranking.doneText", { n: view.result.length, c: view.answeredInMode })}</p>
          {removed ? <p className="muted small">{t("ranking.removedNote", { n: removed })}</p> : null}
          <div className="row-wrap">
            <Button variant="primary" icon={ArrowRight} onClick={() => navigate("results")}>
              {t("ranking.viewResults")}
            </Button>
            <Button icon={Undo2} onClick={undo} disabled={view.answeredInMode === 0}>
              {t("ranking.undoLast")}
            </Button>
            <Button variant="ghost" onClick={onChangeMode}>
              {t("modes.change")}
            </Button>
          </div>
        </section>
      </>
    );
  }
  return (
    <>
      <NewMoviesBanner />
      {removed ? <p className="muted small">{t("ranking.removedNote", { n: removed })}</p> : null}
      <Duel />
      <div className="duel-footer">
        <Button variant="ghost" onClick={onChangeMode} data-testid="change-mode">
          {t("modes.change")}
        </Button>
      </div>
    </>
  );
}

// ── Results ───────────────────────────────────────────────────────────────

function Row({ m, i }) {
  return (
    <li className="rank-row">
      <span className="rank-row__pos mono">{i + 1}</span>
      <Poster movie={m} size="w92" className="rank-row__poster" />
      <span className="rank-row__title">{m.title}</span>
      <span className="rank-row__year mono">
        {m.rating ? <RatingLabel rating={m.rating} /> : null} {m.year ?? "—"}
      </span>
    </li>
  );
}

function Results() {
  const { t, view, activeMode, movieMap, setManualOrder, notify } = useApp();
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!view.done) {
    return (
      <EmptyState
        icon={Trophy}
        title={t("results.notReadyTitle")}
        text={t("results.inProgress", { n: view.remainingMin })}
        actions={
          <Button variant="primary" icon={ArrowRight} onClick={() => navigate("ranking")}>
            {t("ranking.continue")}
          </Button>
        }
      />
    );
  }

  const ranked = view.result.map((id) => movieMap.get(id)).filter(Boolean);

  if (editing) {
    return (
      <ReorderList
        ids={view.result}
        onCancel={() => setEditing(false)}
        onSave={(ids) => {
          const same = ids.every((id, i) => id === view.algorithmResult[i]);
          setManualOrder(same ? null : ids);
          setEditing(false);
          notify(t("reorder.saved"), "success");
        }}
      />
    );
  }

  const exportCsv = () => downloadText(`filmoteka-${activeMode}-${today()}.csv`, rankingToCSV(ranked));
  const podium = ranked.slice(0, 3);
  const grouped = activeMode === "quick" && !view.hasManual;

  return (
    <>
      <NewMoviesBanner />
      {activeMode === "quick" ? (
        <div className="notice notice--subtle">
          <Info size={16} aria-hidden="true" />
          <span>{t("results.quickNote")}</span>
        </div>
      ) : null}
      {activeMode === "top10" && view.session.minRating !== null ? (
        <div className="notice notice--warning" data-testid="top10-selection-note">
          <Info size={16} aria-hidden="true" />
          <span>{t("modes.top10.dependsOnSelection", { r: starLabel(view.session.minRating) })}</span>
        </div>
      ) : null}
      <div className="results-head">
        <p className="muted">{t(`results.summary_${activeMode}`, { n: ranked.length })}</p>
        <div className="row-wrap">
          <Button icon={ArrowUpDown} onClick={() => setEditing(true)} data-testid="adjust-order">
            {t("reorder.adjust")}
          </Button>
          <Button icon={Download} onClick={exportCsv} data-testid="export-ranking">
            {t("results.export")}
          </Button>
        </div>
      </div>
      {view.hasManual ? (
        <p className="muted small row">
          <Star size={14} aria-hidden="true" /> {t("reorder.hasManual")}{" "}
          <button type="button" className="link-btn" onClick={() => setConfirmReset(true)} data-testid="reset-manual">
            {t("reorder.reset")}
          </button>
        </p>
      ) : null}
      <ol className="podium" aria-label={t("results.top3")}>
        {podium.map((m, i) => (
          <li key={m.id} className={`podium__item podium__item--${i + 1}`}>
            <span className="podium__pos">{i + 1}</span>
            <Poster movie={m} size="w500" />
            <span className="podium__title">{m.title}</span>
            <span className="podium__year mono">{m.year ?? "—"}</span>
          </li>
        ))}
      </ol>

      {grouped ? (
        <QuickGroups groups={view.groups} />
      ) : (
        <>
          {ranked.length > 3 ? (
            <section className="section">
              <h2 className="section__title">{t("results.top10")}</h2>
              <ol className="rank-list">
                {ranked.slice(3, 10).map((m, i) => (
                  <Row key={m.id} m={m} i={i + 3} />
                ))}
              </ol>
            </section>
          ) : null}
          {ranked.length > 10 ? (
            <section className="section">
              <div className="section__head">
                <h2 className="section__title">{t("results.all", { n: ranked.length })}</h2>
                <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                  {showAll ? t("results.hide") : t("results.show", { n: ranked.length - 10 })}
                </Button>
              </div>
              {showAll ? (
                <ol className="rank-list">
                  {ranked.slice(10).map((m, i) => (
                    <Row key={m.id} m={m} i={i + 10} />
                  ))}
                </ol>
              ) : null}
            </section>
          ) : null}
        </>
      )}
      {confirmReset ? (
        <ConfirmDialog
          title={t("reorder.resetTitle")}
          message={t("reorder.resetText")}
          confirmLabel={t("reorder.reset")}
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setManualOrder(null);
            setConfirmReset(false);
          }}
        />
      ) : null}
    </>
  );
}

function QuickGroups({ groups }) {
  const { t, movieMap } = useApp();
  let pos = 0;
  return (
    <div className="quick-groups">
      {groups.map((g) => {
        const start = pos;
        pos += g.ids.length;
        return (
          <section key={g.rating} className="section quick-group">
            <div className="section__head">
              <h2 className="section__title">
                <RatingLabel rating={g.rating} />
              </h2>
              <span className={`pill ${g.ranked ? "" : "pill--muted"}`}>{g.ranked ? t("results.groupRanked") : t("results.groupNotRanked")}</span>
            </div>
            <ol className="rank-list">
              {g.ids.map((id, i) => {
                const m = movieMap.get(id);
                return m ? <Row key={id} m={m} i={start + i} /> : null;
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────

function Tabs({ route }) {
  const { t } = useApp();
  return (
    <div className="tabs" role="tablist" aria-label={t("nav.ranking")}>
      <a href="#/ranking" role="tab" aria-selected={route === "ranking"} className={`tab ${route === "ranking" ? "is-active" : ""}`}>
        {t("ranking.compareTab")}
      </a>
      <a href="#/ranking/results" role="tab" aria-selected={route === "results"} className={`tab ${route === "results" ? "is-active" : ""}`}>
        {t("ranking.resultsTab")}
      </a>
    </div>
  );
}

function ModeSwitcher({ onNew }) {
  const { t, views, activeMode, setActiveMode } = useApp();
  const existing = MODES.filter((m) => views[m]);
  if (!existing.length) return null;
  return (
    <div className="mode-switch" role="group" aria-label={t("modes.switch")}>
      {existing.map((m) => {
        const v = views[m];
        const Icon = MODE_ICON[m];
        const pct = v.done ? 100 : Math.round((v.answeredInMode / Math.max(1, v.answeredInMode + v.remainingMax)) * 100);
        return (
          <button
            key={m}
            type="button"
            className={`mode-chip ${activeMode === m ? "is-active" : ""}`}
            aria-pressed={activeMode === m}
            onClick={() => setActiveMode(m)}
            data-testid={`switch-${m}`}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{t(`mode.${m}.name`)}</span>
            <span className="mono small muted">{v.done ? "✓" : `${pct}%`}</span>
          </button>
        );
      })}
      <Button size="sm" variant="ghost" icon={Plus} onClick={onNew} data-testid="new-ranking">
        {t("modes.otherMode")}
      </Button>
    </div>
  );
}

export default function Ranking({ route }) {
  const { t, view, activeMode, rankingStatus, movies } = useApp();
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [activeMode]);

  const subtitle = view ? `${t(`mode.${activeMode}.name`)} · ${t(`ranking.status.${rankingStatus}`)}` : t("ranking.status.none");

  if (movies.length < 2 && !view) {
    return (
      <div className="page">
        <PageHeader title={t("nav.ranking")} subtitle={subtitle} />
        <EmptyState icon={ListOrdered} title={t("ranking.needTwoTitle")} text={t("ranking.needTwo")} />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title={t("nav.ranking")} subtitle={subtitle} />
      <ModeSwitcher onNew={() => setPicking(true)} />
      {!view || picking ? (
        <ModePicker onClose={view ? () => setPicking(false) : null} />
      ) : (
        <>
          <Tabs route={route} />
          {route === "results" ? <Results /> : <Compare onChangeMode={() => setPicking(true)} />}
        </>
      )}
    </div>
  );
}
