/** Movie model helpers: ids, normalisation, duplicate detection, validation. */

export function newId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const MIN_YEAR = 1870;
export const maxYear = () => new Date().getFullYear() + 10;

/** Parses a release year. Returns a number or null when missing/invalid. */
export function parseYear(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!/^\d{4}$/.test(s)) return null;
  const y = Number(s);
  return y >= MIN_YEAR && y <= maxYear() ? y : null;
}

/** Normalises a title for comparison only (never shown to the user). */
export function normalizeTitle(title) {
  return String(title ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Two entries are duplicates when the normalised titles match and the years
 * match — or one of them has no year. "Dune" (1984) and "Dune" (2021) are
 * different movies.
 */
export function isSameMovie(a, b) {
  if (normalizeTitle(a.title) !== normalizeTitle(b.title)) return false;
  if (a.year && b.year) return a.year === b.year;
  return true;
}

export function findDuplicate(movie, movies, ignoreId) {
  return movies.find((m) => m.id !== ignoreId && isSameMovie(m, movie)) || null;
}

/** Ids of movies that have at least one duplicate in the list. */
export function duplicateIds(movies) {
  const byTitle = new Map();
  for (const m of movies) {
    const k = normalizeTitle(m.title);
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k).push(m);
  }
  const ids = new Set();
  for (const group of byTitle.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (isSameMovie(group[i], group[j])) {
          ids.add(group[i].id);
          ids.add(group[j].id);
        }
      }
    }
  }
  return ids;
}

const isHttpUrl = (v) => {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};
export { isHttpUrl };

/** Letterboxd-style rating: 0.5 … 5 in half steps, or null. Accepts "4.5" and "4,5". */
export function parseRating(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  if (!Number.isFinite(n) || n < 0.5 || n > 5 || Math.round(n * 2) !== n * 2) return null;
  return n;
}

const oneOf = (v, list) => (list.includes(v) ? v : null);

const str = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Cleans a movie object from storage/backup. Returns null if unusable. */
export function sanitizeMovie(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = str(raw.title, 300);
  if (!title) return null;
  const id = raw.id !== undefined && raw.id !== null && String(raw.id).trim() ? String(raw.id) : newId();
  const addedAt = typeof raw.addedAt === "string" && !Number.isNaN(Date.parse(raw.addedAt)) ? raw.addedAt : new Date(0).toISOString();
  const genreIds = Array.isArray(raw.genreIds) ? raw.genreIds.filter((g) => Number.isInteger(g)).slice(0, 20) : [];
  const posterPath = typeof raw.posterPath === "string" && /^\/[\w.-]+$/.test(raw.posterPath) ? raw.posterPath : null;
  const rating = parseRating(raw.rating);
  const tmdbId = Number.isInteger(raw.tmdbId) ? raw.tmdbId : null;
  return {
    id,
    title,
    year: parseYear(raw.year),
    addedAt,
    posterUrl: isHttpUrl(raw.posterUrl) ? raw.posterUrl : null,
    posterPath,
    hasUpload: raw.hasUpload === true,
    tmdbId,
    // "movie" | "tv" — Letterboxd collections can contain TV series too
    tmdbType: tmdbId ? oneOf(raw.tmdbType, ["movie", "tv"]) || "movie" : null,
    genreIds,
    letterboxdUri: isHttpUrl(raw.letterboxdUri) ? raw.letterboxdUri : null,
    rating,
    ratingSource: rating === null ? null : oneOf(raw.ratingSource, ["letterboxd", "manual"]) || "manual",
    // who chose the TMDB match: "manual" ones are never replaced without asking.
    // Matches from the first redesign had no source and count as automatic.
    posterSource: tmdbId || posterPath ? oneOf(raw.posterSource, ["manual", "auto"]) || "auto" : null,
    // "unsure" = an automatic lookup found no reliable match; the user should pick one
    matchStatus: oneOf(raw.matchStatus, ["unsure"]),
  };
}

export function createMovie({ title, year, posterUrl = null, posterPath = null, tmdbId = null, tmdbType = null, genreIds = [], letterboxdUri = null, rating = null, ratingSource = null, posterSource = null }) {
  return sanitizeMovie({
    id: newId(),
    title,
    year,
    addedAt: new Date().toISOString(),
    posterUrl,
    posterPath,
    tmdbId,
    tmdbType,
    genreIds,
    letterboxdUri,
    rating,
    ratingSource,
    posterSource,
    hasUpload: false,
  });
}

/** "★★★★½" style label for a rating (accessible text is added by the UI). */
export function starLabel(rating) {
  if (!rating) return "";
  return "★".repeat(Math.floor(rating)) + (rating % 1 ? "½" : "");
}
