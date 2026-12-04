import { useCallback, useEffect, useRef, useState } from "react";
import { ListOrdered, Undo2, RotateCcw, Download, ArrowRight, Keyboard, Trophy, Plus } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, Button, EmptyState, ProgressBar, ConfirmDialog, downloadText, today } from "../components/ui.jsx";
import { Poster } from "../components/Poster.jsx";
import { estimateTotal } from "../lib/ranking/engine.js";
import { rankingToCSV } from "../lib/csv/letterboxd.js";
import { navigate } from "../components/routing.js";

const COOLDOWN_MS = 320;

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

function NewMoviesBanner() {
  const { t, unranked, rankingStatus, rankNewMovies } = useApp();
  if (rankingStatus === "none" || unranked.length === 0) return null;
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
        <span className="choice__year">{movie.year ?? "—"}</span>
      </span>
      <kbd className="choice__key" aria-hidden="true">
        {keyHint}
      </kbd>
    </button>
  );
}

function Duel() {
  const { t, rank, movieMap, choose, undo } = useApp();
  const [cooldown, setCooldown] = useState(false);
  const last = useRef(0);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const [a, b] = rank.pair;
  const left = movieMap.get(a);
  const right = movieMap.get(b);

  const pick = useCallback(
    (winner, loser) => {
      const now = Date.now();
      // Ignore the second half of a double click (it would land on the next pair).
      if (now - last.current < COOLDOWN_MS) return;
      last.current = now;
      choose(winner, loser);
      setCooldown(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCooldown(false), COOLDOWN_MS);
    },
    [choose],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" || e.key === "1") {
        e.preventDefault();
        pick(a, b);
      } else if (e.key === "ArrowRight" || e.key === "2") {
        e.preventDefault();
        pick(b, a);
      } else if (e.key === "Backspace" || e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [a, b, pick, undo]);

  if (!left || !right) return null; // cannot happen: the engine only returns existing movies
  const total = rank.answered + rank.remainingMax;
  return (
    <section className="duel-wrap" aria-labelledby="duel-q">
      <div className="duel-head">
        <h2 id="duel-q" className="duel-q">
          {t("ranking.question")}
        </h2>
        <div className="duel-progress">
          <ProgressBar value={rank.answered} max={total} label={t("ranking.progress")} />
          <p className="muted small mono" data-testid="progress-text">
            {t("ranking.progressText", { done: rank.answered, min: rank.remainingMin, max: rank.remainingMax })}
          </p>
        </div>
      </div>
      <div className={`duel ${cooldown ? "is-cooling" : ""}`} key={`${a}|${b}`}>
        <Choice movie={left} side="left" keyHint="←" onPick={() => pick(a, b)} disabled={cooldown} />
        <span className="duel__or" aria-hidden="true">
          {t("ranking.or")}
        </span>
        <Choice movie={right} side="right" keyHint="→" onPick={() => pick(b, a)} disabled={cooldown} />
      </div>
      <div className="duel-actions">
        <Button icon={Undo2} onClick={undo} disabled={rank.answered === 0} data-testid="undo">
          {t("ranking.undo")}
        </Button>
        <p className="muted small hide-mobile row">
          <Keyboard size={14} aria-hidden="true" /> {t("ranking.keys")}
        </p>
      </div>
    </section>
  );
}

