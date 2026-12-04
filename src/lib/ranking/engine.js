/**
 * Interactive ranking algorithms driven by recorded answers.
 *
 * Every algorithm here is a pure function of (ids, answers). It replays the
 * algorithm, answering each comparison from the recorded answers. Comparisons
 * without an answer are collected into a "frontier": the questions that can be
 * asked right now. Independent parts of the algorithm keep running when one
 * part is blocked, so the frontier usually contains several questions — this
 * is what makes "skip" possible without guessing a winner.
 *
 * Because everything is derived from plain data:
 *   - progress can be saved and resumed after a reload,
 *   - undo = remove the last answer and replay,
 *   - a comparison is never asked twice, and answers are shared between modes.
 *
 * Deleted movies: recorded answers about a deleted movie are still used, so a
 * replay follows exactly the same path as before (a finished ranking stays
 * finished). If an unanswered comparison involves a deleted movie, the deleted
 * movie is dropped instead. Removing an item from a sorted list keeps it
 * sorted, so the result for the remaining movies stays correct.
 */

const SEP = "\u0000";
export const pairKey = (a, b) => (a < b ? `${a}${SEP}${b}` : `${b}${SEP}${a}`);

export function uniqueStrings(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (raw === null || raw === undefined) continue;
    const id = String(raw);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Map pairKey -> winner id. Later answers override earlier ones. */
export function makeLookup(answers) {
  const lookup = new Map();
  for (const d of answers || []) if (d && d.w !== undefined && d.l !== undefined && d.w !== d.l) lookup.set(pairKey(String(d.w), String(d.l)), String(d.w));
  return lookup;
}

/** true → a above b, false → b above a, null → unknown. Records used keys. */
function makeKnown(lookup, used) {
  return (a, b) => {
    const k = pairKey(a, b);
    const w = lookup.get(k);
    if (w === undefined) return null;
    used?.add(k);
    return w === a;
  };
}

const log2ceil = (n) => (n <= 1 ? 0 : Math.ceil(Math.log2(n)));
const log2floor = (n) => (n <= 1 ? 0 : Math.floor(Math.log2(n)));

/** Worst-case comparisons of a balanced top-down merge sort of n items. */
export function mergeSortMax(n) {
  if (n < 2) return 0;
  const k = log2ceil(n);
  return n * k - 2 ** k + 1;
}

/**
 * Sorts `base` with a balanced top-down merge sort, then places every id in
 * `inserts` with binary insertion.
 * @returns {{ done, list, frontier: [a,b][], min, max }}
 *   list is the final order (alive ids only) when done.
 */
export function sortWithAnswers(base, inserts, { lookup, isAlive = () => true, used } = {}) {
  const known = makeKnown(lookup || new Map(), used);
  const frontier = [];
  let min = 0;
  let max = 0;
  const aliveCount = (arr, from = 0) => {
    let c = 0;
    for (let i = from; i < arr.length; i++) if (isAlive(arr[i])) c++;
    return c;
  };
  const estimate = (ra, rb) => {
    if (ra === 0 || rb === 0) return;
    min += Math.min(ra, rb);
    max += ra + rb - 1;
  };

  // returns { list, blocked }
  const sort = (arr) => {
    if (arr.length <= 1) return { list: arr, blocked: false };
    const mid = arr.length >> 1;
    const L = sort(arr.slice(0, mid));
    const R = sort(arr.slice(mid));
    if (L.blocked || R.blocked) {
      // Cannot merge yet: estimate the merge from the sizes.
      estimate(aliveCount(L.list), aliveCount(R.list));
      return { list: L.list.concat(R.list), blocked: true };
    }
    const A = L.list;
    const B = R.list;
    const out = [];
    let p = 0;
    let q = 0;
    while (p < A.length && q < B.length) {
      const r = known(A[p], B[q]);
      if (r !== null) out.push(r ? A[p++] : B[q++]);
      else if (!isAlive(A[p])) p++;
      else if (!isAlive(B[q])) q++;
      else {
        frontier.push([A[p], B[q]]);
        estimate(aliveCount(A, p), aliveCount(B, q));
        return { list: A.concat(B), blocked: true };
      }
    }
    while (p < A.length) out.push(A[p++]);
    while (q < B.length) out.push(B[q++]);
    return { list: out, blocked: false };
  };

  const baseIds = uniqueStrings(base);
  const baseSet = new Set(baseIds);
  const insertIds = uniqueStrings(inserts).filter((id) => !baseSet.has(id));
  const sorted = sort(baseIds);

  if (sorted.blocked) {
    let n = aliveCount(sorted.list);
    for (const id of insertIds) {
      if (!isAlive(id)) continue;
      min += Math.max(1, log2floor(n + 1));
      max += Math.max(1, log2ceil(n + 1));
      n++;
    }
    return { done: false, list: null, frontier, min, max };
  }

  // Binary insertion. A blocked insert is deferred so the other inserts can
  // still progress (this keeps "skip" useful).
  const list = [...sorted.list];
  const deferred = [];
  for (const id of insertIds) {
    if (!isAlive(id)) continue;
    let lo = 0;
    let hi = list.length;
    let blockedPair = null;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const r = known(id, list[mid]);
      if (r === null) {
        if (!isAlive(list[mid])) {
          list.splice(mid, 1);
          hi--;
          continue;
        }
        blockedPair = [id, list[mid]];
        break;
      }
      if (r) hi = mid;
      else lo = mid + 1;
    }
    if (blockedPair) {
      frontier.push(blockedPair);
      deferred.push(aliveCount(list.slice(lo, hi)) + 1);
    } else {
      list.splice(lo, 0, id);
    }
  }
  if (frontier.length) {
    for (const span of deferred) {
      min += Math.max(1, log2floor(span));
      max += Math.max(1, log2ceil(span));
    }
    return { done: false, list: null, frontier, min, max };
  }
  return { done: true, list: list.filter(isAlive), frontier, min: 0, max: 0 };
}

