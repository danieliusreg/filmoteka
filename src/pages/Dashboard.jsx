import { useState } from "react";
import { Plus, FileUp, ListOrdered, ArrowRight, Film } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, Button, EmptyState, ProgressBar } from "../components/ui.jsx";
import { MovieTile } from "../components/MovieTile.jsx";
import { parseYear, findDuplicate } from "../lib/movies.js";
import { navigate } from "../components/routing.js";

function QuickAdd() {
  const { t, addMovie, movies, notify } = useApp();
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const submit = (e) => {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    const y = parseYear(year);
    if (year && !y) return notify(t("movie.yearInvalidShort"), "error");
    const dup = findDuplicate({ title: clean, year: y }, movies);
    if (dup) return notify(t("quickAdd.duplicate", { title: dup.title }), "error");
    addMovie({ title: clean, year: y });
    notify(t("movie.added", { title: clean }), "success");
    setTitle("");
    setYear("");
  };
  return (
    <form className="quick-add card" onSubmit={submit} aria-label={t("quickAdd.label")}>
      <h2 className="card__title">{t("quickAdd.title")}</h2>
      <div className="quick-add__row">
        <input className="input" placeholder={t("movie.title")} value={title} onChange={(e) => setTitle(e.target.value)} aria-label={t("movie.title")} maxLength={300} />
        <input
          className="input quick-add__year"
          placeholder={t("movie.year")}
          value={year}
          onChange={(e) => setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
          inputMode="numeric"
          aria-label={t("movie.year")}
        />
        <Button variant="primary" icon={Plus} type="submit" disabled={!title.trim()}>
          {t("action.add")}
        </Button>
      </div>
    </form>
  );
}

function RankingCard() {
  const { t, rankingStatus, rank, movies, unranked, startRanking, rankNewMovies } = useApp();
  let body;
  if (movies.length < 2) {
    body = <p className="muted">{t("ranking.needTwo")}</p>;
  } else if (rankingStatus === "none") {
    body = (
      <>
        <p className="muted">{t("dashboard.rankIntro", { n: movies.length })}</p>
        <Button
          variant="primary"
          icon={ListOrdered}
          onClick={() => {
            startRanking();
            navigate("ranking");
          }}
        >
          {t("ranking.start")}
        </Button>
      </>
    );
  } else if (rankingStatus === "inProgress") {
    const total = rank.answered + rank.remainingMax;
    body = (
      <>
        <p className="muted">{t("ranking.progressText", { done: rank.answered, min: rank.remainingMin, max: rank.remainingMax })}</p>
        <ProgressBar value={rank.answered} max={total} label={t("ranking.progress")} />
        <Button variant="primary" icon={ArrowRight} onClick={() => navigate("ranking")}>
          {t("ranking.continue")}
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <p className="muted">{t("dashboard.rankDone", { n: rank.result.length })}</p>
        <div className="row-wrap">
          <Button icon={ArrowRight} onClick={() => navigate("results")}>
            {t("ranking.viewResults")}
          </Button>
          {unranked.length ? (
            <Button
              variant="primary"
              onClick={() => {
                rankNewMovies();
                navigate("ranking");
              }}
            >
              {t("ranking.rankNew", { n: unranked.length })}
            </Button>
          ) : null}
        </div>
      </>
    );
  }
  return (
    <section className="card ranking-card">
      <h2 className="card__title">{t("nav.ranking")}</h2>
      {body}
    </section>
  );
}

export default function Dashboard() {
  const { t, movies, rank, rankingStatus, movieMap, openDialog } = useApp();

  if (movies.length === 0) {
    return (
      <div className="page">
        <PageHeader title={t("dashboard.title")} />
        <EmptyState
          icon={Film}
          title={t("dashboard.emptyTitle")}
          text={t("dashboard.emptyText")}
          actions={
            <>
              <Button variant="primary" icon={Plus} onClick={() => openDialog("movie")}>
                {t("action.addMovie")}
              </Button>
              <Button icon={FileUp} onClick={() => openDialog("import")}>
                {t("action.importCsv")}
              </Button>
            </>
          }
        />
      </div>
    );
  }

  const rankedCount = rankingStatus === "done" ? rank.result.length : 0;
  const progressPct =
    rankingStatus === "none"
      ? 0
      : rankingStatus === "done"
        ? Math.round((rank.result.length / movies.length) * 100)
        : Math.round((rank.answered / Math.max(1, rank.answered + rank.remainingMax)) * 100);
  const top = rankingStatus === "done" ? rank.result.slice(0, 5).map((id) => movieMap.get(id)) : [];
  const recent = [...movies].sort((a, b) => (b.addedAt > a.addedAt ? 1 : b.addedAt < a.addedAt ? -1 : 0)).slice(0, 8);

  return (
    <div className="page">
      <PageHeader title={t("dashboard.title")} subtitle={t("dashboard.subtitle")} />

      <section className="stats-row" aria-label={t("dashboard.overview")}>
        <div className="stat">
          <span className="stat__label">{t("stats.movies")}</span>
          <span className="stat__value" data-testid="stat-total">{movies.length}</span>
        </div>
        <div className="stat">
          <span className="stat__label">{t("stats.ranked")}</span>
          <span className="stat__value" data-testid="stat-ranked">{rankedCount}</span>
        </div>
        <div className="stat">
          <span className="stat__label">{t("stats.progress")}</span>
          <span className="stat__value">
            {progressPct}
            <small>%</small>
          </span>
          <span className="stat__hint">{t(`ranking.status.${rankingStatus}`)}</span>
        </div>
      </section>

      <div className="dashboard-grid">
        <RankingCard />
        <QuickAdd />
      </div>

      {top.length ? (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">{t("dashboard.top5")}</h2>
            <a href="#/ranking/results" className="link">
              {t("ranking.viewResults")}
            </a>
          </div>
          <div className="shelf">
            {top.map((m, i) => (
              <MovieTile key={m.id} movie={m} position={i + 1} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="section__head">
          <h2 className="section__title">{t("dashboard.recent")}</h2>
          <a href="#/library" className="link">
            {t("dashboard.openLibrary")}
          </a>
        </div>
        <div className="shelf">
          {recent.map((m) => (
            <MovieTile key={m.id} movie={m} />
          ))}
        </div>
      </section>
    </div>
  );
}
