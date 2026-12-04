/**
 * Interactive, resumable ranking engine.
 *
 * The whole ranking is derived from a small, serialisable state:
 *
 *   { order: string[],      // movie ids in the order they enter the merge sort
 *     inserts: string[],    // ids added later; placed by binary insertion
 *     decisions: {w, l}[] } // every answer the user gave (winner, loser)
 *
 * `computeRanking` replays a balanced top-down merge sort over `order`, answering each
 * comparison from `decisions`. The first comparison without an answer becomes
 * the question shown to the user. When the merge sort is finished, every id in
 * `inserts` is placed with a binary search over the sorted list.
 *
 * Because the state is just data:
 *   - it can be saved to localStorage and resumed after a reload,
 *   - "undo" is popping the last decision and replaying,
 *   - no comparison is ever asked twice (answers are looked up by pair).
 *
 * Collection changes:
 *   - A deleted movie stays in the state. Recorded answers about it are still
 *     used, so the replay takes exactly the same path and a finished ranking
 *     stays finished. When the sort reaches a comparison with a deleted movie
 *     that was never answered, the deleted movie is dropped from that run.
 *     Removing an item from a sorted run keeps it sorted, so the order of the
 *     remaining movies stays correct and none of the user's answers are lost.
 *   - New movies are appended to `inserts` (see `addToRanking`) and placed with
 *     about log2(n) extra comparisons each, instead of restarting.
 */

export const RANKING_STATE_VERSION = 1;

const SEP = "\u0000";
export const pairKey = (a, b) => (a < b ? `${a}${SEP}${b}` : `${b}${SEP}${a}`);

function uniqueStrings(list) {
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

export function createRankingState(ids, { shuffle = true, random = Math.random } = {}) {
  const order = uniqueStrings(ids);
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  return {
    version: RANKING_STATE_VERSION,
    order,
    inserts: [],
    decisions: [],
    startedAt: new Date().toISOString(),
  };
}

/** Returns a cleaned copy of a possibly corrupted / older ranking state, or null. */
export function normalizeRankingState(state) {
  if (!state || typeof state !== "object") return null;
  const order = uniqueStrings(state.order);
  const orderSet = new Set(order);
  const inserts = uniqueStrings(state.inserts).filter((id) => !orderSet.has(id));
  const decisions = [];
  for (const d of Array.isArray(state.decisions) ? state.decisions : []) {
    if (!d || d.w === undefined || d.l === undefined) continue;
    const w = String(d.w);
    const l = String(d.l);
    if (w === l) continue;
    decisions.push({ w, l });
  }
  return {
    version: RANKING_STATE_VERSION,
    order,
    inserts,
    decisions,
    startedAt: typeof state.startedAt === "string" ? state.startedAt : null,
  };
}

const log2ceil = (n) => (n <= 1 ? 0 : Math.ceil(Math.log2(n)));
const log2floor = (n) => (n <= 1 ? 0 : Math.floor(Math.log2(n)));

/**
 * @param {object} state ranking state
 * @param {(id: string) => boolean} isAlive whether the movie still exists
 * @returns {{
 *   done: boolean,
 *   pair: [string, string] | null,  // next question (both alive, never equal)
 *   result: string[] | null,        // final order of alive movies when done
 *   answered: number,               // decisions recorded
 *   remainingMin: number,           // lower bound of questions left
 *   remainingMax: number,           // upper bound of questions left
 *   rankedIds: Set<string>,         // alive ids that are part of this ranking
 * }}
 */
export function computeRanking(state, isAlive = () => true) {
  const s = normalizeRankingState(state) || { order: [], inserts: [], decisions: [] };

  const lookup = new Map();
  for (const d of s.decisions) lookup.set(pairKey(d.w, d.l), d.w);

  let pending = null;
  let remainingMin = 0;
  let remainingMax = 0;

  // Answer for a pair: true -> a ranks above b, false -> b above a,
  // null -> unknown. A recorded answer is always used, even if one of the
  // movies was deleted since, so the replay follows exactly the same path as
  // before and nothing is asked again.
  const known = (a, b) => {
    const winner = lookup.get(pairKey(a, b));
    return winner === undefined ? null : winner === a;
  };

  // Alive counts are used for the "questions left" estimate, because
  // comparisons with deleted movies are answered automatically.
  const aliveCount = (arr, from = 0) => {
    let c = 0;
    for (let i = from; i < arr.length; i++) if (isAlive(arr[i])) c++;
    return c;
  };
  const estimateMerge = (ra, rb) => {
    if (ra === 0 || rb === 0) return;
    remainingMin += Math.min(ra, rb);
    remainingMax += ra + rb - 1;
  };

  // ── Top-down (balanced) merge sort ─────────────────────────────────────
  // Left half is always resolved before the right half, so the sequence of
  // questions is deterministic for a given state.
  const merge = (A, B) => {
    if (pending) {
      // Merge not reached yet: only estimate it.
      estimateMerge(aliveCount(A), aliveCount(B));
      return A.concat(B);
    }
    const out = [];
    let p = 0;
    let q = 0;
    while (p < A.length && q < B.length) {
      const r = known(A[p], B[q]);
      if (r !== null) {
        out.push(r ? A[p++] : B[q++]);
      } else if (!isAlive(A[p])) {
        p++; // deleted movie without a recorded answer: drop it
      } else if (!isAlive(B[q])) {
        q++;
      } else {
        pending = [A[p], B[q]];
        break;
      }
    }
    if (pending) {
      estimateMerge(aliveCount(A, p), aliveCount(B, q));
      return A.concat(B);
    }
    while (p < A.length) out.push(A[p++]);
    while (q < B.length) out.push(B[q++]);
    return out;
  };
  const sort = (arr) => {
    if (arr.length <= 1) return arr;
    const mid = arr.length >> 1;
    const left = sort(arr.slice(0, mid));
    const right = sort(arr.slice(mid));
    return merge(left, right);
  };
  const sorted = sort(s.order);

  // ── Binary insertion of movies added later ─────────────────────────────
  const list = [...sorted];
  let aliveInList = aliveCount(list);
  for (const id of s.inserts) {
    if (!isAlive(id)) continue;
    if (pending) {
      remainingMin += log2floor(aliveInList + 1);
      remainingMax += log2ceil(aliveInList + 1);
      aliveInList++;
      continue;
    }
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const r = known(id, list[mid]);
      if (r === null) {
        if (!isAlive(list[mid])) {
          list.splice(mid, 1); // deleted, no answer: drop it and keep searching
          hi--;
          continue;
        }
        pending = [id, list[mid]];
        break;
      }
      if (r) hi = mid;
      else lo = mid + 1;
    }
    if (pending) {
      const span = aliveCount(list.slice(lo, hi)) + 1;
      remainingMin += Math.max(1, log2floor(span));
      remainingMax += Math.max(1, log2ceil(span));
    } else {
      list.splice(lo, 0, id);
    }
    aliveInList++;
  }

  const rankedIds = new Set();
  for (const id of s.order) if (isAlive(id)) rankedIds.add(id);
  for (const id of s.inserts) if (isAlive(id)) rankedIds.add(id);

  if (pending) {
    return {
      done: false,
      pair: pending,
      result: null,
      answered: s.decisions.length,
      remainingMin,
      remainingMax,
      rankedIds,
    };
  }
  return {
    done: true,
    pair: null,
    result: list.filter(isAlive),
    answered: s.decisions.length,
    remainingMin: 0,
    remainingMax: 0,
    rankedIds,
  };
}