/** Worst-case comparisons to find the top k of n with a knockout tournament. */
export function topKMax(n, k) {
  if (n < 2) return 0;
  const kk = Math.min(k, n);
  return n - 1 + (kk - 1) * log2ceil(n);
}

/**
 * Finds the best `k` items, in order, with a knockout tournament: the first
 * winner needs n−1 comparisons, every next place only re-plays the path of
 * the previous winner (≤ ⌈log2 n⌉ new comparisons).
 * @returns {{ done, top: string[], frontier, min, max }}
 */
export function topKWithAnswers(ids, k, { lookup, isAlive = () => true, used } = {}) {
  const known = makeKnown(lookup || new Map(), used);
  const leaves = uniqueStrings(ids);
  const build = (arr) => (arr.length === 1 ? arr[0] : { l: build(arr.slice(0, arr.length >> 1)), r: build(arr.slice(arr.length >> 1)) });
  const root = leaves.length ? build(leaves) : null;
  const aliveTotal = leaves.filter(isAlive).length;
  const target = Math.min(k, aliveTotal);
  const excluded = new Set();
  const top = [];

  // returns { id, blocked, n } where n = number of unresolved matches below
  const winner = (node, frontier) => {
    if (node === null) return { id: null, blocked: false, n: 0 };
    if (typeof node === "string") return { id: excluded.has(node) || !isAlive(node) ? null : node, blocked: false, n: 0 };
    const a = winner(node.l, frontier);
    const b = winner(node.r, frontier);
    if (a.blocked || b.blocked) return { id: null, blocked: true, n: a.n + b.n + 1 };
    if (a.id === null) return { id: b.id, blocked: false, n: 0 };
    if (b.id === null) return { id: a.id, blocked: false, n: 0 };
    const r = known(a.id, b.id);
    if (r === null) {
      frontier.push([a.id, b.id]);
      return { id: null, blocked: true, n: 1 };
    }
    return { id: r ? a.id : b.id, blocked: false, n: 0 };
  };

  while (top.length < target) {
    const frontier = [];
    const w = winner(root, frontier);
    if (w.blocked) {
      const rounds = target - top.length - 1;
      return { done: false, top, frontier, min: w.n + rounds, max: w.n + rounds * log2ceil(aliveTotal) };
    }
    if (w.id === null) break;
    top.push(w.id);
    excluded.add(w.id);
  }
  return { done: true, top, frontier: [], min: 0, max: 0 };
}

/**
 * Chooses the question to show from the frontier: the first one that was not
 * skipped, otherwise the one skipped longest ago (so the user is never stuck).
 */
export function pickPair(frontier, skipped = []) {
  if (!frontier || !frontier.length) return { pair: null, onlySkipped: false };
  const order = new Map(skipped.map((k, i) => [k, i]));
  const fresh = frontier.find(([a, b]) => !order.has(pairKey(a, b)));
  if (fresh) return { pair: fresh, onlySkipped: false };
  let best = frontier[0];
  for (const p of frontier) if (order.get(pairKey(...p)) < order.get(pairKey(...best))) best = p;
  return { pair: best, onlySkipped: true };
}

