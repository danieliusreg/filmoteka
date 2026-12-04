/**
 * Ranking modes on top of the engine.
 *
 *   quick  – Letterboxd star ratings split the collection into groups; only
 *            the groups the user picks are sorted (merge sort inside each
 *            group). Groups are ordered by rating. Approximate by design.
 *   top10  – knockout tournament that finds only the favourite 10, optionally
 *            among candidates pre-selected by rating.
 *   full   – merge sort of the whole collection (plus binary insertion of
 *            movies added later).
 *
 * Store shape (plain JSON, saved in localStorage and backups):
 *   {
 *     version: 2,
 *     active: "quick" | "top10" | "full" | null,
 *     answers: [{ w, l, m, tie? }],   // shared by all modes, m = mode it was given in
 *     skipped: [pairKey],             // deferred questions, oldest first
 *     sessions: {
 *       full:  { order, inserts, manual, startedAt },
 *       quick: { order, inserts, manual, startedAt, ratings: [4.5, 5, "none"] },
 *       top10: { order, inserts, manual, startedAt, minRating: 4 | null, k: 10 },
 *     }
 *   }
 *
 * Answers are shared: a pair answered in one mode is never asked again in
 * another. Undo only removes answers given in the current mode.
 */
import {
  sortWithAnswers,
  topKWithAnswers,
  pickPair,
  applyManual,
  makeLookup,
  pairKey,
  uniqueStrings,
  normalizeAnswers,
  shuffleInPlace,
  mergeSortMax,
  topKMax,
} from "./engine.js";

export const MODES = ["quick", "top10", "full"];
export const STORE_VERSION = 2;
export const TOP_K = 10;
export const RATING_STEPS = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5];
const MAX_SKIPPED = 2000;

export function createStore() {
  return { version: STORE_VERSION, active: null, answers: [], skipped: [], sessions: {} };
}

const validRating = (r) => typeof r === "number" && r >= 0.5 && r <= 5 && Math.round(r * 2) === r * 2;

function normalizeSession(mode, s) {
  if (!s || typeof s !== "object") return null;
  const order = uniqueStrings(s.order);
  const orderSet = new Set(order);
  const out = {
    order,
    inserts: uniqueStrings(s.inserts).filter((id) => !orderSet.has(id)),
    manual: Array.isArray(s.manual) && s.manual.length ? uniqueStrings(s.manual) : null,
    startedAt: typeof s.startedAt === "string" ? s.startedAt : null,
  };
  if (mode === "quick") {
    const ratings = Array.isArray(s.ratings) ? s.ratings.filter((r) => validRating(r) || r === "none") : [];
    out.ratings = [...new Set(ratings)];
  }
  if (mode === "top10") {
    out.minRating = validRating(s.minRating) ? s.minRating : null;
    out.k = TOP_K;
  }
  return out;
}

/**
 * Cleans a stored ranking (any version). Version 1 (single full ranking from
 * the first redesign) is migrated into the "full" mode with all its answers.
 */
export function normalizeStore(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!raw.sessions && Array.isArray(raw.order)) {
    // v1: { order, inserts, decisions, skipped? }
    const full = normalizeSession("full", raw);
    return {
      version: STORE_VERSION,
      active: "full",
      answers: normalizeAnswers(raw.decisions).map((a) => ({ ...a, m: "full" })),
      skipped: uniqueStrings(raw.skipped).slice(-MAX_SKIPPED),
      sessions: { full },
    };
  }
  const sessions = {};
  for (const mode of MODES) {
    const s = normalizeSession(mode, raw.sessions?.[mode]);
    if (s) sessions[mode] = s;
  }
  return {
    version: STORE_VERSION,
    active: MODES.includes(raw.active) && sessions[raw.active] ? raw.active : Object.keys(sessions)[0] || null,
    answers: normalizeAnswers(raw.answers).map((a) => (MODES.includes(a.m) ? a : { ...a, m: "full" })),
    skipped: uniqueStrings(raw.skipped).slice(-MAX_SKIPPED),
    sessions,
  };
}

const ctxDefaults = (ctx = {}) => ({ isAlive: ctx.isAlive || (() => true), ratingOf: ctx.ratingOf || (() => null) });

export const groupKey = (rating) => (validRating(rating) ? rating : "none");

/** Groups ids by rating, best first, unrated last. */
export function groupByRating(ids, ratingOf) {
  const map = new Map();
  for (const id of ids) {
    const k = groupKey(ratingOf(id));
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(id);
  }
  const keys = [...map.keys()].sort((a, b) => (a === "none" ? 1 : b === "none" ? -1 : b - a));
  return keys.map((k) => ({ rating: k, ids: map.get(k) }));
}

