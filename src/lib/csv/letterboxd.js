import { parseCSV, CsvError, toCSV } from "./csv.js";
import { parseYear, isSameMovie, isHttpUrl } from "../movies.js";

const TITLE_HEADERS = ["name", "title", "film", "movie"];
const YEAR_HEADERS = ["year", "release year"];
const URI_HEADERS = ["letterboxd uri", "uri", "url"];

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
    entries.push({ title, year, letterboxdUri: isHttpUrl(uri) ? uri : null, line, invalidYear: rawYear !== "" && year === null });
  }
  if (entries.length === 0 && failed.length === 0) return { ok: false, error: "noRows" };
  return { ok: true, entries, failed };
}

/**
 * Splits parsed entries into new movies and duplicates (of the existing
 * collection or of an earlier row in the same file).
 */
export function planImport(entries, existing, { replace = false } = {}) {
  const fresh = [];
  const duplicates = [];
  const base = replace ? [] : existing;
  for (const e of entries) {
    const dup = base.find((m) => isSameMovie(m, e)) || fresh.find((m) => isSameMovie(m, e));
    if (dup) duplicates.push({ ...e, duplicateOf: dup });
    else fresh.push(e);
  }
  return { fresh, duplicates };
}

/** Ranking export: one row per ranked movie. */
export function rankingToCSV(rankedMovies) {
  return toCSV(
    ["Position", "Title", "Year", "Letterboxd URI"],
    rankedMovies.map((m, i) => [i + 1, m.title, m.year ?? "", m.letterboxdUri ?? ""]),
  );
}

/** Collection export, readable again by the importer (Name / Year columns). */
export function collectionToCSV(movies, rankOf = () => null) {
  return toCSV(
    ["Name", "Year", "Letterboxd URI", "Added", "Rank"],
    movies.map((m) => [m.title, m.year ?? "", m.letterboxdUri ?? "", m.addedAt?.slice(0, 10) ?? "", rankOf(m.id) ?? ""]),
  );
}
