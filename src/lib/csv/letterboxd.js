import { parseCSV, CsvError, toCSV } from "./csv.js";
import { parseYear, parseRating, isSameMovie, isHttpUrl } from "../movies.js";

const TITLE_HEADERS = ["name", "title", "film", "movie"];
const YEAR_HEADERS = ["year", "release year"];
const URI_HEADERS = ["letterboxd uri", "uri", "url"];
const RATING_HEADERS = ["rating", "your rating", "stars"];

const findHeader = (headers, names) => headers.findIndex((h) => names.includes(h));

/**
 * Parses a Letterboxd export (watched.csv, diary.csv, ratings.csv,
 * watchlist.csv) or any CSV with a Name/Title column.
 *
 * @returns {{ ok: true, entries: {title, year, letterboxdUri, line}[], failed: {line, reason}[] }
 *         | { ok: false, error: string, line?: number }}
 */
export function parseLetterboxdCSV(text) {
  let rows;
  try {
    rows = parseCSV(text);
  } catch (e) {
    if (e instanceof CsvError) return { ok: false, error: e.code, line: e.line };
    throw e;
  }
  if (rows.length === 0) return { ok: false, error: "empty" };

  const headers = rows[0].fields.map((h) => h.trim().toLowerCase());
  const titleIdx = findHeader(headers, TITLE_HEADERS);
  if (titleIdx === -1) return { ok: false, error: "missingNameColumn" };
  const yearIdx = findHeader(headers, YEAR_HEADERS);
  const uriIdx = findHeader(headers, URI_HEADERS);
  const ratingIdx = findHeader(headers, RATING_HEADERS);

  const entries = [];
  const failed = [];
  for (const { fields, line } of rows.slice(1)) {
    let title = (fields[titleIdx] ?? "").trim();
    // Undo the formula-injection guard added by our own exporter.
    if (/^'[=+\-@]/.test(title)) title = title.slice(1);
    if (!title) {
      failed.push({ line, reason: "missingTitle" });
      continue;
    }
    if (title.length > 300) {
      failed.push({ line, reason: "titleTooLong" });
      continue;
    }
    const rawYear = yearIdx >= 0 ? (fields[yearIdx] ?? "").trim() : "";
    const year = parseYear(rawYear);
    const uri = uriIdx >= 0 ? (fields[uriIdx] ?? "").trim() : "";
    const rawRating = ratingIdx >= 0 ? (fields[ratingIdx] ?? "").trim() : "";
    const rating = parseRating(rawRating);
    entries.push({
      title,
      year,
      letterboxdUri: isHttpUrl(uri) ? uri : null,
      rating,
      line,
      invalidYear: rawYear !== "" && year === null,
      invalidRating: rawRating !== "" && rating === null,
    });
  }
  if (entries.length === 0 && failed.length === 0) return { ok: false, error: "noRows" };
  return { ok: true, entries, failed, hasRatings: ratingIdx >= 0 };
}

/** Same movie? Letterboxd link first (exact), then title + year. */
function matches(movie, entry) {
  if (movie.letterboxdUri && entry.letterboxdUri) return movie.letterboxdUri === entry.letterboxdUri || isSameMovie(movie, entry);
  return isSameMovie(movie, entry);
}

/**
 * Splits parsed entries into:
 *   fresh          – new movies to add
 *   duplicates     – already in the collection (or earlier in the file)
 *   ratingUpdates  – existing movies whose Letterboxd rating is new or changed
 *   ratingConflicts– existing movies whose rating the user changed by hand;
 *                    only updated when `overwriteManual` is true
 * Existing movies are never duplicated.
 */
export function planImport(entries, existing, { replace = false, overwriteManual = false } = {}) {
  const fresh = [];
  const duplicates = [];
  const updates = new Map(); // movie id -> { movie, rating }
  const conflicts = new Map();
  const base = replace ? [] : existing;
  for (const e of entries) {
    const inFile = fresh.find((m) => matches(m, e));
    if (inFile) {
      if (e.rating !== null) inFile.rating = e.rating; // later rows (e.g. diary re-watches) win
      duplicates.push({ ...e, duplicateOf: inFile });
      continue;
    }
    const dup = base.find((m) => matches(m, e));
    if (!dup) {
      fresh.push({ ...e });
      continue;
    }
    duplicates.push({ ...e, duplicateOf: dup });
    if (e.rating === null || e.rating === dup.rating) {
      updates.delete(dup.id);
      conflicts.delete(dup.id);
      continue;
    }
    if (dup.ratingSource === "manual" && dup.rating !== null && !overwriteManual) {
      conflicts.set(dup.id, { movie: dup, rating: e.rating });
      updates.delete(dup.id);
    } else {
      updates.set(dup.id, { movie: dup, rating: e.rating, letterboxdUri: dup.letterboxdUri || e.letterboxdUri || null });
      conflicts.delete(dup.id);
    }
  }
  return { fresh, duplicates, ratingUpdates: [...updates.values()], ratingConflicts: [...conflicts.values()] };
}

/** Ranking export: one row per ranked movie. */
export function rankingToCSV(rankedMovies) {
  return toCSV(
    ["Position", "Title", "Year", "Rating", "Letterboxd URI"],
    rankedMovies.map((m, i) => [i + 1, m.title, m.year ?? "", m.rating ?? "", m.letterboxdUri ?? ""]),
  );
}

/** Collection export, readable again by the importer (Name / Year columns). */
export function collectionToCSV(movies, rankOf = () => null) {
  return toCSV(
    ["Name", "Year", "Rating", "Letterboxd URI", "Added", "Rank"],
    movies.map((m) => [m.title, m.year ?? "", m.rating ?? "", m.letterboxdUri ?? "", m.addedAt?.slice(0, 10) ?? "", rankOf(m.id) ?? ""]),
  );
}
