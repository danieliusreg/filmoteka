import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { loadData, saveData, loadSettings, saveSettings, loadTmdbKey, saveTmdbKey, clearAllData } from "../lib/storage/storage.js";
import { putPoster, getPoster, deletePoster, clearPosters, dataUrlToBlob, blobToDataUrl } from "../lib/storage/posters.js";
import { buildBackup } from "../lib/storage/backup.js";
import { createMovie, sanitizeMovie } from "../lib/movies.js";
import { computeRanking, createRankingState, recordChoice, undoChoice, addToRanking } from "../lib/ranking/engine.js";
import { createTmdbClient } from "../lib/api/tmdb.js";
import { makeT } from "../i18n/index.js";

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

let toastSeq = 0;

export function AppProvider({ children }) {
  // ── Initial load (once) ────────────────────────────────────────────────
  const initial = useRef(null);
  if (!initial.current) initial.current = loadData();

  const [movies, setMovies] = useState(initial.current.movies);
  const [ranking, setRanking] = useState(initial.current.ranking);
  const [settings, setSettings] = useState(loadSettings);
  const [tmdbKey, setTmdbKeyState] = useState(loadTmdbKey);
  const [uploads, setUploads] = useState({}); // movieId -> object URL
  const [toasts, setToasts] = useState([]);
  const [genreNames, setGenreNames] = useState({}); // lang -> { id: name }
  const [dialog, setDialog] = useState(null); // { type, props }

  const t = useMemo(() => makeT(settings.lang), [settings.lang]);

  const notify = useCallback((message, tone = "info") => {
    const id = ++toastSeq;
    setToasts((list) => [...list.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), tone === "error" ? 7000 : 4000);
  }, []);
  const dismissToast = useCallback((id) => setToasts((list) => list.filter((x) => x.id !== id)), []);

  // Startup warnings
  useEffect(() => {
    const tt = makeT(loadSettings().lang);
    for (const w of initial.current.warnings) notify(tt(`storage.${w}`), w === "migratedFromV2" ? "success" : "error");
  }, [notify]);

  // ── Persistence ────────────────────────────────────────────────────────
  const lastSaveError = useRef(null);
  useEffect(() => {
    const err = saveData({ movies, ranking });
    if (err && err !== lastSaveError.current) notify(t(`storage.save_${err}`), "error");
    lastSaveError.current = err;
  }, [movies, ranking]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    saveSettings(settings);
    document.documentElement.lang = settings.lang;
  }, [settings]);

  // Theme (with live "system" following)
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const theme = settings.theme === "system" ? (mq?.matches ? "light" : "dark") : settings.theme;
      root.dataset.theme = theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#F5F4F1" : "#0F0F11");
    };
    apply();
    mq?.addEventListener?.("change", apply);
    return () => mq?.removeEventListener?.("change", apply);
  }, [settings.theme]);

  const setSetting = useCallback((key, value) => setSettings((s) => ({ ...s, [key]: value })), []);

  // ── Uploaded posters (IndexedDB) ───────────────────────────────────────
  const uploadsRef = useRef(uploads);
  uploadsRef.current = uploads;
  const setUploadUrl = useCallback((id, blob) => {
    setUploads((u) => {
      if (u[id]) URL.revokeObjectURL(u[id]);
      const next = { ...u };
      if (blob) next[id] = URL.createObjectURL(blob);
      else delete next[id];
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Move legacy (v2) base64 uploads into IndexedDB
      for (const { id, dataUrl } of initial.current.legacyUploads) {
        try {
          await putPoster(id, await dataUrlToBlob(dataUrl));
        } catch {
          /* keep going */
        }
      }
      for (const m of initial.current.movies) {
        if (!m.hasUpload) continue;
        try {
          const blob = await getPoster(m.id);
          if (!cancelled && blob) setUploadUrl(m.id, blob);
        } catch {
          /* IndexedDB unavailable: fall back to other poster sources */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setUploadUrl]);

  const saveUpload = useCallback(
    async (id, blob) => {
      await putPoster(id, blob);
      setUploadUrl(id, blob);
    },
    [setUploadUrl],
  );
  const removeUpload = useCallback(
    async (id) => {
      try {
        await deletePoster(id);
      } catch {
        /* ignore */
      }
      setUploadUrl(id, null);
    },
    [setUploadUrl],
  );

  // ── Collection ─────────────────────────────────────────────────────────
  const movieMap = useMemo(() => new Map(movies.map((m) => [m.id, m])), [movies]);
  const isAlive = useCallback((id) => movieMap.has(id), [movieMap]);

  const addMovie = useCallback((data) => {
    const m = createMovie(data);
    if (!m) return null;
    setMovies((list) => [...list, m]);
    return m;
  }, []);

  const updateMovie = useCallback((id, patch) => {
    setMovies((list) => list.map((m) => (m.id === id ? sanitizeMovie({ ...m, ...patch, id }) || m : m)));
  }, []);

  const deleteMovie = useCallback(
    (id) => {
      setMovies((list) => list.filter((m) => m.id !== id));
      if (uploadsRef.current[id]) removeUpload(id);
    },
    [removeUpload],
  );

  /** entries: parsed CSV rows; mode: "add" | "replace" */
  const importEntries = useCallback(
    (entries, mode) => {
      const created = entries.map((e) => createMovie(e)).filter(Boolean);
      if (mode === "replace") {
        Object.keys(uploadsRef.current).forEach((id) => removeUpload(id));
        setMovies(created);
        setRanking(null);
      } else {
        setMovies((list) => [...list, ...created]);
      }
      return created;
    },
    [removeUpload],
  );

  // ── Ranking ────────────────────────────────────────────────────────────
  const rank = useMemo(() => computeRanking(ranking, isAlive), [ranking, isAlive]);
  const rankingStatus = !ranking ? "none" : rank.done ? "done" : "inProgress";
  const unranked = useMemo(() => (ranking ? movies.filter((m) => !rank.rankedIds.has(m.id)) : movies), [movies, ranking, rank]);
  const positions = useMemo(() => {
    const map = new Map();
    if (rank.done && ranking) rank.result.forEach((id, i) => map.set(id, i + 1));
    return map;
  }, [rank, ranking]);

  const startRanking = useCallback(() => setRanking(createRankingState(movies.map((m) => m.id))), [movies]);
  const choose = useCallback((winner, loser) => setRanking((s) => (s ? recordChoice(s, winner, loser, isAlive) : s)), [isAlive]);
  const undo = useCallback(() => setRanking((s) => (s ? undoChoice(s, isAlive) : s)), [isAlive]);
  const resetRanking = useCallback(() => setRanking(null), []);
  const rankNewMovies = useCallback(() => setRanking((s) => (s ? addToRanking(s, unranked.map((m) => m.id)) : s)), [unranked]);

  // ── TMDB ───────────────────────────────────────────────────────────────
  const tmdb = useMemo(() => (tmdbKey ? createTmdbClient(tmdbKey) : null), [tmdbKey]);
  const tmdbLang = settings.lang === "lt" ? "lt-LT" : "en-US";
  const setTmdbKey = useCallback((key) => {
    saveTmdbKey(key);
    setTmdbKeyState(key ? key.trim() : "");
  }, []);

  const needGenres = movies.some((m) => m.genreIds?.length);
  useEffect(() => {
    if (!tmdb || !needGenres || genreNames[tmdbLang]) return;
    tmdb
      .genres({ language: tmdbLang })
      .then((map) => setGenreNames((g) => ({ ...g, [tmdbLang]: map })))
      .catch(() => {});
  }, [tmdb, tmdbLang, needGenres, genreNames]);
  const genreName = useCallback((id) => genreNames[tmdbLang]?.[id] || genreNames["en-US"]?.[id] || null, [genreNames, tmdbLang]);

  // ── Backup / reset ─────────────────────────────────────────────────────
  const exportBackup = useCallback(async () => {
    const posters = {};
    for (const m of movies) {
      if (!m.hasUpload) continue;
      try {
        const blob = await getPoster(m.id);
        if (blob) posters[m.id] = await blobToDataUrl(blob);
      } catch {
        /* skip */
      }
    }
    return buildBackup({ movies, ranking, settings, posters });
  }, [movies, ranking, settings]);

  const restoreBackup = useCallback(
    async (parsed) => {
      try {
        await clearPosters();
      } catch {
        /* ignore */
      }
      Object.keys(uploadsRef.current).forEach((id) => setUploadUrl(id, null));
      const restoredMovies = parsed.movies.map((m) => ({ ...m }));
      for (const [id, url] of Object.entries(parsed.posters)) {
        try {
          const blob = await dataUrlToBlob(url);
          await putPoster(id, blob);
          setUploadUrl(id, blob);
        } catch {
          const m = restoredMovies.find((x) => x.id === id);
          if (m) m.hasUpload = false;
        }
      }
      setMovies(restoredMovies);
      setRanking(parsed.ranking);
      setSettings((s) => ({ ...s, theme: parsed.settings.theme, lang: parsed.settings.lang }));
    },
    [setUploadUrl],
  );

  const deleteEverything = useCallback(async () => {
    clearAllData();
    try {
      await clearPosters();
    } catch {
      /* ignore */
    }
    Object.keys(uploadsRef.current).forEach((id) => setUploadUrl(id, null));
    setMovies([]);
    setRanking(null);
    setTmdbKeyState("");
    setSettings((s) => ({ ...s, theme: "system", lang: "en" }));
  }, [setUploadUrl]);

  const value = {
    t,
    settings,
    setSetting,
    notify,
    toasts,
    dismissToast,
    movies,
    movieMap,
    isAlive,
    addMovie,
    updateMovie,
    deleteMovie,
    importEntries,
    uploads,
    saveUpload,
    removeUpload,
    ranking,
    rank,
    rankingStatus,
    unranked,
    positions,
    startRanking,
    choose,
    undo,
    resetRanking,
    rankNewMovies,
    tmdb,
    tmdbKey,
    setTmdbKey,
    tmdbLang,
    genreName,
    exportBackup,
    restoreBackup,
    deleteEverything,
    dialog,
    openDialog: (type, props = {}) => setDialog({ type, props }),
    closeDialog: () => setDialog(null),
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
