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

  const toResult = (r) => ({
    tmdbId: r.id,
    title: r.title || r.original_title || "",
    originalTitle: r.original_title || "",
    year: r.release_date && /^\d{4}/.test(r.release_date) ? Number(r.release_date.slice(0, 4)) : null,
    posterPath: typeof r.poster_path === "string" ? r.poster_path : null,
    genreIds: Array.isArray(r.genre_ids) ? r.genre_ids.filter(Number.isInteger) : [],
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
      return Array.isArray(data?.results) ? data.results.map(toResult) : [];
    },

    /** Best match for an imported title: exact year match first, then the first result. */
    async findBestMatch(title, year, opts = {}) {
      let results = await this.searchMovies(title, { ...opts, year });
      if (results.length === 0 && year) results = await this.searchMovies(title, opts);
      if (results.length === 0) return null;
      return (year && results.find((r) => r.year === year)) || results[0];
    },

    async genres({ language = "en-US", signal } = {}) {
      const data = await withRetry(() => request("/genre/movie/list", { language }, { signal }));
      const map = {};
      for (const g of data?.genres || []) if (Number.isInteger(g.id) && typeof g.name === "string") map[g.id] = g.name;
      return map;
    },
  };
}
