import { useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import { posterUrl } from "../lib/api/tmdb.js";

/** Deterministic hue from the title, so a fallback poster is stable. */
function hueOf(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function PosterFallback({ title, year }) {
  const hue = hueOf(title || "");
  return (
    <div className="poster-fallback" style={{ "--hue": hue }} aria-hidden="true">
      <span className="poster-fallback__perf" />
      <span className="poster-fallback__initial">{Array.from((title || "?").trim())[0]?.toUpperCase()}</span>
      <span className="poster-fallback__title">{title}</span>
      {year ? <span className="poster-fallback__year">{year}</span> : null}
      <span className="poster-fallback__perf poster-fallback__perf--bottom" />
    </div>
  );
}

/**
 * Poster source priority: user upload → poster URL → TMDB → generated fallback.
 * TMDB images are loaded from TMDB's CDN and never stored by the app.
 */
export function Poster({ movie, size = "w342", className = "", eager = false }) {
  const { uploads } = useApp();
  const src = uploads[movie.id] || movie.posterUrl || posterUrl(movie.posterPath, size);
  const [failed, setFailed] = useState(null);
  const broken = failed === src;
  return (
    <div className={`poster ${className}`}>
      {src && !broken ? (
        <img
          src={src}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(src)}
        />
      ) : (
        <PosterFallback title={movie.title} year={movie.year} />
      )}
    </div>
  );
}
