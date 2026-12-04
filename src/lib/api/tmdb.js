/**
 * TMDB (The Movie Database) client.
 *
 * The user supplies their own key in Settings; it is stored only in their
 * browser. Both credential types are supported:
 *   - API Read Access Token (long JWT) → sent as an Authorization header
 *   - v3 API key (32 hex chars)        → sent as the api_key query parameter
 *
 * Poster images are not downloaded or stored by the app: they are displayed
 * directly from TMDB's image CDN.
 *
 * Attribution (required by TMDB) is shown in Settings → About.
 */

import { normalizeTitle } from "../movies.js";

export const TMDB_API = "https://api.themoviedb.org/3";
export const TMDB_IMAGE = "https://image.tmdb.org/t/p";

export class TmdbError extends Error {
  constructor(code, { status, retryAfter } = {}) {
    super(code);
    this.code = code; // invalidKey | rateLimited | offline | notFound | server | aborted | noKey
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export const isReadAccessToken = (key) => typeof key === "string" && key.trim().length > 40;
export const looksLikeKey = (key) => typeof key === "string" && /^[A-Za-z0-9._-]{20,1000}$/.test(key.trim());

export function posterUrl(path, size = "w342") {
  if (!path) return null;
  return `${TMDB_IMAGE}/${size}${path}`;
}

/** Minimal request queue: limited concurrency + spacing between requests. */
function createQueue({ concurrency = 3, spacingMs = 60 } = {}) {
  let active = 0;
  let last = 0;
  const waiting = [];
  const next = () => {
    if (active >= concurrency || waiting.length === 0) return;
    const job = waiting.shift();
    active++;
    const wait = Math.max(0, last + spacingMs - Date.now());
    last = Date.now() + wait;
    setTimeout(() => {
      job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          next();
        });
    }, wait);
  };
  return (run) =>
    new Promise((resolve, reject) => {
      waiting.push({ run, resolve, reject });
      next();
    });
}

export function createTmdbClient(key, { fetchImpl = (...a) => fetch(...a), queue = createQueue() } = {}) {
  const apiKey = (key || "").trim();

  async function request(path, params = {}, { signal } = {}) {
    if (!apiKey) throw new TmdbError("noKey");
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TmdbError("offline");
    const url = new URL(TMDB_API + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    const headers = { accept: "application/json" };
    if (isReadAccessToken(apiKey)) headers.Authorization = `Bearer ${apiKey}`;
    else url.searchParams.set("api_key", apiKey);

    return queue(async () => {
      let res;
      try {
        res = await fetchImpl(url.toString(), { headers, signal });
      } catch (e) {
        if (e && e.name === "AbortError") throw new TmdbError("aborted");
        throw new TmdbError("offline");
      }
      if (res.status === 401) throw new TmdbError("invalidKey", { status: 401 });
      if (res.status === 404) throw new TmdbError("notFound", { status: 404 });
      if (res.status === 429) {
        const retryAfter = Number(res.headers?.get?.("Retry-After")) || 2;
        throw new TmdbError("rateLimited", { status: 429, retryAfter });
      }
      if (!res.ok) throw new TmdbError("server", { status: res.status });
      try {
        return await res.json();
      } catch {
        throw new TmdbError("server", { status: res.status });
      }
    });
  }

  /** Retries once after a rate-limit response. */
  async function withRetry(fn) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof TmdbError && e.code === "rateLimited") {
        await new Promise((r) => setTimeout(r, Math.min(10, e.retryAfter || 2) * 1000));
        return fn();
      }
      throw e;
    }
  }

  const yearOf = (d) => (typeof d === "string" && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);
  const toResult = (r, type) => ({
    tmdbId: r.id,
    type, // "movie" | "tv"
    title: (type === "tv" ? r.name : r.title) || r.original_title || r.original_name || "",
    originalTitle: (type === "tv" ? r.original_name : r.original_title) || "",
    year: yearOf(type === "tv" ? r.first_air_date : r.release_date),
    posterPath: typeof r.poster_path === "string" ? r.poster_path : null,
    genreIds: Array.isArray(r.genre_ids) ? r.genre_ids.filter(Number.isInteger) : [],
    voteCount: Number.isFinite(r.vote_count) ? r.vote_count : 0,
  });

  return {
    hasKey: Boolean(apiKey),

    /** Checks whether the key works. */
    async validate({ signal } = {}) {
      await request("/configuration", {}, { signal });
      return true;
    },

    async searchMovies(title, { year, language = "en-US", signal } = {}) {
      const data = await withRetry(() =>
        request("/search/movie", { query: title, year: year || undefined, include_adult: "false", language }, { signal }),
      );
      return Array.isArray(data?.results) ? data.results.map((r) => toResult(r, "movie")) : [];
    },

    async searchTv(title, { year, language = "en-US", signal } = {}) {
      const data = await withRetry(() =>
        request("/search/tv", { query: title, first_air_date_year: year || undefined, include_adult: "false", language }, { signal }),
      );
      return Array.isArray(data?.results) ? data.results.map((r) => toResult(r, "tv")) : [];
    },

    /** Movies and TV series for the manual picker. type: "all" | "movie" | "tv" */
    async search(title, { year, type = "all", language, signal } = {}) {
      const [movies, tv] = await Promise.all([
        type === "tv" ? [] : this.searchMovies(title, { year, language, signal }),
        type === "movie" ? [] : this.searchTv(title, { year, language, signal }),
      ]);
      // Interleave by popularity so the likely match is near the top in both lists.
      return [...movies, ...tv].sort((a, b) => b.voteCount - a.voteCount);
    },

    /** Automatic matching: only returns a result when it is reliable. */
    async match(title, year, { language, signal } = {}) {
      return matchTitle(this, title, year, { language, signal });
    },

    /** Movie and TV genre names (TV has a few genres of its own). */
    async genres({ language = "en-US", signal } = {}) {
      const [movie, tv] = await Promise.all([
        withRetry(() => request("/genre/movie/list", { language }, { signal })),
        withRetry(() => request("/genre/tv/list", { language }, { signal })).catch(() => null),
      ]);
      const map = {};
      for (const g of [...(tv?.genres || []), ...(movie?.genres || [])]) if (Number.isInteger(g.id) && typeof g.name === "string") map[g.id] = g.name;
      return map;
    },
  };
}