function Compare() {
  const { t, movies, rankingStatus, rank, startRanking, undo, ranking, isAlive } = useApp();
  const [confirmRestart, setConfirmRestart] = useState(false);

  if (movies.length < 2 && rankingStatus === "none") {
    return <EmptyState icon={ListOrdered} title={t("ranking.needTwoTitle")} text={t("ranking.needTwo")} />;
  }

  const restart = (
    <>
      <Button variant="ghost" icon={RotateCcw} onClick={() => setConfirmRestart(true)}>
        {t("ranking.restart")}
      </Button>
      {confirmRestart ? (
        <ConfirmDialog
          title={t("ranking.restartTitle")}
          message={t("ranking.restartText", { n: rank.answered })}
          confirmLabel={t("ranking.restart")}
          onCancel={() => setConfirmRestart(false)}
          onConfirm={() => {
            startRanking();
            setConfirmRestart(false);
          }}
        />
      ) : null}
    </>
  );

  if (rankingStatus === "none") {
    const est = estimateTotal(movies.length);
    return (
      <section className="card intro-card">
        <h2 className="card__title">{t("ranking.introTitle")}</h2>
        <p>{t("ranking.introText")}</p>
        <p className="muted">{t("ranking.estimate", { n: movies.length, min: est.min, max: est.max })}</p>
        <ul className="muted small intro-list">
          <li>{t("ranking.introSave")}</li>
          <li>{t("ranking.introUndo")}</li>
          <li>{t("ranking.introChanges")}</li>
        </ul>
        <Button variant="primary" icon={ListOrdered} onClick={startRanking} data-testid="start-ranking">
          {t("ranking.start")}
        </Button>
      </section>
    );
  }

  const removed = ranking ? [...ranking.order, ...ranking.inserts].filter((id) => !isAlive(id)).length : 0;

  if (rankingStatus === "done") {
    return (
      <>
        <NewMoviesBanner />
        <section className="card intro-card" data-testid="ranking-done">
          <Trophy size={28} strokeWidth={1.5} className="accent" aria-hidden="true" />
          <h2 className="card__title">{t("ranking.doneTitle")}</h2>
          <p className="muted">{t("ranking.doneText", { n: rank.result.length, c: rank.answered })}</p>
          {removed ? <p className="muted small">{t("ranking.removedNote", { n: removed })}</p> : null}
          <div className="row-wrap">
            <Button variant="primary" icon={ArrowRight} onClick={() => navigate("results")}>
              {t("ranking.viewResults")}
            </Button>
            <Button icon={Undo2} onClick={undo} disabled={rank.answered === 0}>
              {t("ranking.undoLast")}
            </Button>
            {restart}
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
      <div className="duel-footer">{restart}</div>
    </>
  );
}

function Row({ m, i }) {
  return (
    <li className="rank-row">
      <span className="rank-row__pos mono">{i + 1}</span>
      <Poster movie={m} size="w92" className="rank-row__poster" />
      <span className="rank-row__title">{m.title}</span>
      <span className="rank-row__year mono">{m.year ?? "—"}</span>
    </li>
  );
}

function Results() {
  const { t, rank, rankingStatus, movieMap } = useApp();
  const [showAll, setShowAll] = useState(false);

  if (rankingStatus !== "done") {
    return (
      <EmptyState
        icon={Trophy}
        title={t("results.notReadyTitle")}
        text={rankingStatus === "none" ? t("results.notStarted") : t("results.inProgress", { n: rank.remainingMin })}
        actions={
          <Button variant="primary" icon={ArrowRight} onClick={() => navigate("ranking")}>
            {rankingStatus === "none" ? t("ranking.start") : t("ranking.continue")}
          </Button>
        }
      />
    );
  }

  const ranked = rank.result.map((id) => movieMap.get(id));
  const podium = ranked.slice(0, 3);
  const top10 = ranked.slice(3, 10);
  const rest = ranked.slice(10);
  const exportCsv = () => downloadText(`filmoteka-ranking-${today()}.csv`, rankingToCSV(ranked));
  return (
    <>
      <NewMoviesBanner />
      <div className="results-head">
        <p className="muted">{t("results.summary", { n: ranked.length })}</p>
        <Button icon={Download} onClick={exportCsv} data-testid="export-ranking">
          {t("results.export")}
        </Button>
      </div>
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
      {top10.length ? (
        <section className="section">
          <h2 className="section__title">{t("results.top10")}</h2>
          <ol className="rank-list" start={4}>
            {top10.map((m, i) => (
              <Row key={m.id} m={m} i={i + 3} />
            ))}
          </ol>
        </section>
      ) : null}
      {rest.length ? (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">{t("results.all", { n: ranked.length })}</h2>
            <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {showAll ? t("results.hide") : t("results.show", { n: rest.length })}
            </Button>
          </div>
          {showAll ? (
            <ol className="rank-list" start={11}>
              {rest.map((m, i) => (
                <Row key={m.id} m={m} i={i + 10} />
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

export default function Ranking({ route }) {
  const { t, rankingStatus } = useApp();
  return (
    <div className="page">
      <PageHeader title={t("nav.ranking")} subtitle={t(`ranking.status.${rankingStatus}`)} />
      <Tabs route={route} />
      {route === "results" ? <Results /> : <Compare />}
    </div>
  );
}
