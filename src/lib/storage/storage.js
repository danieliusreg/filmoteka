/**
 * Browser persistence (localStorage).
 *
 *   filmoteka:v3:data      collection + ranking state
 *   filmoteka:v3:settings  theme, language, library view options
 *   filmoteka:v3:tmdb      the user's own TMDB key — never exported or backed up
 *
 * Uploaded poster images are stored separately in IndexedDB (see posters.js)
 * because base64 images quickly exceed the ~5 MB localStorage quota.
 *
 * Data from the original version (filmoteka_movies_v2) is migrated on first
 * load. The old keys are left untouched so nothing is lost.
 */
import { sanitizeMovie, parseYear, isHttpUrl } from "../movies.js";
import { normalizeRankingState } from "../ranking/engine.js";

export const KEYS = {
  data: "filmoteka:v3:data",
  settings: "filmoteka:v3:settings",
  tmdb: "filmoteka:v3:tmdb",
  legacyMovies: "filmoteka_movies_v2",
  legacyRank: "filmoteka_rank_v2",
};
export const SCHEMA = 3;

export const DEFAULT_SETTINGS = {
  theme: "system", // system | dark | light
  lang: "en", // en | lt
  libraryView: "grid", // grid | list
  librarySort: "added-desc",
};

const getStore = (storage) => storage ?? (typeof localStorage !== "undefined" ? localStorage : null);

function safeGet(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Writes a value. Returns null on success or an error code. */
export function safeSet(key, value, storage) {
  const store = getStore(storage);
  if (!store) return "unavailable";
  try {
    store.setItem(key, value);
    return null;
  } catch (e) {
    const quota = e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014);
    return quota ? "quota" : "unavailable";
  }
}

function sanitizeMovies(list) {
  const out = [];
  const ids = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const m = sanitizeMovie(raw);
    if (!m || ids.has(m.id)) continue;
    ids.add(m.id);
    out.push(m);
  }
  return out;
}

/** Converts movies from the original app (v2) into the current model. */
export function migrateLegacyMovies(list) {
  const movies = [];
  const uploads = []; // { id, dataUrl } – to be moved into IndexedDB
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object" || typeof raw.title !== "string" || !raw.title.trim()) continue;
    const idNum = Number(raw.id);
    // v2 ids were Date.now() + Math.random(); use them as "added" date when plausible.
    const ts = Number.isFinite(idNum) && idNum > 1e12 && idNum < 4e12 ? new Date(Math.floor(idNum)) : new Date(0);
    const poster = typeof raw.poster === "string" ? raw.poster : null;
    const m = sanitizeMovie({
      id: raw.id !== undefined && raw.id !== null ? `v2-${raw.id}` : undefined,
      title: raw.title,
      year: parseYear(raw.year),
      addedAt: ts.toISOString(),
      posterUrl: poster && isHttpUrl(poster) ? poster : null,
    });
    if (!m) continue;
    if (poster && /^data:image\/[a-z+.-]+;base64,/i.test(poster)) {
      uploads.push({ id: m.id, dataUrl: poster });
      m.hasUpload = true;
    }
    movies.push(m);
  }
  return { movies, uploads };
}

/**
 * @returns {{ movies, ranking, warnings: string[], legacyUploads: {id, dataUrl}[] }}
 */
export function loadData(storage) {
  const store = getStore(storage);
  const warnings = [];
  const raw = safeGet(store, KEYS.data);

  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.movies)) throw new Error("shape");
      const movies = sanitizeMovies(parsed.movies);
      if (movies.length !== parsed.movies.length) warnings.push("someMoviesSkipped");
      return { movies, ranking: normalizeRankingState(parsed.ranking), warnings, legacyUploads: [] };
    } catch {
      // Keep the unreadable data so it can be recovered manually.
      safeSet(`${KEYS.data}:corrupt-${Date.now()}`, raw, store);
      warnings.push("dataCorrupted");
      return { movies: [], ranking: null, warnings, legacyUploads: [] };
    }
  }

  const legacy = safeGet(store, KEYS.legacyMovies);
  if (legacy !== null) {
    try {
      const { movies, uploads } = migrateLegacyMovies(JSON.parse(legacy));
      if (movies.length) warnings.push("migratedFromV2");
      // The old ranking result is not migrated: it was produced by the broken
      // algorithm and cannot be trusted.
      return { movies, ranking: null, warnings, legacyUploads: uploads };
    } catch {
      warnings.push("legacyUnreadable");
    }
  }
  return { movies: [], ranking: null, warnings, legacyUploads: [] };
}

export function saveData({ movies, ranking }, storage) {
  return safeSet(KEYS.data, JSON.stringify({ schema: SCHEMA, movies, ranking: ranking ?? null }), storage);
}

export function loadSettings(storage) {
  const raw = safeGet(getStore(storage), KEYS.settings);
  let parsed = {};
  try {
    parsed = raw ? JSON.parse(raw) || {} : {};
  } catch {
    parsed = {};
  }
  return sanitizeSettings(parsed);
}

export function sanitizeSettings(s) {
  const out = { ...DEFAULT_SETTINGS };
  if (["system", "dark", "light"].includes(s?.theme)) out.theme = s.theme;
  if (["en", "lt"].includes(s?.lang)) out.lang = s.lang;
  if (["grid", "list"].includes(s?.libraryView)) out.libraryView = s.libraryView;
  if (typeof s?.librarySort === "string") out.librarySort = s.librarySort;
  return out;
}

export function saveSettings(settings, storage) {
  return safeSet(KEYS.settings, JSON.stringify(sanitizeSettings(settings)), storage);
}

export function loadTmdbKey(storage) {
  const v = safeGet(getStore(storage), KEYS.tmdb);
  return typeof v === "string" && v.trim() ? v.trim() : "";
}

export function saveTmdbKey(key, storage) {
  const store = getStore(storage);
  if (!key) {
    try {
      store?.removeItem(KEYS.tmdb);
    } catch {
      /* ignore */
    }
    return null;
  }
  return safeSet(KEYS.tmdb, key.trim(), store);
}

/** Removes everything this app stored in localStorage (including v2 data). */
export function clearAllData(storage) {
  const store = getStore(storage);
  if (!store) return;
  const toRemove = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && (k.startsWith("filmoteka:") || k.startsWith("filmoteka_"))) toRemove.push(k);
  }
  toRemove.forEach((k) => store.removeItem(k));
}
