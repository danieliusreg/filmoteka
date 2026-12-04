import { useState, useEffect, useRef, useCallback } from "react";

// ─── Merge-sort based comparison engine ────────────────────────────────────
function buildSortState(ids) {
  if (ids.length <= 1) return { done: true, sorted: ids, pairs: [], pairIndex: 0, mergeState: null };
  const pairs = [];
  const sorted = mergeSort(ids, pairs);
  return { done: pairs.length === 0, sorted, pairs, pairIndex: 0, mergeState: null };
}

function mergeSort(arr) {
  if (arr.length <= 1) return { arr, comparisons: [] };
  const mid = Math.floor(arr.length / 2);
  const left = mergeSort(arr.slice(0, mid));
  const right = mergeSort(arr.slice(mid));
  return { left, right, arr };
}

// Iterative merge-sort comparator state machine
function initRanker(ids) {
  if (ids.length <= 1) return { done: true, result: ids, stack: [], pending: null };
  return buildRankerState(ids);
}

function buildRankerState(ids) {
  // We'll do a bottom-up merge sort with explicit comparison steps
  const n = ids.length;
  const segments = ids.map((id) => [id]);
  return { done: false, segments, result: null, pending: null, decisions: [] };
}

// ─── Merge engine ────────────────────────────────────────────────────────
class MergeSorter {
  constructor(items) {
    this.items = [...items];
    this.size = 1;
    this.n = items.length;
    this.result = null;
    this.comparisons = [];
    this._buildQueue();
  }

  _buildQueue() {
    this.queue = [];
    let segs = this.items.map((x) => [x]);
    while (segs.length > 1) {
      const next = [];
      for (let i = 0; i < segs.length; i += 2) {
        if (i + 1 < segs.length) {
          const merged = this._planMerge(segs[i], segs[i + 1]);
          next.push(merged.result);
          this.queue.push(...merged.steps);
        } else {
          next.push(segs[i]);
        }
      }
      segs = next;
    }
    this.finalOrder = segs[0] || [];
    this.qIdx = 0;
  }

  _planMerge(a, b) {
    const steps = [];
    const result = [];
    let i = 0, j = 0;
    // placeholders
    while (i < a.length || j < b.length) {
      if (i >= a.length) { result.push(b[j++]); }
      else if (j >= b.length) { result.push(a[i++]); }
      else {
        steps.push({ left: a[i], right: b[j], resultRef: result, ai: i, bi: j, aArr: a, bArr: b });
        result.push(null); // placeholder
        i++; j++;
      }
    }
    return { steps, result };
  }

  total() { return this.queue.length; }
  done() { return this.qIdx >= this.queue.length; }
  current() { return this.queue[this.qIdx] || null; }
  decide(winner) {
    const step = this.queue[this.qIdx];
    if (!step) return;
    step.winner = winner;
    this.qIdx++;
  }
  buildResult() {
    // Replay decisions to build final order
    const decisions = {};
    this.queue.forEach((s) => {
      if (s.winner) decisions[`${s.left}|${s.right}`] = s.winner;
    });

    // Re-run merge sort using decisions
    let segs = this.items.map((x) => [x]);
    while (segs.length > 1) {
      const next = [];
      for (let i = 0; i < segs.length; i += 2) {
        if (i + 1 < segs.length) {
          next.push(this._mergeWithDecisions(segs[i], segs[i + 1], decisions));
        } else { next.push(segs[i]); }
      }
      segs = next;
    }
    return segs[0] || [];
  }

  _mergeWithDecisions(a, b, decisions) {
    const result = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      const key = `${a[i]}|${b[j]}`;
      const keyR = `${b[j]}|${a[i]}`;
      const winner = decisions[key] || decisions[keyR];
      if (winner === a[i]) { result.push(a[i++]); }
      else if (winner === b[j]) { result.push(b[j++]); }
      else { result.push(a[i++]); } // fallback
    }
    while (i < a.length) result.push(a[i++]);
    while (j < b.length) result.push(b[j++]);
    return result;
  }
}

