import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import en from "./en.js";
import lt from "./lt.js";
import { makeT } from "./index.js";

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.(jsx?)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

// Keys built at runtime from known values.
const DYNAMIC = {
  "ranking.status.": ["none", "inProgress", "done"],
  "import.error.": ["empty", "noRows", "missingNameColumn", "unterminatedQuote", "notText", "tooLarge", "notCsv", "read"],
  "import.reason.": ["missingTitle", "titleTooLong"],
  "data.restoreError.": ["notJson", "notBackup", "newerVersion"],
  "tmdb.error.": ["invalidKey", "rateLimited", "offline", "notFound", "server", "aborted", "noKey"],
  "mode.quick.": ["name", "text"],
  "mode.top10.": ["name", "text"],
  "mode.full.": ["name", "text"],
  "dashboard.rankDone_": ["quick", "top10", "full"],
  "data.exportRankingHint_": ["quick", "top10", "full"],
  "ranking.doneTitle_": ["quick", "top10", "full"],
  "results.summary_": ["quick", "top10", "full"],
  "movie.": ["linkedTv", "linkedMovie", "typeTvShort", "typeMovieShort"],
  "storage.": ["dataCorrupted", "someMoviesSkipped", "migratedFromV2", "legacyUnreadable", "save_quota", "save_unavailable"],
};

describe("translations", () => {
  it("English and Lithuanian have the same keys", () => {
    expect(Object.keys(lt).sort()).toEqual(Object.keys(en).sort());
  });

  it("plural entries have the forms each language needs", () => {
    for (const [k, v] of Object.entries(en)) if (typeof v === "object") expect(Object.keys(v), k).toEqual(expect.arrayContaining(["one", "other"]));
    for (const [k, v] of Object.entries(lt)) if (typeof v === "object") expect(Object.keys(v), k).toEqual(expect.arrayContaining(["one", "few", "other"]));
  });

  it("placeholders match between languages", () => {
    const vars = (v) => [...new Set(JSON.stringify(v).match(/\{\w+\}/g) || [])].sort();
    for (const k of Object.keys(en)) expect(vars(lt[k]), k).toEqual(vars(en[k]));
  });

  it("every key used in the source exists", () => {
    const src = sourceFiles(join(__dirname, ".."));
    const used = new Set();
    for (const f of src) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\bt\(\s*"([^"]+)"/g)) used.add(m[1]);
      for (const m of text.matchAll(/key:\s*"([a-z]+\.[\w.]+)"/g)) used.add(m[1]);
    }
    for (const [prefix, values] of Object.entries(DYNAMIC)) values.forEach((v) => used.add(prefix + v));
    const missing = [...used].filter((k) => !(k in en));
    expect(missing).toEqual([]);
  });

  it("formats plurals and variables", () => {
    const tEn = makeT("en");
    const tLt = makeT("lt");
    expect(tEn("count.movies", { n: 1 })).toBe("1 movie");
    expect(tEn("count.movies", { n: 5 })).toBe("5 movies");
    expect(tLt("count.movies", { n: 1 })).toBe("1 filmas");
    expect(tLt("count.movies", { n: 21 })).toBe("21 filmas");
    expect(tLt("count.movies", { n: 3 })).toBe("3 filmai");
    expect(tLt("count.movies", { n: 12 })).toBe("12 filmų");
    expect(tLt("count.movies", { n: 0 })).toBe("0 filmų");
    expect(tEn("missing.key")).toBe("missing.key");
    expect(makeT("xx")("nav.library")).toBe("My Library");
  });
});
