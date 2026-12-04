import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Search, Trash2, Link2, LoaderCircle, TriangleAlert, ImageOff } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { Dialog, Button, ConfirmDialog, Segmented } from "../components/ui.jsx";
import { Poster } from "../components/Poster.jsx";
import { parseYear, findDuplicate, isHttpUrl, MIN_YEAR, maxYear, starLabel } from "../lib/movies.js";
import { resizeImage } from "../lib/storage/posters.js";
import { posterUrl } from "../lib/api/tmdb.js";

export function MovieDialog({ movieId }) {
  const { t, movies, movieMap, addMovie, updateMovie, deleteMovie, closeDialog, notify, tmdb, tmdbLang, saveUpload, removeUpload, uploads, view } = useApp();
  const existing = movieId ? movieMap.get(movieId) : null;

  const [title, setTitle] = useState(existing?.title ?? "");
  const [year, setYear] = useState(existing?.year ? String(existing.year) : "");
  const [posterUrlInput, setPosterUrlInput] = useState(existing?.posterUrl ?? "");
  const [posterPath, setPosterPath] = useState(existing?.posterPath ?? null);
  const [tmdbId, setTmdbId] = useState(existing?.tmdbId ?? null);
  const [genreIds, setGenreIds] = useState(existing?.genreIds ?? []);
  const [tmdbType, setTmdbType] = useState(existing?.tmdbType ?? null);
  const [posterSource, setPosterSource] = useState(existing?.posterSource ?? null);
  const [matchStatus, setMatchStatus] = useState(existing?.matchStatus ?? null);
  const [rating, setRating] = useState(existing?.rating ? String(existing.rating) : "");
  const [query, setQuery] = useState(existing?.title ?? "");
  const [searchType, setSearchType] = useState("all");
  const [upload, setUpload] = useState(null); // { blob, url } new upload
  const [dropUpload, setDropUpload] = useState(false);
  const [showUrl, setShowUrl] = useState(Boolean(existing?.posterUrl));
  const [errors, setErrors] = useState({});
  const [dupConfirmed, setDupConfirmed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [search, setSearch] = useState({ state: "idle", results: [], error: null });
  const fileRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => () => upload && URL.revokeObjectURL(upload.url), [upload]);

  const parsedYear = parseYear(year);
  const duplicate = useMemo(
    () => (title.trim() ? findDuplicate({ title, year: parsedYear }, movies, movieId) : null),
    [title, parsedYear, movies, movieId],
  );

  const previewMovie = {
    id: movieId || "__new__",
    title: title || t("movie.untitled"),
    year: parsedYear,
    posterUrl: isHttpUrl(posterUrlInput) ? posterUrlInput : null,
    posterPath,
  };
  const hasExistingUpload = Boolean(existing && uploads[existing.id]) && !dropUpload;
  const hasAnyPoster = Boolean(upload || hasExistingUpload || previewMovie.posterUrl || posterPath);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) return notify(t("movie.imageTooLarge"), "error");
    try {
      const blob = await resizeImage(file);
      setUpload({ blob, url: URL.createObjectURL(blob) });
      setDropUpload(false);
    } catch {
      notify(t("movie.notImage"), "error");
    }
  };

  const removePoster = () => {
    setUpload(null);
    setDropUpload(true);
    setPosterUrlInput("");
    setPosterPath(null);
    setPosterSource(null);
  };

  const runSearch = async (e) => {
    e?.preventDefault?.();
    const q = (query || title).trim();
    if (!q) {
      setErrors({ title: t("movie.titleRequired") });
      return;
    }
    setSearch({ state: "loading", results: [], error: null });
    try {
      let results = await tmdb.search(q, { year: parsedYear || undefined, type: searchType, language: tmdbLang });
      // Nothing for that year? Show all years so the user can still pick.
      if (results.length === 0 && parsedYear) results = await tmdb.search(q, { type: searchType, language: tmdbLang });
      setSearch({ state: "done", results: results.slice(0, 12), error: null });
    } catch (e) {
      setSearch({ state: "error", results: [], error: t(`tmdb.error.${e.code || "server"}`) });
    }
  };

  const pickResult = (r) => {
    setPosterPath(r.posterPath);
    setTmdbId(r.tmdbId);
    setTmdbType(r.type);
    setGenreIds(r.genreIds);
    setPosterSource("manual"); // chosen by the user: automatic lookups will not replace it
    setMatchStatus(null);
    if (!parsedYear && r.year) setYear(String(r.year));
    setSearch({ state: "idle", results: [], error: null });
  };

  const save = async () => {
    const errs = {};
    if (!title.trim()) errs.title = t("movie.titleRequired");
    if (year.trim() && !parsedYear) errs.year = t("movie.yearInvalid", { min: MIN_YEAR, max: maxYear() });
    if (posterUrlInput.trim() && !isHttpUrl(posterUrlInput.trim())) errs.posterUrl = t("movie.urlInvalid");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (duplicate && !dupConfirmed) {
      setDupConfirmed(true); // show warning; second click saves
      return;
    }
    const newRating = rating ? Number(rating) : null;
    const data = {
      title: title.trim(),
      year: parsedYear,
      posterUrl: posterUrlInput.trim() || null,
      posterPath,
      tmdbId: posterPath || tmdbId ? tmdbId : null,
      tmdbType,
      genreIds,
      posterSource: posterUrlInput.trim() ? "manual" : posterSource,
      matchStatus,
      rating: newRating,
      ratingSource: newRating === null ? null : newRating === existing?.rating ? existing.ratingSource : "manual",
    };
    try {
      if (existing) {
        if (upload) await saveUpload(existing.id, upload.blob);
        else if (dropUpload && uploads[existing.id]) await removeUpload(existing.id);
        updateMovie(existing.id, { ...data, hasUpload: upload ? true : dropUpload ? false : existing.hasUpload });
        notify(t("movie.saved"), "success");
      } else {
        const m = addMovie(data);
        if (upload && m) {
          await saveUpload(m.id, upload.blob);
          updateMovie(m.id, { hasUpload: true });
        }
        notify(t("movie.added", { title: data.title }), "success");
      }
      closeDialog();
    } catch {
      notify(t("movie.uploadFailed"), "error");
    }
  };

  const inRanking = Boolean(existing && view?.memberIds.has(existing.id));

  if (confirmDelete) {
    return (
      <ConfirmDialog
        title={t("movie.deleteTitle", { title: existing.title })}
        message={inRanking ? t("movie.deleteRankedWarning") : t("movie.deleteWarning")}
        confirmLabel={t("action.delete")}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          deleteMovie(existing.id);
          notify(t("movie.deleted", { title: existing.title }), "success");
          closeDialog();
        }}
      />
    );
  }

  return (
    <Dialog
      title={existing ? t("movie.editTitle") : t("movie.addTitle")}
      onClose={closeDialog}
      size="lg"
      footer={
        <>
          {existing ? (
            <Button variant="ghost-danger" icon={Trash2} onClick={() => setConfirmDelete(true)} className="mr-auto">
              {t("action.delete")}
            </Button>
          ) : null}
          <Button onClick={closeDialog}>{t("common.cancel")}</Button>
          <Button variant="primary" onClick={save} data-testid="save-movie">
            {duplicate && dupConfirmed ? t("movie.saveAnyway") : t("common.save")}
          </Button>
        </>
      }
    >
      <form
        className="movie-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="movie-form__poster">
          {upload ? (
            <div className="poster">
              <img src={upload.url} alt="" />
            </div>
          ) : hasExistingUpload ? (
            <Poster movie={{ ...previewMovie, id: existing.id }} />
          ) : (
            <Poster movie={{ ...previewMovie, id: "__preview__" }} />
          )}
          <div className="movie-form__poster-actions">
            <Button size="sm" icon={ImagePlus} onClick={() => fileRef.current?.click()}>
              {t("movie.upload")}
            </Button>
            <Button size="sm" icon={Link2} onClick={() => setShowUrl((v) => !v)} aria-expanded={showUrl}>
              {t("movie.posterUrl")}
            </Button>
            {hasAnyPoster ? (
              <Button size="sm" variant="ghost" icon={ImageOff} onClick={removePoster}>
                {t("movie.removePoster")}
              </Button>
            ) : null}
          </div>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
        </div>

        <div className="movie-form__fields">
          <label className="field">
            <span className="field__label">{t("movie.title")} *</span>
            <input
              ref={titleRef}
              data-autofocus
              className="input"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDupConfirmed(false);
              }}
              maxLength={300}
              aria-invalid={Boolean(errors.title)}
              autoComplete="off"
              name="title"
            />
            {errors.title ? <span className="field__error">{errors.title}</span> : null}
            <span className="field__hint">{t("movie.titleHint")}</span>
          </label>
          <label className="field field--narrow">
            <span className="field__label">{t("movie.year")}</span>
            <input
              className="input"
              value={year}
              onChange={(e) => {
                setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4));
                setDupConfirmed(false);
              }}
              inputMode="numeric"
              placeholder={String(new Date().getFullYear())}
              aria-invalid={Boolean(errors.year)}
              name="year"
            />
            {errors.year ? <span className="field__error">{errors.year}</span> : null}
          </label>
          <label className="field field--narrow">
            <span className="field__label">{t("movie.rating")}</span>
            <select className="select" value={rating} onChange={(e) => setRating(e.target.value)} name="rating" data-testid="rating-select">
              <option value="">{t("rating.none")}</option>
              {[5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map((r) => (
                <option key={r} value={String(r)}>
                  {starLabel(r)} ({r})
                </option>
              ))}
            </select>
            {existing?.ratingSource === "letterboxd" && String(existing.rating) === rating ? <span className="field__hint">{t("rating.fromLetterboxd")}</span> : null}
          </label>
          {showUrl ? (
            <label className="field">
              <span className="field__label">{t("movie.posterUrl")}</span>
              <input
                className="input"
                value={posterUrlInput}
                onChange={(e) => setPosterUrlInput(e.target.value)}
                placeholder="https://"
                inputMode="url"
                aria-invalid={Boolean(errors.posterUrl)}
              />
              {errors.posterUrl ? <span className="field__error">{errors.posterUrl}</span> : null}
            </label>
          ) : null}

          {duplicate ? (
            <div className={`notice ${dupConfirmed ? "notice--warning" : "notice--subtle"}`} role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{t("movie.duplicate", { title: duplicate.title, year: duplicate.year ?? "—" })}</span>
            </div>
          ) : null}

          <div className="tmdb-search">
            {tmdb ? (
              <>
                {matchStatus === "unsure" ? (
                  <div className="notice notice--warning" role="status">
                    <TriangleAlert size={16} aria-hidden="true" />
                    <span>{t("movie.unsure")}</span>
                  </div>
                ) : null}
                {tmdbId ? (
                  <p className="muted small" data-testid="tmdb-current">
                    {t(tmdbType === "tv" ? "movie.linkedTv" : "movie.linkedMovie")} · TMDB #{tmdbId}
                    {posterSource === "manual" ? ` · ${t("movie.chosenByYou")}` : ""}
                  </p>
                ) : null}
                <div className="tmdb-search__form" role="search">
                  <input
                    className="input"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && runSearch(e)}
                    aria-label={t("movie.searchTmdb")}
                    placeholder={t("movie.searchTmdb")}
                    data-testid="tmdb-query"
                  />
                  <Button size="sm" icon={search.state === "loading" ? LoaderCircle : Search} onClick={runSearch} disabled={search.state === "loading"} data-testid="tmdb-search">
                    {t("movie.findOnTmdb")}
                  </Button>
                </div>
                <Segmented
                  label={t("movie.searchType")}
                  value={searchType}
                  onChange={setSearchType}
                  options={[
                    { value: "all", label: t("movie.typeAll") },
                    { value: "movie", label: t("movie.typeMovie") },
                    { value: "tv", label: t("movie.typeTv") },
                  ]}
                />
                {search.error ? <p className="field__error">{search.error}</p> : null}
                {search.state === "done" && search.results.length === 0 ? <p className="muted small">{t("movie.noResults")}</p> : null}
                {search.results.length ? (
                  <ul className="tmdb-results" aria-label={t("movie.results")} data-testid="tmdb-results">
                    {search.results.map((r) => (
                      <li key={`${r.type}-${r.tmdbId}`}>
                        <button type="button" className={`tmdb-result ${r.tmdbId === tmdbId && r.type === tmdbType ? "is-current" : ""}`} onClick={() => pickResult(r)}>
                          {r.posterPath ? <img src={posterUrl(r.posterPath, "w92")} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="tmdb-result__noimg" />}
                          <span>
                            <strong>{r.title}</strong>
                            <small>
                              {r.year ?? "—"} · {t(r.type === "tv" ? "movie.typeTvShort" : "movie.typeMovieShort")}
                              {r.originalTitle && r.originalTitle !== r.title ? ` · ${r.originalTitle}` : ""}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <p className="muted small">
                {t("movie.tmdbHint")} <a href="#/settings" onClick={closeDialog}>{t("nav.settings")}</a>
              </p>
            )}
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
