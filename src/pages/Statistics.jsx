import { useMemo } from "react";
import { ChartColumn } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, EmptyState } from "../components/ui.jsx";
import { Poster } from "../components/Poster.jsx";
import { collectionStats } from "../lib/stats.js";

/** Horizontal bar list: label · bar · value. Plain HTML, readable by screen readers. */
function Bars({ rows, label }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="bars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="bars__row">
          <span className="bars__label">{r.label}</span>
          <span className="bars__track" aria-hidden="true">
            <span className="bars__fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="bars__value mono">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Statistics() {
  const { t, movies, rank, rankingStatus, movieMap, genreName, tmdb } = useApp();
  const s = useMemo(() => collectionStats(movies, { result: rankingStatus === "done" ? rank.result : null }), [movies, rank, rankingStatus]);

  if (movies.length === 0) {
    return (
      <div className="page">
        <PageHeader title={t("nav.stats")} />
        <EmptyState icon={ChartColumn} title={t("stats.emptyTitle")} text={t("stats.emptyText")} />
      </div>
    );
  }

  const genreRows = s.genres
    .filter((g) => genreName(g.id))
    .slice(0, 10)
    .map((g) => ({ key: g.id, label: genreName(g.id), value: g.count }));
  const top10 = rankingStatus === "done" ? rank.result.slice(0, 10).map((id) => movieMap.get(id)) : [];

  return (
    <div className="page">
      <PageHeader title={t("nav.stats")} subtitle={t("stats.subtitle")} />
      <section className="stats-row">
        <div className="stat">
          <span className="stat__label">{t("stats.movies")}</span>
          <span className="stat__value">{s.total}</span>
        </div>
        <div className="stat">
          <span className="stat__label">{t("stats.ranked")}</span>
          <span className="stat__value">{s.ranked}</span>
        </div>
        <div className="stat">
          <span className="stat__label">{t("stats.span")}</span>
          <span className="stat__value stat__value--sm">{s.oldest ? `${s.oldest}–${s.newest}` : "—"}</span>
        </div>
        <div className="stat">
          <span className="stat__label">{t("stats.decadesCount")}</span>
          <span className="stat__value">{s.decades.length}</span>
        </div>
      </section>

      <div className="stats-grid">
        <section className="card">
          <h2 className="card__title">{t("stats.byDecade")}</h2>
          {s.decades.length ? (
            <Bars label={t("stats.byDecade")} rows={s.decades.map((d) => ({ key: d.decade, label: t("stats.decade", { d: d.decade }), value: d.count }))} />
          ) : (
            <p className="muted">{t("stats.noYears")}</p>
          )}
          {s.withoutYear ? <p className="muted small">{t("stats.withoutYear", { n: s.withoutYear })}</p> : null}
        </section>

        <section className="card">
          <h2 className="card__title">{t("stats.genres")}</h2>
          {genreRows.length ? (
            <>
              <Bars label={t("stats.genres")} rows={genreRows} />
              <p className="muted small">{t("stats.genreCoverage", { n: s.withGenres, total: s.total })}</p>
            </>
          ) : (
            <p className="muted">{tmdb ? t("stats.noGenresKey") : t("stats.noGenres")}</p>
          )}
        </section>

        <section className="card stats-grid__wide">
          <h2 className="card__title">{t("stats.top10")}</h2>
          {top10.length ? (
            <ol className="rank-list rank-list--compact">
              {top10.map((m, i) => (
                <li key={m.id} className="rank-row">
                  <span className="rank-row__pos mono">{i + 1}</span>
                  <Poster movie={m} size="w92" className="rank-row__poster" />
                  <span className="rank-row__title">{m.title}</span>
                  <span className="rank-row__year mono">{m.year ?? "—"}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">{t("stats.noRanking")}</p>
          )}
        </section>
      </div>
    </div>
  );
}
