import { describe, it, expect, vi } from "vitest";
import { parseYear, normalizeTitle, isSameMovie, duplicateIds, sanitizeMovie, createMovie, findDuplicate } from "./movies.js";
import { loadData, saveData, loadSettings, saveSettings, KEYS, migrateLegacyMovies, saveTmdbKey, loadTmdbKey, clearAllData } from "./storage/storage.js";
import { buildBackup, parseBackup } from "./storage/backup.js";
import { createTmdbClient, TmdbError, posterUrl } from "./api/tmdb.js";
import { collectionStats } from "./stats.js";
import { createRankingState, recordChoice, computeRanking } from "./ranking/engine.js";

/** In-memory Storage double with optional quota. */
function memoryStorage({ quota = Infinity } = {}) {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      const size = [...map.entries()].reduce((n, [a, b]) => n + a.length + b.length, 0) + k.length + String(v).length;
      if (size > quota) {
        const e = new Error("quota");
        e.name = "QuotaExceededError";
        throw e;
      }
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

describe("movies", () => {
  it("parses years", () => {
    expect(parseYear("1999")).toBe(1999);
    expect(parseYear(2001)).toBe(2001);
    expect(parseYear("99")).toBeNull();
    expect(parseYear("1200")).toBeNull();
    expect(parseYear("")).toBeNull();
    expect(parseYear("abcd")).toBeNull();
  });

  it("normalises titles for comparison", () => {
    expect(normalizeTitle("  Amélie! ")).toBe("amelie");
    expect(normalizeTitle("Fast & Furious")).toBe(normalizeTitle("fast and furious"));
    expect(normalizeTitle("Šešėliai")).toBe("seseliai");
  });

  it("detects duplicates by title + year", () => {
    expect(isSameMovie({ title: "Dune", year: 1984 }, { title: "dune", year: 2021 })).toBe(false);
    expect(isSameMovie({ title: "Dune", year: 1984 }, { title: "DUNE", year: 1984 })).toBe(true);
    expect(isSameMovie({ title: "Dune", year: null }, { title: "Dune", year: 2021 })).toBe(true);
    const list = [
      { id: "1", title: "A", year: 2000 },
      { id: "2", title: "a", year: 2000 },
      { id: "3", title: "A", year: 2001 },
      { id: "4", title: "B", year: null },
    ];
    expect([...duplicateIds(list)].sort()).toEqual(["1", "2"]);
    expect(findDuplicate({ title: "a", year: 2000 }, list, "1")?.id).toBe("2");
  });

  it("sanitises stored movies", () => {
    expect(sanitizeMovie({ title: "  " })).toBeNull();
    expect(sanitizeMovie(null)).toBeNull();
    const m = sanitizeMovie({ id: 5, title: "X", year: "1990", posterUrl: "javascript:alert(1)", posterPath: "../x", genreIds: [1, "2", 3.5] });
    expect(m).toMatchObject({ id: "5", title: "X", year: 1990, posterUrl: null, posterPath: null, genreIds: [1] });
    expect(createMovie({ title: "New", year: "2020" }).id).toBeTruthy();
  });
});

describe("storage", () => {
  it("round-trips data and settings", () => {
    const s = memoryStorage();
    const movies = [createMovie({ title: "One", year: 2000 })];
    const ranking = createRankingState(movies.map((m) => m.id));
    expect(saveData({ movies, ranking }, s)).toBeNull();
    const loaded = loadData(s);
    expect(loaded.movies).toEqual(movies);
    expect(loaded.ranking.order).toEqual(ranking.order);
    saveSettings({ theme: "light", lang: "lt", bogus: 1 }, s);
    expect(loadSettings(s)).toMatchObject({ theme: "light", lang: "lt" });
    expect(loadSettings(s).bogus).toBeUndefined();
  });

  it("keeps an in-progress ranking across a reload", () => {
    const s = memoryStorage();
    const movies = ["A", "B", "C", "D"].map((t) => createMovie({ title: t }));
    let ranking = createRankingState(movies.map((m) => m.id));
    const [a, b] = computeRanking(ranking).pair;
    ranking = recordChoice(ranking, a, b);
    saveData({ movies, ranking }, s);
    const reloaded = loadData(s);
    expect(computeRanking(reloaded.ranking).pair).toEqual(computeRanking(ranking).pair);
  });

  it("recovers from corrupted data and keeps a copy", () => {
    const s = memoryStorage();
    s.setItem(KEYS.data, "{not json");
    const r = loadData(s);
    expect(r.movies).toEqual([]);
    expect(r.warnings).toContain("dataCorrupted");
    expect([...s._map.keys()].some((k) => k.startsWith(`${KEYS.data}:corrupt-`))).toBe(true);
    s.setItem(KEYS.settings, "garbage");
    expect(loadSettings(s).theme).toBe("system");
  });

  it("skips invalid movies inside otherwise valid data", () => {
    const s = memoryStorage();
    s.setItem(KEYS.data, JSON.stringify({ movies: [{ title: "ok", id: "1" }, { nope: true }, { title: "ok2", id: "1" }] }));
    const r = loadData(s);
    expect(r.movies.map((m) => m.title)).toEqual(["ok"]);
    expect(r.warnings).toContain("someMoviesSkipped");
  });

  it("reports quota errors instead of throwing", () => {
    const s = memoryStorage({ quota: 50 });
    expect(saveData({ movies: [createMovie({ title: "A long enough title to overflow" })], ranking: null }, s)).toBe("quota");
  });

  it("migrates the original v2 data without deleting it", () => {
    const s = memoryStorage();
    const legacy = [
      { id: 1700000000000.123, title: "Old One", year: "1999", poster: "https://example.org/p.jpg" },
      { id: 1700000000001.5, title: "Uploaded", year: "", poster: "data:image/png;base64,AAAA" },
      { id: 3, title: "" },
      { id: 4, title: "No poster", year: "20x0", poster: null },
    ];
    s.setItem(KEYS.legacyMovies, JSON.stringify(legacy));
    const r = loadData(s);
    expect(r.warnings).toContain("migratedFromV2");
    expect(r.movies.map((m) => [m.title, m.year, m.posterUrl, m.hasUpload])).toEqual([
      ["Old One", 1999, "https://example.org/p.jpg", false],
      ["Uploaded", null, null, true],
      ["No poster", null, null, false],
    ]);
    expect(r.movies[0].addedAt.startsWith("2023-11-14")).toBe(true);
    expect(r.legacyUploads).toEqual([{ id: r.movies[1].id, dataUrl: "data:image/png;base64,AAAA" }]);
    expect(s.getItem(KEYS.legacyMovies)).not.toBeNull();
    expect(migrateLegacyMovies("nope").movies).toEqual([]);
  });

  it("stores the TMDB key separately and clears all app data", () => {
    const s = memoryStorage();
    saveTmdbKey("  abc123abc123abc123abc  ", s);
    expect(loadTmdbKey(s)).toBe("abc123abc123abc123abc");
    s.setItem("other-app", "keep");
    saveData({ movies: [], ranking: null }, s);
    clearAllData(s);
    expect(loadTmdbKey(s)).toBe("");
    expect(s.getItem(KEYS.data)).toBeNull();
    expect(s.getItem("other-app")).toBe("keep");
  });
});

describe("backup", () => {
  const movies = [createMovie({ title: "A", year: 2000 }), createMovie({ title: "B" })];

  it("includes uploaded posters and settings but never the TMDB key", () => {
    const backup = buildBackup({
      movies,
      ranking: createRankingState(movies.map((m) => m.id)),
      settings: { theme: "dark", lang: "lt", tmdbKey: "SECRET-SHOULD-NOT-APPEAR" },
      posters: { [movies[0].id]: "data:image/jpeg;base64,/9j/AAAA" },
    });
    const text = JSON.stringify(backup);
    expect(text).not.toContain("SECRET");
    expect(text).not.toMatch(/tmdbKey|apiKey|token/i);
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    expect(parsed.movies).toHaveLength(2);
    expect(parsed.movies[0].hasUpload).toBe(true);
    expect(parsed.movies[1].hasUpload).toBe(false);
    expect(parsed.posters[movies[0].id]).toBe("data:image/jpeg;base64,/9j/AAAA");
    expect(parsed.settings).toMatchObject({ theme: "dark", lang: "lt" });
  });

  it("rejects invalid files and unsafe posters", () => {
    expect(parseBackup("not json").ok).toBe(false);
    expect(parseBackup({ kind: "other" }).error).toBe("notBackup");
    expect(parseBackup({ kind: "filmoteka-backup", version: 99, movies: [] }).error).toBe("newerVersion");
    const r = parseBackup({
      kind: "filmoteka-backup",
      version: 1,
      movies: [{ id: "x", title: "X" }, { id: "y" }],
      posters: { x: "data:text/html;base64,PHNjcmlwdD4=", ghost: "data:image/png;base64,AAAA" },
    });
    expect(r.ok).toBe(true);
    expect(r.skippedMovies).toBe(1);
    expect(r.skippedPosters).toBe(2);
    expect(r.posters).toEqual({});
  });
});

describe("tmdb client", () => {
  const okJson = (data) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data), headers: { get: () => null } });
  const noQueue = (run) => run();

  it("sends a read access token as a header, not in the URL", async () => {
    const token = "eyJ" + "a".repeat(60);
    const fetchImpl = vi.fn(() => okJson({ results: [] }));
    await createTmdbClient(token, { fetchImpl, queue: noQueue }).searchMovies("X");
    const [url, opts] = fetchImpl.mock.calls[0];
    expect(url).not.toContain(token);
    expect(opts.headers.Authorization).toBe(`Bearer ${token}`);
  });

  it("maps search results and picks the best match by year", async () => {
    const fetchImpl = vi.fn(() =>
      okJson({
        results: [
          { id: 1, title: "Dune", release_date: "1984-12-14", poster_path: "/a.jpg", genre_ids: [878] },
          { id: 2, title: "Dune", release_date: "2021-09-15", poster_path: null, genre_ids: [] },
        ],
      }),
    );
    const c = createTmdbClient("k".repeat(32), { fetchImpl, queue: noQueue });
    expect((await c.findBestMatch("Dune", 2021)).tmdbId).toBe(2);
    expect((await c.findBestMatch("Dune", null)).tmdbId).toBe(1);
    expect(posterUrl("/a.jpg")).toBe("https://image.tmdb.org/t/p/w342/a.jpg");
  });

  it("maps errors", async () => {
    const status = (code) => () => Promise.resolve({ ok: false, status: code, headers: { get: () => "0" } });
    await expect(createTmdbClient("k".repeat(32), { fetchImpl: status(401), queue: noQueue }).validate()).rejects.toMatchObject({ code: "invalidKey" });
    await expect(createTmdbClient("k".repeat(32), { fetchImpl: status(500), queue: noQueue }).validate()).rejects.toMatchObject({ code: "server" });
    await expect(createTmdbClient("k".repeat(32), { fetchImpl: () => Promise.reject(new TypeError("net")), queue: noQueue }).validate()).rejects.toMatchObject({ code: "offline" });
    await expect(createTmdbClient("", {}).validate()).rejects.toBeInstanceOf(TmdbError);
  });
});

describe("stats", () => {
  it("counts decades and genres from real data only", () => {
    const movies = [
      { id: "1", title: "a", year: 1994, genreIds: [18] },
      { id: "2", title: "b", year: 1999, genreIds: [18, 35] },
      { id: "3", title: "c", year: 2003, genreIds: [] },
      { id: "4", title: "d", year: null, genreIds: [] },
    ];
    const s = collectionStats(movies, { result: ["1", "2"] });
    expect(s.total).toBe(4);
    expect(s.ranked).toBe(2);
    expect(s.decades).toEqual([{ decade: 1990, count: 2 }, { decade: 2000, count: 1 }]);
    expect(s.withoutYear).toBe(1);
    expect(s.withGenres).toBe(2);
    expect(s.genres).toEqual([{ id: 18, count: 2 }, { id: 35, count: 1 }]);
    expect(collectionStats([]).oldest).toBeNull();
  });
});