/** Pure computation of one mode's progress and result. */
function run(store, mode, session, ctx, used) {
  const { isAlive, ratingOf } = ctxDefaults(ctx);
  const lookup = makeLookup(store.answers);
  const opts = { lookup, isAlive, used };
  const members = uniqueStrings([...session.order, ...session.inserts]);
  const insertSet = new Set(session.inserts);

  if (mode === "full") {
    const r = sortWithAnswers(session.order, session.inserts, opts);
    return { done: r.done, frontier: r.frontier, min: r.min, max: r.max, result: r.list, members };
  }

  if (mode === "quick") {
    const selected = new Set(session.ratings || []);
    const groups = [];
    const frontier = [];
    let min = 0;
    let max = 0;
    let done = true;
    for (const g of groupByRating(members.filter(isAlive), ratingOf)) {
      const ranked = selected.has(g.rating);
      if (ranked) {
        const base = g.ids.filter((id) => !insertSet.has(id));
        const ins = g.ids.filter((id) => insertSet.has(id));
        const r = sortWithAnswers(base, ins, opts);
        frontier.push(...r.frontier);
        min += r.min;
        max += r.max;
        if (!r.done) done = false;
        groups.push({ rating: g.rating, ranked, done: r.done, ids: r.done ? r.list : g.ids });
      } else {
        groups.push({ rating: g.rating, ranked, done: true, ids: g.ids });
      }
    }
    return { done, frontier, min, max, result: done ? groups.flatMap((g) => g.ids) : null, groups, members };
  }

  if (mode === "top10") {
    const min = session.minRating;
    const candidates = members.filter((id) => isAlive(id) && (min === null || min === undefined || (validRating(ratingOf(id)) && ratingOf(id) >= min)));
    const r = topKWithAnswers(candidates, session.k || TOP_K, opts);
    return { done: r.done, frontier: r.frontier, min: r.min, max: r.max, result: r.done ? r.top : null, partial: r.top, candidates: candidates.length, members };
  }
  throw new Error(`unknown mode ${mode}`);
}

/**
 * @returns view of a mode or null when the mode has no session:
 *   { mode, done, pair, onlySkipped, result (manual order applied), algorithmResult,
 *     remainingMin, remainingMax, answeredInMode, memberIds, groups?, candidates?, partial?, hasManual }
 */
export function computeMode(store, mode, ctx) {
  const session = store?.sessions?.[mode];
  if (!session) return null;
  const { isAlive } = ctxDefaults(ctx);
  const r = run(store, mode, session, ctx);
  const { pair, onlySkipped } = pickPair(r.frontier, store.skipped);
  return {
    mode,
    done: r.done,
    pair,
    onlySkipped,
    frontierSize: r.frontier.length,
    algorithmResult: r.result,
    result: r.done ? applyManual(r.result, session.manual) : null,
    hasManual: Boolean(session.manual),
    remainingMin: r.min,
    remainingMax: r.max,
    answeredInMode: store.answers.filter((a) => a.m === mode).length,
    memberIds: new Set(r.members.filter(isAlive)),
    groups: r.groups,
    candidates: r.candidates,
    partial: r.partial,
    session,
  };
}

function matchesPair(view, a, b) {
  if (!view || view.done || !view.pair) return false;
  const [x, y] = view.pair;
  return (a === x && b === y) || (a === y && b === x);
}

/** Records an answer. Returns the same store when it does not match the current question. */
export function choose(store, mode, winner, loser, ctx) {
  const w = String(winner);
  const l = String(loser);
  if (!matchesPair(computeMode(store, mode, ctx), w, l)) return store;
  return { ...store, answers: [...store.answers, { w, l, m: mode }] };
}

/** "Can't decide" for a question that was already skipped: keeps the shown order. */
export function tie(store, mode, ctx) {
  const view = computeMode(store, mode, ctx);
  if (!view || view.done || !view.pair) return store;
  const [a, b] = view.pair;
  return { ...store, answers: [...store.answers, { w: a, l: b, m: mode, tie: true }] };
}

/** Defers the current question. Never picks a winner. */
export function skip(store, mode, ctx) {
  const view = computeMode(store, mode, ctx);
  if (!view || !view.pair) return store;
  const k = pairKey(...view.pair);
  return { ...store, skipped: [...store.skipped.filter((x) => x !== k), k].slice(-MAX_SKIPPED) };
}