// ─── CSV Parser for Letterboxd ────────────────────────────────────────────
function parseLetterboxdCSV(text) {
  const lines = text.trim().split("\n");
  const headers = lines[0].split(",").map((h) => h.trim().replace(/"/g, ""));
  const nameIdx = headers.findIndex((h) => h.toLowerCase() === "name");
  const yearIdx = headers.findIndex((h) => h.toLowerCase() === "year");
  if (nameIdx === -1) return null;
  const movies = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const name = cols[nameIdx]?.replace(/"/g, "").trim();
    const year = yearIdx >= 0 ? cols[yearIdx]?.replace(/"/g, "").trim() : "";
    if (name) movies.push({ title: name, year });
  }
  return movies;
}

function parseCSVLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') { inQuotes = !inQuotes; }
    else if (line[i] === "," && !inQuotes) { result.push(current); current = ""; }
    else { current += line[i]; }
  }
  result.push(current);
  return result;
}

// ─── OMDB poster fetcher ────────────────────────────────────────────────
async function fetchPoster(title, year) {
  try {
    const key = import.meta.env.VITE_OMDB_API_KEY;
    if (!key) return null;
    const q = encodeURIComponent(title);
    const y = year ? `&y=${year}` : "";
    const res = await fetch(`https://www.omdbapi.com/?t=${q}${y}&apikey=${encodeURIComponent(key)}`);
    const data = await res.json();
    if (data.Poster && data.Poster !== "N/A") return data.Poster;
  } catch {}
  return null;
}

// ─── LS helpers ───────────────────────────────────────────────────────────
const LS_MOVIES = "filmoteka_movies_v2";
const LS_RANK = "filmoteka_rank_v2";

function loadMovies() {
  try { return JSON.parse(localStorage.getItem(LS_MOVIES)) || []; } catch { return []; }
}
function saveMovies(m) { localStorage.setItem(LS_MOVIES, JSON.stringify(m)); }
function loadRank() {
  try { return JSON.parse(localStorage.getItem(LS_RANK)) || null; } catch { return null; }
}
function saveRank(r) { localStorage.setItem(LS_RANK, JSON.stringify(r)); }

// ─── Main App ─────────────────────────────────────────────────────────────
export default function App() {
  const [movies, setMovies] = useState(loadMovies);
  const [view, setView] = useState("list"); // list | rank | result
  const [sorter, setSorter] = useState(null);
  const [rankResult, setRankResult] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editId, setEditId] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [choiceAnim, setChoiceAnim] = useState(null); // "left"|"right"

  const savedRank = loadRank();

  useEffect(() => { saveMovies(movies); }, [movies]);

  const addMovie = useCallback((movie) => {
    setMovies((prev) => [...prev, { ...movie, id: Date.now() + Math.random() }]);
  }, []);

  const updateMovie = useCallback((id, data) => {
    setMovies((prev) => prev.map((m) => (m.id === id ? { ...m, ...data } : m)));
  }, []);

  const deleteMovie = useCallback((id) => {
    setMovies((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const startRanking = () => {
    const ids = movies.map((m) => m.id);
    const s = new MergeSorter(ids);
    setSorter(s);
    saveRank(null);
    setView("rank");
  };

  const handleChoice = (winnerId) => {
    if (!sorter || sorter.done()) return;
    setChoiceAnim(sorter.current().left === winnerId ? "left" : "right");
    setTimeout(() => {
      sorter.decide(winnerId);
      if (sorter.done()) {
        const result = sorter.buildResult();
        saveRank(result);
        setRankResult(result);
        setView("result");
      }
      setSorter((s) => ({ ...s })); // force re-render
      setChoiceAnim(null);
    }, 350);
  };

  const resetRank = () => {
    setSorter(null);
    saveRank(null);
    setRankResult(null);
    setView("list");
  };

  const clearAll = () => {
    setMovies([]);
    resetRank();
    setConfirmClear(false);
  };

  const movieMap = Object.fromEntries(movies.map((m) => [m.id, m]));
  const current = sorter && !sorter.done() ? sorter.current() : null;
  const leftMovie = current ? movieMap[current.left] : null;
  const rightMovie = current ? movieMap[current.right] : null;
  const progress = sorter ? { done: sorter.qIdx, total: sorter.total() } : null;

  return (
    <div style={styles.root}>
      <Grain />
      <Header
        view={view}
        setView={setView}
        movies={movies}
        onStartRank={startRanking}
        onReset={resetRank}
        onAdd={() => setShowAdd(true)}
        onImport={() => setShowImport(true)}
        onClear={() => setConfirmClear(true)}
        savedRank={savedRank}
        onShowResult={() => { setRankResult(savedRank); setView("result"); }}
      />

      {view === "list" && (
        <MovieGrid
          movies={movies}
          onDelete={deleteMovie}
          onEdit={(id) => setEditId(id)}
        />
      )}

      {view === "rank" && sorter && !sorter.done() && leftMovie && rightMovie && (
        <RankView
          left={leftMovie}
          right={rightMovie}
          onChoose={handleChoice}
          progress={progress}
          choiceAnim={choiceAnim}
        />
      )}

      {view === "result" && rankResult && (
        <ResultView
          ids={rankResult}
          movieMap={movieMap}
          onReset={resetRank}
        />
      )}

      {showAdd && (
        <Modal onClose={() => setShowAdd(false)}>
          <AddEditForm
            onSave={(m) => { addMovie(m); setShowAdd(false); }}
            onCancel={() => setShowAdd(false)}
          />
        </Modal>
      )}

      {editId && (
        <Modal onClose={() => setEditId(null)}>
          <AddEditForm
            initial={movieMap[editId]}
            onSave={(m) => { updateMovie(editId, m); setEditId(null); }}
            onCancel={() => setEditId(null)}
          />
        </Modal>
      )}

      {showImport && (
        <Modal onClose={() => setShowImport(false)}>
          <ImportForm
            onImport={async (csvText) => {
              setImporting(true);
              setImportMsg("Importuojama...");
              const parsed = parseLetterboxdCSV(csvText);
              if (!parsed) { setImportMsg("Nepavyko nuskaityti CSV."); setImporting(false); return; }
              setImportMsg(`Randami posteriai (${parsed.length} filmai)...`);
              const newMovies = [];
              for (let i = 0; i < parsed.length; i++) {
                const { title, year } = parsed[i];
                setImportMsg(`${i + 1}/${parsed.length}: ${title}`);
                const poster = await fetchPoster(title, year);
                newMovies.push({ id: Date.now() + Math.random() + i, title, poster: poster || null, year });
              }
              setMovies((prev) => {
                const existing = new Set(prev.map((m) => m.title.toLowerCase()));
                const fresh = newMovies.filter((m) => !existing.has(m.title.toLowerCase()));
                return [...prev, ...fresh];
              });
              setImportMsg(`✓ Importuota ${newMovies.length} filmų!`);
              setImporting(false);
              setTimeout(() => { setShowImport(false); setImportMsg(""); }, 1500);
            }}
            importing={importing}
            importMsg={importMsg}
            onCancel={() => setShowImport(false)}
          />
        </Modal>
      )}

      {confirmClear && (
        <Modal onClose={() => setConfirmClear(false)}>
          <div style={styles.confirm}>
            <h3 style={styles.confirmTitle}>Išvalyti visą sąrašą?</h3>
            <p style={styles.confirmSub}>Visi filmai ir rikiavimo duomenys bus ištrinti.</p>
            <div style={styles.confirmBtns}>
              <button style={styles.btnDanger} onClick={clearAll}>Išvalyti</button>
              <button style={styles.btnSecondary} onClick={() => setConfirmClear(false)}>Atšaukti</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ─── Grain overlay ────────────────────────────────────────────────────────
function Grain() {
  return (
    <div style={{
      position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
      backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E")`,
      backgroundRepeat: "repeat", opacity: 0.4,
    }} />
  );
}

// ─── Header ───────────────────────────────────────────────────────────────
function Header({ view, setView, movies, onStartRank, onReset, onAdd, onImport, onClear, savedRank, onShowResult }) {
  return (
    <header style={styles.header}>
      <div style={styles.headerInner}>
        <div style={styles.logo} onClick={() => setView("list")}>
          <span style={styles.logoMark}>◈</span>
          <span style={styles.logoText}>FILMOTEKA</span>
        </div>
        <nav style={styles.nav}>
          <button style={view === "list" ? styles.navBtnActive : styles.navBtn} onClick={() => setView("list")}>
            Sąrašas <span style={styles.count}>{movies.length}</span>
          </button>
          {savedRank && (
            <button style={view === "result" ? styles.navBtnActive : styles.navBtn} onClick={onShowResult}>
              Reitingas
            </button>
          )}
        </nav>
        <div style={styles.actions}>
          {view === "list" && movies.length >= 2 && (
            <button style={styles.btnPrimary} onClick={onStartRank}>
              ⇅ Rikiuoti
            </button>
          )}
          <button style={styles.btnSecondary} onClick={onAdd}>+ Filmas</button>
          <button style={styles.btnGhost} onClick={onImport} title="Importuoti iš Letterboxd CSV">
            ↑ CSV
          </button>
          <button style={styles.btnGhost} onClick={onClear} title="Išvalyti viską">⊘</button>
        </div>
      </div>
    </header>
  );
}

// ─── Movie Grid ───────────────────────────────────────────────────────────
function MovieGrid({ movies, onDelete, onEdit }) {
  if (movies.length === 0) {
    return (
      <div style={styles.empty}>
        <div style={styles.emptyIcon}>🎬</div>
        <p style={styles.emptyTitle}>Sąrašas tuščias</p>
        <p style={styles.emptySub}>Pridėk filmų arba importuok iš Letterboxd CSV</p>
      </div>
    );
  }
  return (
    <div style={styles.grid}>
      {movies.map((m) => (
        <MovieCard key={m.id} movie={m} onDelete={onDelete} onEdit={onEdit} />
      ))}
    </div>
  );
}

function MovieCard({ movie, onDelete, onEdit }) {
  const [hov, setHov] = useState(false);
  return (
    <div
      style={{ ...styles.card, ...(hov ? styles.cardHov : {}) }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
    >
      <div style={styles.posterWrap}>
        {movie.poster
          ? <img src={movie.poster} alt={movie.title} style={styles.poster} loading="lazy" />
          : <div style={styles.posterFallback}><span style={styles.posterIcon}>🎞</span></div>
        }
        <div style={{ ...styles.cardOverlay, opacity: hov ? 1 : 0 }}>
          <button style={styles.overlayBtn} onClick={() => onEdit(movie.id)}>✎</button>
          <button style={{ ...styles.overlayBtn, color: "#ff5a5a" }} onClick={() => onDelete(movie.id)}>✕</button>
        </div>
      </div>
      <div style={styles.cardInfo}>
        <span style={styles.cardTitle}>{movie.title}</span>
        {movie.year && <span style={styles.cardYear}>{movie.year}</span>}
      </div>
    </div>
  );
}

// ─── Rank View ────────────────────────────────────────────────────────────
function RankView({ left, right, onChoose, progress, choiceAnim }) {
  return (
    <div style={styles.rankRoot}>
      <div style={styles.rankHeader}>
        <h2 style={styles.rankTitle}>Kuris filmas geresnis?</h2>
        {progress && (
          <div style={styles.progressWrap}>
            <div style={styles.progressBar}>
              <div style={{ ...styles.progressFill, width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <span style={styles.progressText}>{progress.done} / {progress.total}</span>
          </div>
        )}
      </div>
      <div style={styles.duel}>
        <FilmChoice
          movie={left}
          onChoose={() => onChoose(left.id)}
          highlight={choiceAnim === "left"}
          dim={choiceAnim === "right"}
        />
        <div style={styles.vs}>VS</div>
        <FilmChoice
          movie={right}
          onChoose={() => onChoose(right.id)}
          highlight={choiceAnim === "right"}
          dim={choiceAnim === "left"}
        />
      </div>
    </div>
  );
}

function FilmChoice({ movie, onChoose, highlight, dim }) {
  const [hov, setHov] = useState(false);
  return (
    <div
      style={{
        ...styles.choice,
        ...(hov ? styles.choiceHov : {}),
        ...(highlight ? styles.choiceWin : {}),
        ...(dim ? styles.choiceDim : {}),
        transition: "all 0.3s ease",
      }}
      onClick={onChoose}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
    >
      <div style={styles.choicePosterWrap}>
        {movie.poster
          ? <img src={movie.poster} alt={movie.title} style={styles.choicePoster} />
          : <div style={styles.choiceFallback}><span style={{ fontSize: 48 }}>🎞</span></div>
        }
      </div>
      <div style={styles.choiceTitle}>{movie.title}</div>
    </div>
  );
}

// ─── Result View ──────────────────────────────────────────────────────────
function ResultView({ ids, movieMap, onReset }) {
  return (
    <div style={styles.resultRoot}>
      <div style={styles.resultHeader}>
        <h2 style={styles.rankTitle}>Galutinis reitingas</h2>
        <button style={styles.btnSecondary} onClick={onReset}>↺ Rikiuoti iš naujo</button>
      </div>
      <div style={styles.resultList}>
        {ids.map((id, i) => {
          const m = movieMap[id];
          if (!m) return null;
          const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null;
          return (
            <div key={id} style={{ ...styles.resultItem, ...(i < 3 ? styles.resultTop : {}) }}>
              <span style={styles.resultRank}>{medal || `#${i + 1}`}</span>
              {m.poster
                ? <img src={m.poster} alt={m.title} style={styles.resultPoster} />
                : <div style={styles.resultFallback}>🎞</div>
              }
              <span style={styles.resultTitle}>{m.title}</span>
              {m.year && <span style={styles.resultYear}>{m.year}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Add/Edit Form ────────────────────────────────────────────────────────
function AddEditForm({ initial, onSave, onCancel }) {
  const [title, setTitle] = useState(initial?.title || "");
  const [poster, setPoster] = useState(initial?.poster || "");
  const [year, setYear] = useState(initial?.year || "");
  const [posterPreview, setPosterPreview] = useState(initial?.poster || "");
  const [fetching, setFetching] = useState(false);
  const fileRef = useRef();

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => { setPoster(ev.target.result); setPosterPreview(ev.target.result); };
    reader.readAsDataURL(file);
  };

  const handleFetchPoster = async () => {
    if (!title) return;
    setFetching(true);
    const url = await fetchPoster(title, year);
    if (url) { setPoster(url); setPosterPreview(url); }
    else { alert("Posterio nerasta. Įkelk rankiniu būdu."); }
    setFetching(false);
  };

  const handleSave = () => {
    if (!title.trim()) return;
    onSave({ title: title.trim(), poster: poster || null, year: year || "" });
  };

  return (
    <div style={styles.form}>
      <h3 style={styles.formTitle}>{initial ? "Redaguoti filmą" : "Pridėti filmą"}</h3>
      <div style={styles.posterEditWrap}>
        {posterPreview
          ? <img src={posterPreview} alt="" style={styles.posterEdit} />
          : <div style={styles.posterEditEmpty}>🎞</div>
        }
      </div>
      <input
        style={styles.input}
        placeholder="Filmo pavadinimas *"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        style={styles.input}
        placeholder="Metai (pvz. 2023)"
        value={year}
        onChange={(e) => setYear(e.target.value)}
      />
      <input
        style={styles.input}
        placeholder="Posterio URL (nebūtina)"
        value={poster}
        onChange={(e) => { setPoster(e.target.value); setPosterPreview(e.target.value); }}
      />
      <div style={styles.formRow}>
        <button style={styles.btnGhost} onClick={() => fileRef.current.click()}>📁 Įkelti nuotrauką</button>
        <button style={styles.btnGhost} onClick={handleFetchPoster} disabled={fetching}>
          {fetching ? "Ieškoma..." : "🔍 Rasti posterį"}
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={handleFile} />
      <div style={styles.formRow}>
        <button style={styles.btnPrimary} onClick={handleSave}>Išsaugoti</button>
        <button style={styles.btnSecondary} onClick={onCancel}>Atšaukti</button>
      </div>
    </div>
  );
}

// ─── Import Form ──────────────────────────────────────────────────────────
function ImportForm({ onImport, importing, importMsg, onCancel }) {
  const [csvText, setCsvText] = useState("");
  const fileRef = useRef();

  const handleFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setCsvText(ev.target.result);
    reader.readAsText(file);
  };

  return (
    <div style={styles.form}>
      <h3 style={styles.formTitle}>Importuoti iš Letterboxd</h3>
      <div style={{ ...styles.infoBox }}>
        <p style={{ margin: "0 0 8px", color: "#c8b89a", fontWeight: 600 }}>Kaip eksportuoti iš Letterboxd?</p>
        <ol style={{ margin: 0, paddingLeft: 20, color: "#8a8070", fontSize: 13, lineHeight: 1.7 }}>
          <li>Eik į <strong style={{ color: "#c8b89a" }}>letterboxd.com</strong> → Settings</li>
          <li>Spusk <strong style={{ color: "#c8b89a" }}>Import & Export</strong></li>
          <li>Spusk <strong style={{ color: "#c8b89a" }}>Export Your Data</strong></li>
          <li>Atsiųsk ZIP ir išarchyvuok</li>
          <li>Pasirink failą <strong style={{ color: "#c8b89a" }}>watched.csv</strong> arba <strong style={{ color: "#c8b89a" }}>diary.csv</strong></li>
        </ol>
      </div>
      <button style={styles.btnSecondary} onClick={() => fileRef.current.click()}>
        📁 Pasirinkti CSV failą
      </button>
      <input ref={fileRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={handleFile} />
      {csvText && (
        <p style={{ color: "#6dbb7a", fontSize: 13, margin: "8px 0 0" }}>
          ✓ Failas įkeltas – {csvText.split("\n").length - 1} eilučių
        </p>
      )}
      {importMsg && <p style={{ color: "#c8b89a", fontSize: 13, margin: "8px 0 0" }}>{importMsg}</p>}
      <div style={styles.formRow}>
        <button style={styles.btnPrimary} onClick={() => csvText && onImport(csvText)} disabled={importing || !csvText}>
          {importing ? "Importuojama..." : "Importuoti"}
        </button>
        <button style={styles.btnSecondary} onClick={onCancel}>Atšaukti</button>
      </div>
    </div>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────
function Modal({ children, onClose }) {
  return (
    <div style={styles.backdrop} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────
const C = {
  bg: "#0d0c0b",
  surface: "#161412",
  card: "#1c1916",
  border: "#2a2520",
  accent: "#e8b86d",
  accentDim: "#a07840",
  text: "#e8e0d4",
  sub: "#6e6458",
  danger: "#c04040",
};

const styles = {
  root: {
    minHeight: "100vh",
    background: C.bg,
    color: C.text,
    fontFamily: "'Crimson Pro', 'Georgia', serif",
    position: "relative",
  },
  header: {
    borderBottom: `1px solid ${C.border}`,
    background: "rgba(13,12,11,0.92)",
    backdropFilter: "blur(12px)",
    position: "sticky",
    top: 0,
    zIndex: 100,
  },
  headerInner: {
    maxWidth: 1200,
    margin: "0 auto",
    padding: "14px 24px",
    display: "flex",
    alignItems: "center",
    gap: 24,
    flexWrap: "wrap",
  },
  logo: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    cursor: "pointer",
    textDecoration: "none",
  },
  logoMark: {
    fontSize: 22,
    color: C.accent,
    letterSpacing: -1,
  },
  logoText: {
    fontSize: 16,
    fontFamily: "'Courier New', monospace",
    letterSpacing: 6,
    color: C.text,
    fontWeight: 400,
  },
  nav: {
    display: "flex",
    gap: 4,
    flex: 1,
  },
  navBtn: {
    background: "none",
    border: "none",
    color: C.sub,
    cursor: "pointer",
    fontSize: 14,
    padding: "6px 14px",
    borderRadius: 4,
    fontFamily: "inherit",
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  navBtnActive: {
    background: "none",
    border: "none",
    color: C.text,
    cursor: "pointer",
    fontSize: 14,
    padding: "6px 14px",
    borderRadius: 4,
    fontFamily: "inherit",
    display: "flex",
    alignItems: "center",
    gap: 6,
    borderBottom: `2px solid ${C.accent}`,
  },
  count: {
    background: C.border,
    color: C.sub,
    borderRadius: 10,
    padding: "1px 6px",
    fontSize: 11,
  },
  actions: {
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  btnPrimary: {
    background: C.accent,
    color: "#0d0c0b",
    border: "none",
    borderRadius: 4,
    padding: "8px 18px",
    fontFamily: "'Courier New', monospace",
    fontSize: 13,
    cursor: "pointer",
    fontWeight: 700,
    letterSpacing: 1,
    transition: "opacity 0.15s",
  },
  btnSecondary: {
    background: "none",
    color: C.text,
    border: `1px solid ${C.border}`,
    borderRadius: 4,
    padding: "7px 16px",
    fontFamily: "inherit",
    fontSize: 14,
    cursor: "pointer",
    transition: "border-color 0.15s",
  },
  btnGhost: {
    background: "none",
    color: C.sub,
    border: `1px solid ${C.border}`,
    borderRadius: 4,
    padding: "7px 14px",
    fontFamily: "inherit",
    fontSize: 13,
    cursor: "pointer",
  },
  btnDanger: {
    background: C.danger,
    color: "#fff",
    border: "none",
    borderRadius: 4,
    padding: "8px 18px",
    fontFamily: "inherit",
    fontSize: 14,
    cursor: "pointer",
  },
  grid: {
    maxWidth: 1200,
    margin: "0 auto",
    padding: "32px 24px",
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
    gap: 20,
  },
  card: {
    background: C.card,
    borderRadius: 6,
    overflow: "hidden",
    border: `1px solid ${C.border}`,
    cursor: "pointer",
    transition: "transform 0.2s, border-color 0.2s",
  },
  cardHov: {
    transform: "translateY(-4px)",
    borderColor: C.accentDim,
  },
  posterWrap: {
    position: "relative",
    aspectRatio: "2/3",
    overflow: "hidden",
    background: "#111",
  },
  poster: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  posterFallback: {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#1a1714",
  },
  posterIcon: { fontSize: 40, opacity: 0.3 },
  cardOverlay: {
    position: "absolute",
    inset: 0,
    background: "rgba(0,0,0,0.7)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    transition: "opacity 0.2s",
  },
  overlayBtn: {
    background: "rgba(255,255,255,0.1)",
    border: "1px solid rgba(255,255,255,0.2)",
    borderRadius: 4,
    padding: "8px 12px",
    color: "#fff",
    fontSize: 18,
    cursor: "pointer",
  },
  cardInfo: {
    padding: "10px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  cardTitle: {
    fontSize: 13,
    color: C.text,
    lineHeight: 1.3,
    fontWeight: 400,
  },
  cardYear: {
    fontSize: 11,
    color: C.sub,
    fontFamily: "'Courier New', monospace",
  },
  empty: {
    textAlign: "center",
    padding: "120px 24px",
    color: C.sub,
  },
  emptyIcon: { fontSize: 56, marginBottom: 16, opacity: 0.3 },
  emptyTitle: { fontSize: 20, color: C.text, marginBottom: 8 },
  emptySub: { fontSize: 14 },
  rankRoot: {
    maxWidth: 1000,
    margin: "0 auto",
    padding: "48px 24px",
  },
  rankHeader: {
    textAlign: "center",
    marginBottom: 40,
  },
  rankTitle: {
    fontSize: 28,
    fontWeight: 300,
    letterSpacing: 2,
    color: C.text,
    margin: "0 0 20px",
  },
  progressWrap: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    justifyContent: "center",
  },
  progressBar: {
    width: 200,
    height: 3,
    background: C.border,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    background: C.accent,
    borderRadius: 2,
    transition: "width 0.3s ease",
  },
  progressText: {
    fontSize: 12,
    color: C.sub,
    fontFamily: "'Courier New', monospace",
  },
  duel: {
    display: "flex",
    gap: 32,
    alignItems: "stretch",
    justifyContent: "center",
    flexWrap: "wrap",
  },
  vs: {
    fontSize: 20,
    fontFamily: "'Courier New', monospace",
    color: C.sub,
    alignSelf: "center",
    flexShrink: 0,
    letterSpacing: 4,
  },
  choice: {
    flex: "0 1 280px",
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 8,
    overflow: "hidden",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
  },
  choiceHov: {
    borderColor: C.accent,
    transform: "scale(1.02)",
  },
  choiceWin: {
    borderColor: C.accent,
    boxShadow: `0 0 32px ${C.accent}44`,
    transform: "scale(1.04)",
  },
  choiceDim: {
    opacity: 0.3,
    transform: "scale(0.97)",
  },
  choicePosterWrap: {
    aspectRatio: "2/3",
    overflow: "hidden",
    background: "#111",
  },
  choicePoster: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  choiceFallback: {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#1a1714",
  },
  choiceTitle: {
    padding: "16px",
    fontSize: 16,
    textAlign: "center",
    color: C.text,
    lineHeight: 1.4,
  },
  resultRoot: {
    maxWidth: 700,
    margin: "0 auto",
    padding: "48px 24px",
  },
  resultHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 32,
    flexWrap: "wrap",
    gap: 12,
  },
  resultList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  resultItem: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    padding: "12px 16px",
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 6,
    transition: "background 0.15s",
  },
  resultTop: {
    borderColor: C.accentDim,
    background: "#1f1b14",
  },
  resultRank: {
    fontSize: 18,
    minWidth: 36,
    textAlign: "center",
    fontFamily: "'Courier New', monospace",
    color: C.accent,
  },
  resultPoster: {
    width: 36,
    height: 54,
    objectFit: "cover",
    borderRadius: 3,
    flexShrink: 0,
  },
  resultFallback: {
    width: 36,
    height: 54,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#1a1714",
    borderRadius: 3,
    fontSize: 18,
  },
  resultTitle: {
    fontSize: 16,
    flex: 1,
    color: C.text,
  },
  resultYear: {
    fontSize: 12,
    color: C.sub,
    fontFamily: "'Courier New', monospace",
  },
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.8)",
    backdropFilter: "blur(6px)",
    zIndex: 200,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modal: {
    background: C.surface,
    border: `1px solid ${C.border}`,
    borderRadius: 8,
    padding: 32,
    width: "100%",
    maxWidth: 440,
    maxHeight: "90vh",
    overflowY: "auto",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },
  formTitle: {
    fontSize: 20,
    fontWeight: 300,
    letterSpacing: 1,
    margin: 0,
    color: C.text,
  },
  posterEditWrap: {
    width: 120,
    aspectRatio: "2/3",
    margin: "0 auto",
    overflow: "hidden",
    borderRadius: 4,
    background: "#1a1714",
    border: `1px solid ${C.border}`,
  },
  posterEdit: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  posterEditEmpty: {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 36,
    opacity: 0.3,
  },
  input: {
    background: C.bg,
    border: `1px solid ${C.border}`,
    borderRadius: 4,
    padding: "10px 14px",
    color: C.text,
    fontSize: 14,
    fontFamily: "inherit",
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
  },
  formRow: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  infoBox: {
    background: "#171410",
    border: `1px solid ${C.border}`,
    borderRadius: 6,
    padding: "14px 16px",
    fontSize: 13,
  },
  confirm: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  confirmTitle: {
    fontSize: 20,
    fontWeight: 300,
    margin: 0,
    color: C.text,
  },
  confirmSub: {
    fontSize: 14,
    color: C.sub,
    margin: 0,
  },
  confirmBtns: {
    display: "flex",
    gap: 10,
  },
};
