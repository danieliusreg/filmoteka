import { useApp } from "../state/AppContext.jsx";
import { Poster } from "./Poster.jsx";
import { starLabel } from "../lib/movies.js";

/** Poster card. Click/Enter opens the edit dialog. */
export function MovieTile({ movie, position, badge, size = "md", onOpen }) {
  const { t, openDialog } = useApp();
  const open = onOpen || (() => openDialog("movie", { movieId: movie.id }));
  return (
    <article className={`tile tile--${size}`}>
      <button type="button" className="tile__hit" onClick={open} aria-label={t("movie.openLabel", { title: movie.title, year: movie.year ?? "" })}>
        <div className="tile__poster">
          <Poster movie={movie} />
          {position ? <span className="tile__rank">{position}</span> : null}
          {badge ? <span className="tile__badge">{badge}</span> : null}
        </div>
        <div className="tile__meta">
          <span className="tile__title" title={movie.title}>
            {movie.title}
          </span>
          <span className="tile__year">
            {movie.year ?? "—"}
            {movie.rating ? (
              <span className="tile__stars" aria-label={t("rating.aria", { n: movie.rating })}>
                {starLabel(movie.rating)}
              </span>
            ) : null}
          </span>
        </div>
      </button>
    </article>
  );
}