/** Removes the last answer given in this mode (answers about deleted movies are dropped with it). */
export function undo(store, mode, ctx) {
  const { isAlive } = ctxDefaults(ctx);
  const answers = [...store.answers];
  for (let i = answers.length - 1; i >= 0; i--) {
    if (answers[i].m !== mode) continue;
    const a = answers.splice(i, 1)[0];
    if (isAlive(a.w) && isAlive(a.l)) break;
  }
  return answers.length === store.answers.length ? store : { ...store, answers };
}

/** Pair keys the other modes rely on (so they are kept when this mode restarts). */
function keysUsedByOtherModes(store, mode, ctx) {
  const used = new Set();
  for (const m of MODES) {
    if (m === mode || !store.sessions[m]) continue;
    run(store, m, store.sessions[m], ctx, used);
  }
  return used;
}

function dropModeAnswers(store, mode, ctx) {
  const keep = keysUsedByOtherModes(store, mode, ctx);
  return store.answers.filter((a) => a.m !== mode || keep.has(pairKey(a.w, a.l)));
}

/**
 * Starts (or restarts) a mode. Restarting removes this mode's own answers and
 * manual order, except answers the other modes still rely on.
 */
export function startSession(store, mode, { ids, ratings, minRating = null, random = Math.random, shuffle = true } = {}, ctx) {
  const base = store ? normalizeStore(store) : createStore();
  const order = uniqueStrings(ids);
  if (shuffle) shuffleInPlace(order, random);
  const session = normalizeSession(mode, { order, inserts: [], manual: null, startedAt: new Date().toISOString(), ratings, minRating });
  const answers = base.sessions[mode] ? dropModeAnswers(base, mode, ctx) : base.answers;
  return { ...base, active: mode, answers, sessions: { ...base.sessions, [mode]: session } };
}

export function deleteSession(store, mode, ctx) {
  if (!store?.sessions?.[mode]) return store;
  const answers = dropModeAnswers(store, mode, ctx);
  const sessions = { ...store.sessions };
  delete sessions[mode];
  const active = store.active === mode ? MODES.find((m) => sessions[m]) || null : store.active;
  return { ...store, answers, sessions, active };
}

export function setActive(store, mode) {
  if (!store?.sessions?.[mode] || store.active === mode) return store;
  return { ...store, active: mode };
}

/** Adds movies that joined the collection after the ranking started. */
export function addToSession(store, mode, ids) {
  const s = store?.sessions?.[mode];
  if (!s) return store;
  const known = new Set([...s.order, ...s.inserts]);
  const extra = uniqueStrings(ids).filter((id) => !known.has(id));
  if (!extra.length) return store;
  return { ...store, sessions: { ...store.sessions, [mode]: { ...s, inserts: [...s.inserts, ...extra] } } };
}

/** Saves (or clears with null) the user's manual order for a mode. */
export function setManual(store, mode, ids) {
  const s = store?.sessions?.[mode];
  if (!s) return store;
  return { ...store, sessions: { ...store.sessions, [mode]: { ...s, manual: ids && ids.length ? uniqueStrings(ids) : null } } };
}

/** Changes the groups of a quick ranking or the candidates of a top 10 (answers are kept). */
export function setOptions(store, mode, opts) {
  const s = store?.sessions?.[mode];
  if (!s) return store;
  return { ...store, sessions: { ...store.sessions, [mode]: normalizeSession(mode, { ...s, ...opts }) } };
}

/**
 * Number of questions a mode would need for `ids`: theoretical bounds for a
 * fresh start, and the bounds taking answers that already exist into account.
 */
export function estimateMode(mode, ids, { ratings, minRating = null } = {}, store, ctx) {
  const { isAlive, ratingOf } = ctxDefaults(ctx);
  const alive = uniqueStrings(ids).filter(isAlive);
  let worst = 0;
  let count = alive.length;
  if (mode === "full") worst = mergeSortMax(alive.length);
  if (mode === "quick") {
    const sel = new Set(ratings || []);
    count = 0;
    for (const g of groupByRating(alive, ratingOf)) {
      if (!sel.has(g.rating)) continue;
      worst += mergeSortMax(g.ids.length);
      count += g.ids.length;
    }
  }
  if (mode === "top10") {
    const c = alive.filter((id) => minRating === null || (validRating(ratingOf(id)) && ratingOf(id) >= minRating));
    count = c.length;
    worst = topKMax(c.length, TOP_K);
  }
  const temp = startSession(store || createStore(), mode, { ids: alive, ratings, minRating, shuffle: false }, ctx);
  // keep all existing answers for the estimate (startSession may drop this mode's own answers)
  const withAll = { ...temp, answers: store?.answers || [] };
  const v = computeMode(withAll, mode, ctx);
  return { count, worst, min: v.remainingMin, max: v.remainingMax };
}
