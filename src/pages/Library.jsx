import { useMemo, useState } from "react";
import { Plus, FileUp, Search, LayoutGrid, List, Film, Pencil, Trash2, ImageDown } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { PageHeader, Button, EmptyState, Segmented, IconButton, ConfirmDialog } from "../components/ui.jsx";
import { MovieTile } from "../components/MovieTile.jsx";
import { Poster } from "../components/Poster.jsx";
import { normalizeTitle, duplicateIds, starLabel } from "../lib/movies.js";
import { decadeOf } from "../lib/stats.js";
import { formatDate } from "../i18n/index.js";

const collator = (lang) => new Intl.Collator(lang, { sensitivity: "base", numeric: true });

export default function Library() {
  const { t, settings, setSetting, movies, positions, rankingStatus, view: rankView, openDialog, deleteMovie, notify, genreName, tmdb } = useApp();
  const [query, setQuery] = useState("");
  const [decade, setDecade] = useState("all");
  const [genre, setGenre] = useState("all");
  const [status, setStatus] = useState("all");
  const [ratingFilter, setRatingFilter] = useState("all");
  const [toDelete, setToDelete] = useState(null);

  const sort = settings.librarySort;
  const view = settings.libraryView;
  const dupIds = useMemo(() => duplicateIds(movies), [movies]);

  const decades = useMemo(() => [...new Set(movies.map((m) => decadeOf(m.year)).filter((d) => d !== null))].sort((a, b) => b - a), [movies]);
  const genres = useMemo(() => {
    const ids = new Set();
    movies.forEach((m) => m.genreIds?.forEach((g) => ids.add(g)));
    return [...ids].filter((id) => genreName(id)).sort((a, b) => genreName(a).localeCompare(genreName(b)));
  }, [movies, genreName]);

  const filtered = useMemo(() => {
    const q = normalizeTitle(query);
    const col = collator(settings.lang);
    let list = movies.filter((m) => {
      if (q && !normalizeTitle(m.title).includes(q) && !String(m.year ?? "").includes(q)) return false;
      if (decade !== "all" && String(decadeOf(m.year)) !== decade) return false;
      if (genre !== "all" && !m.genreIds?.includes(Number(genre))) return false;
      if (status === "ranked" && !positions.has(m.id)) return false;
      if (status === "unranked" && positions.has(m.id)) return false;
      if (status === "duplicates" && !dupIds.has(m.id)) return false;
      if (status === "noPoster" && (m.posterPath || m.posterUrl || m.hasUpload)) return false;
      if (status === "review" && m.matchStatus !== "unsure") return false;
      if (ratingFilter === "rated" && !m.rating) return false;
      if (ratingFilter === "unrated" && m.rating) return false;
      if (ratingFilter.startsWith("min-") && !(m.rating >= Number(ratingFilter.slice(4)))) return false;
      return true;
    });
    const byTitle = (a, b) => col.compare(a.title, b.title);
    const cmp = {
      "added-desc": (a, b) => (b.addedAt > a.addedAt ? 1 : b.addedAt < a.addedAt ? -1 : 0),
      "added-asc": (a, b) => (a.addedAt > b.addedAt ? 1 : a.addedAt < b.addedAt ? -1 : 0),
      "title-asc": byTitle,
      "title-desc": (a, b) => -byTitle(a, b),
      "year-desc": (a, b) => (b.year ?? -1) - (a.year ?? -1) || byTitle(a, b),
      "year-asc": (a, b) => (a.year ?? 99999) - (b.year ?? 99999) || byTitle(a, b),
      rank: (a, b) => (positions.get(a.id) ?? 1e9) - (positions.get(b.id) ?? 1e9) || byTitle(a, b),
      "rating-desc": (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || byTitle(a, b),
      "rating-asc": (a, b) => (a.rating ?? 99) - (b.rating ?? 99) || byTitle(a, b),
    }[sort] || byTitle;
    return [...list].sort(cmp);
  }, [movies, query, decade, genre, status, ratingFilter, sort, positions, dupIds, settings.lang]);

  if (movies.length === 0) {
    return (
      <div className="page">
        <PageHeader title={t("nav.library")} />
        <EmptyState
          icon={Film}
          title={t("library.emptyTitle")}
          text={t("library.emptyText")}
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

  const filtersActive = query || decade !== "all" || genre !== "all" || status !== "all" || ratingFilter !== "all";
  const reviewCount = movies.filter((m) => m.matchStatus === "unsure").length;
  const hasRatings = movies.some((m) => m.rating);

  return (
    <div className="page">
      <PageHeader
        title={t("nav.library")}
        subtitle={t("count.movies", { n: movies.length })}
        actions={
          <>
            {tmdb ? (
              <Button icon={ImageDown} onClick={() => openDialog("find-posters")}>
                {t("posters.find")}
              </Button>
            ) : null}
            <Button variant="primary" icon={Plus} onClick={() => openDialog("movie")} className="hide-mobile">
              {t("action.addMovie")}
            </Button>
          </>
        }
      />

      {rankingStatus === "inProgress" ? <p className="muted small library-note">{t("library.rankingInProgress")}</p> : null}

      <div className="toolbar" role="search">
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input type="search" className="input" placeholder={t("library.search")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("library.search")} />
        </label>
        <select className="select" value={sort} onChange={(e) => setSetting("librarySort", e.target.value)} aria-label={t("library.sort")}>
          <option value="added-desc">{t("sort.addedDesc")}</option>
          <option value="added-asc">{t("sort.addedAsc")}</option>
          <option value="title-asc">{t("sort.titleAsc")}</option>
          <option value="title-desc">{t("sort.titleDesc")}</option>
          <option value="year-desc">{t("sort.yearDesc")}</option>
          <option value="year-asc">{t("sort.yearAsc")}</option>
          <option value="rating-desc">{t("sort.ratingDesc")}</option>
          <option value="rating-asc">{t("sort.ratingAsc")}</option>
          <option value="rank" disabled={positions.size === 0}>
            {t("sort.rank")}
          </option>
        </select>
        <select className="select" value={decade} onChange={(e) => setDecade(e.target.value)} aria-label={t("library.decade")}>
          <option value="all">{t("library.allDecades")}</option>
          {decades.map((d) => (
            <option key={d} value={String(d)}>
              {t("stats.decade", { d })}
            </option>
          ))}
        </select>
        {genres.length ? (
          <select className="select" value={genre} onChange={(e) => setGenre(e.target.value)} aria-label={t("library.genre")}>
            <option value="all">{t("library.allGenres")}</option>
            {genres.map((g) => (
              <option key={g} value={String(g)}>
                {genreName(g)}
              </option>
            ))}
          </select>
        ) : null}
        <select className="select" value={ratingFilter} onChange={(e) => setRatingFilter(e.target.value)} aria-label={t("library.rating")} data-testid="rating-filter">
          <option value="all">{t("library.anyRating")}</option>
          {hasRatings ? (
            <>
              <option value="rated">{t("library.rated")}</option>
              <option value="unrated">{t("library.unrated")}</option>
              {[4.5, 4, 3.5, 3, 2].map((r) => (
                <option key={r} value={`min-${r}`}>
                  {t("library.minRating", { stars: starLabel(r) })}
                </option>
              ))}
            </>
          ) : (
            <option value="unrated">{t("library.unrated")}</option>
          )}
        </select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("library.status")} data-testid="status-filter">
          <option value="all">{t("library.allMovies")}</option>
          <option value="ranked" disabled={positions.size === 0}>
            {t("library.ranked")}
          </option>
          <option value="unranked" disabled={positions.size === 0}>
            {t("library.unranked")}
          </option>
          <option value="duplicates">{t("library.duplicates", { n: dupIds.size })}</option>
          <option value="noPoster">{t("library.noPoster")}</option>
          {reviewCount ? <option value="review">{t("library.review", { n: reviewCount })}</option> : null}
        </select>
        <Segmented
          label={t("library.view")}
          value={view}
          onChange={(v) => setSetting("libraryView", v)}
          options={[
            { value: "grid", label: t("library.grid"), icon: LayoutGrid },
            { value: "list", label: t("library.list"), icon: List },
          ]}
        />
      </div>

      <p className="result-count muted small" aria-live="polite">
        {filtersActive ? t("library.showing", { shown: filtered.length, total: movies.length }) : null}
      </p>

      {filtered.length === 0 ? (
        <EmptyState icon={Search} title={t("library.noMatches")} text={t("library.noMatchesText")} />
      ) : view === "grid" ? (
        <div className="grid" data-testid="library-grid">
          {filtered.map((m) => (
            <MovieTile key={m.id} movie={m} position={positions.get(m.id)} badge={dupIds.has(m.id) ? t("library.dupBadge") : null} />
          ))}
        </div>
      ) : (
        <table className="table" data-testid="library-list">
          <thead>
            <tr>
              <th scope="col" className="table__poster">
                <span className="sr-only">{t("library.poster")}</span>
              </th>
              <th scope="col">{t("movie.title")}</th>
              <th scope="col" className="num">{t("movie.year")}</th>
              <th scope="col">{t("movie.rating")}</th>
              <th scope="col" className="num hide-mobile">{t("library.rank")}</th>
              <th scope="col" className="hide-mobile">{t("library.added")}</th>
              <th scope="col">
                <span className="sr-only">{t("library.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.id}>
                <td className="table__poster">
                  <Poster movie={m} size="w92" />
                </td>
                <td>
                  <span className="table__title">{m.title}</span>
                  {dupIds.has(m.id) ? <span className="pill">{t("library.dupBadge")}</span> : null}
                </td>
                <td className="num mono">{m.year ?? "—"}</td>
                <td>{m.rating ? <span className="stars" aria-label={t("rating.aria", { n: m.rating })}>{starLabel(m.rating)}</span> : <span className="muted">—</span>}</td>
                <td className="num mono hide-mobile">{positions.get(m.id) ?? "—"}</td>
                <td className="muted hide-mobile">{formatDate(m.addedAt, settings.lang)}</td>
                <td className="table__actions">
                  <IconButton icon={Pencil} label={t("action.editNamed", { title: m.title })} onClick={() => openDialog("movie", { movieId: m.id })} />
                  <IconButton icon={Trash2} label={t("action.deleteNamed", { title: m.title })} onClick={() => setToDelete(m)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {toDelete ? (
        <ConfirmDialog
          title={t("movie.deleteTitle", { title: toDelete.title })}
          message={rankView?.memberIds.has(toDelete.id) ? t("movie.deleteRankedWarning") : t("movie.deleteWarning")}
          confirmLabel={t("action.delete")}
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            deleteMovie(toDelete.id);
            notify(t("movie.deleted", { title: toDelete.title }), "success");
            setToDelete(null);
          }}
        />
      ) : null}
    </div>
  );
}
