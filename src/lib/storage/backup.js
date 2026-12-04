/**
 * JSON backup format. Contains the collection, the ranking state, display
 * settings and uploaded posters (as data URLs). The TMDB key is deliberately
 * NOT included.
 */
import { sanitizeMovie } from "../movies.js";
import { normalizeStore } from "../ranking/store.js";
import { sanitizeSettings } from "./storage.js";

export const BACKUP_KIND = "filmoteka-backup";
export const BACKUP_VERSION = 2; // 2: ranking modes, ratings. Version 1 backups are still accepted.
export const MAX_POSTER_DATA_URL = 3 * 1024 * 1024; // per image, as text

const DATA_URL_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function buildBackup({ movies, ranking, settings, posters = {} }) {
  const { theme, lang } = settings || {};
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    movies,
    ranking: ranking ?? null,
    settings: { theme, lang },
    posters,
  };
}

/**
 * Validates and cleans a parsed backup.
 * @returns {{ ok: true, movies, ranking, settings, posters, skippedMovies, skippedPosters }
 *         | { ok: false, error: string }}
 */
export function parseBackup(json) {
  let data = json;
  if (typeof json === "string") {
    try {
      data = JSON.parse(json);
    } catch {
      return { ok: false, error: "notJson" };
    }
  }
  if (!data || typeof data !== "object" || data.kind !== BACKUP_KIND) return { ok: false, error: "notBackup" };
  if (typeof data.version !== "number" || data.version > BACKUP_VERSION) return { ok: false, error: "newerVersion" };
  if (!Array.isArray(data.movies)) return { ok: false, error: "notBackup" };

  const movies = [];
  const ids = new Set();
  let skippedMovies = 0;
  for (const raw of data.movies) {
    const m = sanitizeMovie(raw);
    if (!m || ids.has(m.id)) {
      skippedMovies++;
      continue;
    }
    ids.add(m.id);
    movies.push(m);
  }

  const posters = {};
  let skippedPosters = 0;
  const rawPosters = data.posters && typeof data.posters === "object" ? data.posters : {};
  for (const [id, url] of Object.entries(rawPosters)) {
    if (ids.has(id) && typeof url === "string" && url.length <= MAX_POSTER_DATA_URL && DATA_URL_RE.test(url)) {
      posters[id] = url;
    } else {
      skippedPosters++;
    }
  }
  for (const m of movies) m.hasUpload = Boolean(posters[m.id]);

  return {
    ok: true,
    movies,
    ranking: normalizeStore(data.ranking),
    settings: sanitizeSettings(data.settings || {}),
    posters,
    skippedMovies,
    skippedPosters,
  };
}