const sameTitle = (r, title) => {
  const t = normalizeTitle(title);
  return normalizeTitle(r.title) === t || (r.originalTitle && normalizeTitle(r.originalTitle) === t);
};

/** One clearly best result? Several equally plausible ones are "unsure". */
function decide(candidates) {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const sorted = [...candidates].sort((a, b) => b.voteCount - a.voteCount);
  const [first, second] = sorted;
  if (first.voteCount >= 50 && first.voteCount >= second.voteCount * 5) return first;
  return null;
}

/**
 * Finds a reliable TMDB match for a title + year.
 *
 * 1. Movies with the same (or same original) title and the same year.
 * 2. TV series with the same title whose first season started that year.
 * 3. Movies with the same title released one year earlier or later
 *    (festival vs. cinema release), only if there is exactly one.
 *
 * Anything else — no year, several equally likely results, only similar
 * titles — is returned as "unsure" with the candidates, and nothing is
 * assigned automatically.
 *
 * @returns {Promise<{ status: "match", result } | { status: "unsure", candidates } | { status: "none" }>}
 */
export async function matchTitle(client, title, year, opts = {}) {
  const movies = await client.searchMovies(title, { ...opts, year: year || undefined });
  const titled = movies.filter((r) => sameTitle(r, title));
  if (!year) {
    const only = decide(titled);
    return only ? { status: "match", result: only } : titled.length || movies.length ? { status: "unsure", candidates: (titled.length ? titled : movies).slice(0, 8) } : { status: "none" };
  }
  const exact = titled.filter((r) => r.year === year);
  const movieHit = decide(exact);
  if (movieHit) return { status: "match", result: movieHit };
  if (exact.length > 1) return { status: "unsure", candidates: exact.slice(0, 8) };

  const tv = await client.searchTv(title, { ...opts, year });
  const tvExact = tv.filter((r) => sameTitle(r, title) && r.year === year);
  const tvHit = decide(tvExact);
  if (tvHit) return { status: "match", result: tvHit };
  if (tvExact.length > 1) return { status: "unsure", candidates: tvExact.slice(0, 8) };

  const anyYear = await client.searchMovies(title, opts);
  const near = anyYear.filter((r) => sameTitle(r, title) && r.year && Math.abs(r.year - year) === 1);
  if (near.length === 1) return { status: "match", result: near[0] };
  const candidates = [...titled, ...tvExact, ...anyYear.filter((r) => sameTitle(r, title)), ...movies, ...tv];
  const seen = new Set();
  const unique = candidates.filter((r) => {
    const k = `${r.type}:${r.tmdbId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return unique.length ? { status: "unsure", candidates: unique.slice(0, 8) } : { status: "none" };
}