/**
 * Records an answer. Returns the same state object (unchanged) when the answer
 * does not match the current question — this makes double clicks and stale
 * clicks harmless.
 */
export function recordChoice(state, winnerId, loserId, isAlive = () => true) {
  const current = computeRanking(state, isAlive);
  if (current.done || !current.pair) return state;
  const w = String(winnerId);
  const l = String(loserId);
  const [a, b] = current.pair;
  const matches = (w === a && l === b) || (w === b && l === a);
  if (!matches) return state;
  return { ...state, decisions: [...state.decisions, { w, l }] };
}

/**
 * Removes the last answer that still matters. Answers involving deleted movies
 * no longer influence anything, so they are dropped together with it.
 */
export function undoChoice(state, isAlive = () => true) {
  if (!state || !state.decisions || state.decisions.length === 0) return state;
  const decisions = [...state.decisions];
  while (decisions.length) {
    const d = decisions.pop();
    if (isAlive(d.w) && isAlive(d.l)) break;
  }
  return { ...state, decisions };
}

/** Adds new movies to an existing ranking (placed by binary insertion). */
export function addToRanking(state, ids) {
  const known = new Set([...(state.order || []), ...(state.inserts || [])]);
  const extra = uniqueStrings(ids).filter((id) => !known.has(id));
  if (extra.length === 0) return state;
  return { ...state, inserts: [...(state.inserts || []), ...extra] };
}

/** Upper bound of comparisons for a fresh ranking of n movies. */
export function estimateTotal(n) {
  if (n < 2) return { min: 0, max: 0 };
  const est = computeRanking(createRankingState(Array.from({ length: n }, (_, i) => `x${i}`), { shuffle: false }));
  return { min: est.remainingMin, max: est.remainingMax };
}
