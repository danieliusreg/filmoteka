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
  return {
    id,
    title,
    year: parseYear(raw.year),
    addedAt,
    posterUrl: isHttpUrl(raw.posterUrl) ? raw.posterUrl : null,
    posterPath,
    hasUpload: raw.hasUpload === true,
    tmdbId: Number.isInteger(raw.tmdbId) ? raw.tmdbId : null,
    genreIds,
    letterboxdUri: isHttpUrl(raw.letterboxdUri) ? raw.letterboxdUri : null,
  };
}

export function createMovie({ title, year, posterUrl = null, posterPath = null, tmdbId = null, genreIds = [], letterboxdUri = null }) {
  return sanitizeMovie({
    id: newId(),
    title,
    year,
    addedAt: new Date().toISOString(),
    posterUrl,
    posterPath,
    tmdbId,
    genreIds,
    letterboxdUri,
    hasUpload: false,
  });
}
