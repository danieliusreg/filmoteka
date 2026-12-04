import { describe, it, expect, vi } from "vitest";
import { parseYear, normalizeTitle, isSameMovie, duplicateIds, sanitizeMovie, createMovie, findDuplicate } from "./movies.js";
import { loadData, saveData, loadSettings, saveSettings, KEYS, migrateLegacyMovies, saveTmdbKey, loadTmdbKey, clearAllData } from "./storage/storage.js";
import { buildBackup, parseBackup } from "./storage/backup.js";
import { createTmdbClient, TmdbError, posterUrl } from "./api/tmdb.js";
import { collectionStats } from "./stats.js";
import { createRankingState } from "./ranking/engine.js";
import { createStore, startSession, computeMode, choose, skip } from "./ranking/store.js";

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
    expect(loaded.ranking.sessions.full.order).toEqual(ranking.order); // v1 state is migrated
    saveSettings({ theme: "light", lang: "lt", bogus: 1 }, s);
    expect(loadSettings(s)).toMatchObject({ theme: "light", lang: "lt" });
    expect(loadSettings(s).bogus).toBeUndefined();
  });

  it("keeps an in-progress ranking across a reload", () => {
    const s = memoryStorage();
    const movies = ["A", "B", "C", "D"].map((t) => createMovie({ title: t }));
    let ranking = startSession(createStore(), "full", { ids: movies.map((m) => m.id) });
    const [a, b] = computeMode(ranking, "full").pair;
    ranking = choose(ranking, "full", a, b);
    ranking = skip(ranking, "full");
    saveData({ movies, ranking }, s);
    const reloaded = loadData(s);
    expect(computeMode(reloaded.ranking, "full").pair).toEqual(computeMode(ranking, "full").pair);
    expect(reloaded.ranking.skipped).toEqual(ranking.skipped);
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

  /** Fake TMDB: answers /search/movie and /search/tv from fixtures. */
  function fakeTmdb({ movie = [], tv = [] }) {
    return vi.fn((url) => {
      const u = new URL(url);
      const q = u.searchParams.get("query");
      const y = Number(u.searchParams.get("year") || u.searchParams.get("first_air_date_year")) || null;
      const isTv = u.pathname.endsWith("/search/tv");
      const list = (isTv ? tv : movie).filter((r) => r.q === q && (!y || (isTv ? r.first_air_date : r.release_date)?.startsWith(String(y))));
      return okJson({ results: list });
    });
  }
  const client = (fx) => createTmdbClient("k".repeat(32), { fetchImpl: fakeTmdb(fx), queue: noQueue });

  it("picks the well-known movie when several share title and year (Hit Man, 2023)", async () => {
    const c = client({
      movie: [
        { q: "Hit Man", id: 11, title: "Hit Man", release_date: "2023-03-01", poster_path: null, vote_count: 3 },
        { q: "Hit Man", id: 12, title: "Hit Man", release_date: "2023-09-05", poster_path: "/hm.jpg", vote_count: 2100 },
        { q: "Hit Man", id: 13, title: "Hit Man", release_date: "1972-01-01", poster_path: "/old.jpg", vote_count: 40 },
      ],
    });
    const r = await c.match("Hit Man", 2023);
    expect(r.status).toBe("match");
    expect(r.result).toMatchObject({ tmdbId: 12, type: "movie", posterPath: "/hm.jpg" });
  });

  it("matches a TV series instead of an older movie with a similar title (The Day of the Jackal, 2024)", async () => {
    const c = client({
      movie: [{ q: "The Day of the Jackal", id: 4909, title: "The Day of the Jackal", release_date: "1973-05-16", poster_path: "/1973.jpg", vote_count: 700 }],
      tv: [{ q: "The Day of the Jackal", id: 222766, name: "The Day of the Jackal", first_air_date: "2024-11-07", poster_path: "/tv.jpg", vote_count: 500, genre_ids: [80, 18] }],
    });
    const r = await c.match("The Day of the Jackal", 2024);
    expect(r.status).toBe("match");
    expect(r.result).toMatchObject({ tmdbId: 222766, type: "tv", posterPath: "/tv.jpg", year: 2024 });
  });

  it("does not guess when the match is not reliable", async () => {
    const c = client({
      movie: [
        { q: "Twins", id: 1, title: "Twins", release_date: "2000-01-01", vote_count: 10 },
        { q: "Twins", id: 2, title: "Twins", release_date: "2000-06-01", vote_count: 12 },
        { q: "Other", id: 3, title: "Other Movie", release_date: "1999-01-01", vote_count: 999 },
      ],
    });
    const twins = await c.match("Twins", 2000);
    expect(twins.status).toBe("unsure");
    expect(twins.candidates.map((x) => x.tmdbId).sort()).toEqual([1, 2]);
    // only a different year far away → unsure, not assigned
    const far = await c.match("Other Movie", 2015);
    expect(far.status).not.toBe("match");
    expect((await c.match("Nothing", 2001)).status).toBe("none");
  });

  it("accepts a one-year difference only when it is the single candidate", async () => {
    const c = client({ movie: [{ q: "Festival Film", id: 5, title: "Festival Film", release_date: "2019-09-01", vote_count: 80 }] });
    expect((await c.match("Festival Film", 2020)).result?.tmdbId).toBe(5);
  });

  it("searches movies and series together for the manual picker", async () => {
    const c = client({
      movie: [{ q: "Fargo", id: 275, title: "Fargo", release_date: "1996-03-08", vote_count: 6000 }],
      tv: [{ q: "Fargo", id: 60622, name: "Fargo", first_air_date: "2014-04-15", vote_count: 2500 }],
    });
    const all = await c.search("Fargo");
    expect(all.map((r) => `${r.type}:${r.year}`)).toEqual(["movie:1996", "tv:2014"]);
    expect((await c.search("Fargo", { type: "tv" })).map((r) => r.type)).toEqual(["tv"]);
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

describe("compatibility with data from the first redesign", () => {
  it("loads v1 ranking state and movies saved before ratings/TMDB types existed", () => {
    const s = memoryStorage();
    s.setItem(
      KEYS.data,
      JSON.stringify({
        schema: 3,
        movies: [
          { id: "a", title: "A", year: 2000, addedAt: "2025-01-01T00:00:00Z", tmdbId: 5, posterPath: "/x.jpg", genreIds: [18] },
          { id: "b", title: "B", year: null, addedAt: "2025-01-01T00:00:00Z" },
        ],
        ranking: { version: 1, order: ["a", "b"], inserts: [], decisions: [{ w: "a", l: "b" }] },
      }),
    );
    const r = loadData(s);
    expect(r.movies[0]).toMatchObject({ tmdbType: "movie", posterSource: "auto", rating: null, matchStatus: null });
    expect(r.movies[1]).toMatchObject({ tmdbType: null, posterSource: null });
    expect(r.ranking.sessions.full.order).toEqual(["a", "b"]);
    expect(r.ranking.answers).toEqual([{ w: "a", l: "b", m: "full" }]);
  });

  it("accepts version 1 backups and keeps ratings in version 2 backups", () => {
    const v1 = parseBackup({ kind: "filmoteka-backup", version: 1, movies: [{ id: "x", title: "X" }], ranking: { order: ["x"], decisions: [] } });
    expect(v1.ok).toBe(true);
    expect(v1.ranking.sessions.full.order).toEqual(["x"]);
    const movies = [createMovie({ title: "R", rating: 4.5, ratingSource: "letterboxd" })];
    const v2 = parseBackup(JSON.stringify(buildBackup({ movies, ranking: null, settings: {} })));
    expect(v2.movies[0]).toMatchObject({ rating: 4.5, ratingSource: "letterboxd" });
  });
});