/**
 * Applies a user's manual order on top of an algorithm result. Manual
 * positions are never changed by the algorithm: ids that disappeared are
 * removed, and ids that are new to the result are placed right after their
 * nearest predecessor in the algorithm's order.
 */
export function applyManual(result, manual) {
  if (!result) return null;
  if (!Array.isArray(manual) || manual.length === 0) return result;
  const inResult = new Set(result);
  const list = uniqueStrings(manual).filter((id) => inResult.has(id));
  const placed = new Set(list);
  result.forEach((id, i) => {
    if (placed.has(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = list.indexOf(result[j]);
      if (idx !== -1) {
        at = idx + 1;
        break;
      }
    }
    list.splice(at, 0, id);
    placed.add(id);
  });
  return list;
}

export function shuffleInPlace(arr, random = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeAnswers(list) {
  const out = [];
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || d.w === undefined || d.l === undefined || d.w === null || d.l === null) continue;
    const w = String(d.w);
    const l = String(d.l);
    if (w === l) continue;
    const entry = { w, l };
    if (typeof d.m === "string") entry.m = d.m;
    if (d.tie === true) entry.tie = true;
    out.push(entry);
  }
  return out;
}

// ── Single-session API (plain full ranking) ─────────────────────────────

export const RANKING_STATE_VERSION = 1;

export function createRankingState(ids, { shuffle = true, random = Math.random } = {}) {
  const order = uniqueStrings(ids);
  if (shuffle) shuffleInPlace(order, random);
  return { version: RANKING_STATE_VERSION, order, inserts: [], decisions: [], skipped: [], startedAt: new Date().toISOString() };
}

/** Returns a cleaned copy of a possibly corrupted single-session state, or null. */
export function normalizeRankingState(state) {
  if (!state || typeof state !== "object") return null;
  const order = uniqueStrings(state.order);
  const orderSet = new Set(order);
  return {
    version: RANKING_STATE_VERSION,
    order,
    inserts: uniqueStrings(state.inserts).filter((id) => !orderSet.has(id)),
    decisions: normalizeAnswers(state.decisions).map(({ w, l, tie }) => (tie ? { w, l, tie } : { w, l })),
    skipped: uniqueStrings(state.skipped),
    startedAt: typeof state.startedAt === "string" ? state.startedAt : null,
  };
}

export function computeRanking(state, isAlive = () => true) {
  const s = normalizeRankingState(state) || { order: [], inserts: [], decisions: [], skipped: [] };
  const r = sortWithAnswers(s.order, s.inserts, { lookup: makeLookup(s.decisions), isAlive });
  const rankedIds = new Set([...s.order, ...s.inserts].filter(isAlive));
  const { pair, onlySkipped } = pickPair(r.frontier, s.skipped);
  return {
    done: r.done,
    pair,
    onlySkipped,
    frontier: r.frontier,
    result: r.done ? r.list : null,
    answered: s.decisions.length,
    remainingMin: r.min,
    remainingMax: r.max,
    rankedIds,
  };
}

/** Records an answer; ignored (same object returned) unless it matches the current question. */
export function recordChoice(state, winnerId, loserId, isAlive = () => true) {
  const current = computeRanking(state, isAlive);
  if (current.done || !current.pair) return state;
  const w = String(winnerId);
  const l = String(loserId);
  const [a, b] = current.pair;
  if (!((w === a && l === b) || (w === b && l === a))) return state;
  return { ...state, decisions: [...state.decisions, { w, l }] };
}

export function skipChoice(state, isAlive = () => true) {
  const current = computeRanking(state, isAlive);
  if (!current.pair) return state;
  const k = pairKey(...current.pair);
  return { ...state, skipped: [...(state.skipped || []).filter((x) => x !== k), k] };
}

export function undoChoice(state, isAlive = () => true) {
  if (!state || !state.decisions || state.decisions.length === 0) return state;
  const decisions = [...state.decisions];
  while (decisions.length) {
    const d = decisions.pop();
    if (isAlive(d.w) && isAlive(d.l)) break;
  }
  return { ...state, decisions };
}

export function addToRanking(state, ids) {
  const known = new Set([...(state.order || []), ...(state.inserts || [])]);
  const extra = uniqueStrings(ids).filter((id) => !known.has(id));
  if (extra.length === 0) return state;
  return { ...state, inserts: [...(state.inserts || []), ...extra] };
}

/** Bounds of comparisons for a fresh full ranking of n movies. */
export function estimateTotal(n) {
  if (n < 2) return { min: 0, max: 0 };
  const r = sortWithAnswers(Array.from({ length: n }, (_, i) => `x${i}`), []);
  return { min: r.min, max: r.max };
}
