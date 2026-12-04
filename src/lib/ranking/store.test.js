import { describe, it, expect } from "vitest";
import {
  createStore,
  normalizeStore,
  startSession,
  computeMode,
  choose,
  skip,
  tie,
  undo,
  setManual,
  setActive,
  setOptions,
  addToSession,
  deleteSession,
  estimateMode,
  groupByRating,
} from "./store.js";
import { applyManual, mergeSortMax, topKMax, pairKey } from "./engine.js";

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const ids = (n, p = "m") => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const shuffled = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Plays a mode to the end like a user whose real preference is `truth`.
 * `skipRate` makes the user skip that share of questions.
 */
function play(store, mode, truth, { ctx = {}, skipRate = 0, random = rng(1), maxSteps = 100000 } = {}) {
  const rank = new Map(truth.map((id, i) => [id, i]));
  let answered = 0;
  let skips = 0;
  const asked = new Set();
  for (let step = 0; step < maxSteps; step++) {
    const v = computeMode(store, mode, ctx);
    if (v.done) return { store, view: v, answered, skips };
    const [a, b] = v.pair;
    expect(a).not.toBe(b);
    if (ctx.isAlive) expect(ctx.isAlive(a) && ctx.isAlive(b)).toBe(true);
    if (skipRate && random() < skipRate && !v.onlySkipped) {
      store = skip(store, mode, ctx);
      skips++;
      continue;
    }
    const k = pairKey(a, b);
    expect(asked.has(k)).toBe(false);
    asked.add(k);
    const w = rank.get(a) < rank.get(b) ? a : b;
    store = choose(store, mode, w, w === a ? b : a, ctx);
    answered++;
  }
  throw new Error("did not finish");
}

// Ratings correlated with the truth (like real users): better movies tend to have higher stars.
function ratingsFor(truth, random) {
  const map = new Map();
  truth.forEach((id, i) => {
    const base = 5 - (i / truth.length) * 4.5; // 5 … 0.5
    const noisy = Math.min(5, Math.max(0.5, Math.round((base + (random() - 0.5)) * 2) / 2));
    map.set(id, noisy);
  });
  return map;
}

describe("full mode", () => {
  for (const n of [75, 200, 500]) {
    it(`sorts ${n} movies correctly within the merge-sort bound`, () => {
      const random = rng(n);
      const truth = shuffled(ids(n), random);
      const store = startSession(createStore(), "full", { ids: ids(n), random });
      const est = estimateMode("full", ids(n), {}, createStore());
      const { view, answered } = play(store, "full", truth);
      expect(view.result).toEqual(truth);
      expect(answered).toBeLessThanOrEqual(mergeSortMax(n));
      expect(est.worst).toBe(mergeSortMax(n));
      expect(answered).toBeGreaterThanOrEqual(est.min);
      expect(answered).toBeLessThanOrEqual(est.max);
    });
  }
});

describe("top 10 mode", () => {
  for (const n of [75, 200, 500]) {
    it(`finds the true top 10 of ${n} movies within the tournament bound`, () => {
      const random = rng(n + 7);
      const truth = shuffled(ids(n), random);
      const store = startSession(createStore(), "top10", { ids: ids(n), random });
      const { view, answered } = play(store, "top10", truth);
      expect(view.result).toEqual(truth.slice(0, 10));
      expect(answered).toBeLessThanOrEqual(topKMax(n, 10));
      expect(answered).toBeLessThan(mergeSortMax(n) / 2);
    });
  }

  it("respects the rating pre-selection of candidates", () => {
    const random = rng(3);
    const truth = shuffled(ids(75), random);
    const ratings = ratingsFor(truth, random);
    const ctx = { ratingOf: (id) => ratings.get(id) };
    const candidates = truth.filter((id) => ratings.get(id) >= 4);
    const store = startSession(createStore(), "top10", { ids: ids(75), minRating: 4, random }, ctx);
    const { view, answered } = play(store, "top10", truth, { ctx });
    expect(view.candidates).toBe(candidates.length);
    expect(view.result).toEqual(candidates.slice(0, 10)); // true order *among candidates*
    expect(answered).toBeLessThanOrEqual(topKMax(candidates.length, 10));
  });

  it("works with fewer than 10 candidates", () => {
    const truth = ids(4);
    const { view } = play(startSession(createStore(), "top10", { ids: truth, shuffle: false }), "top10", truth);
    expect(view.result).toEqual(truth);
  });
});

describe("quick mode", () => {
  for (const n of [75, 200, 500]) {
    it(`sorts only the chosen rating groups of ${n} movies`, () => {
      const random = rng(n + 11);
      const truth = shuffled(ids(n), random);
      const ratings = ratingsFor(truth, random);
      const ctx = { ratingOf: (id) => ratings.get(id) };
      const chosen = [5, 4.5, 4];
      const store = startSession(createStore(), "quick", { ids: ids(n), ratings: chosen, random }, ctx);
      const est = estimateMode("quick", ids(n), { ratings: chosen }, createStore(), ctx);
      const { view, answered } = play(store, "quick", truth, { ctx });
      // every chosen group is in true order; groups are ordered by rating
      for (const g of view.groups) {
        if (chosen.includes(g.rating)) expect(g.ids).toEqual(truth.filter((id) => ratings.get(id) === g.rating));
      }
      expect(view.groups.map((g) => g.rating)).toEqual(groupByRating(ids(n), ctx.ratingOf).map((g) => g.rating));
      expect(new Set(view.result).size).toBe(n);
      expect(answered).toBeLessThanOrEqual(est.worst);
      expect(answered).toBeLessThan(mergeSortMax(n) / 3);
    });
  }

  it("treats unrated movies as their own group and can rank the whole collection", () => {
    const truth = ids(9);
    const ratings = new Map([["m1", 5], ["m2", 5], ["m3", 4], ["m4", 4], ["m5", 4]]);
    const ctx = { ratingOf: (id) => ratings.get(id) ?? null };
    const store = startSession(createStore(), "quick", { ids: truth, ratings: [5, 4, "none"], shuffle: false }, ctx);
    const { view, answered } = play(store, "quick", truth, { ctx });
    expect(view.result).toEqual(truth);
    expect(view.groups.map((g) => g.rating)).toEqual([5, 4, "none"]);
    expect(answered).toBeLessThanOrEqual(mergeSortMax(2) + mergeSortMax(3) + mergeSortMax(4));
  });

  it("adding a group later keeps all answers", () => {
    const truth = ids(12);
    const ratings = new Map(truth.map((id, i) => [id, i < 6 ? 5 : 4]));
    const ctx = { ratingOf: (id) => ratings.get(id) };
    let { store } = play(startSession(createStore(), "quick", { ids: truth, ratings: [5], random: rng(2) }, ctx), "quick", truth, { ctx });
    const before = store.answers.length;
    store = setOptions(store, "quick", { ratings: [5, 4] });
    expect(computeMode(store, "quick", ctx).done).toBe(false);
    const r = play(store, "quick", truth, { ctx });
    expect(r.view.result).toEqual(truth);
    expect(r.store.answers.slice(0, before)).toEqual(store.answers.slice(0, before));
  });
});

describe("answers shared between modes", () => {
  it("a full ranking after top 10 reuses the answers and never re-asks", () => {
    const random = rng(5);
    const truth = shuffled(ids(75), random);
    let { store, answered: topAnswers } = play(startSession(createStore(), "top10", { ids: ids(75), random }), "top10", truth);
    store = startSession(store, "full", { ids: ids(75), random });
    const { view, answered } = play(store, "full", truth);
    expect(view.result).toEqual(truth);
    expect(answered + topAnswers).toBeLessThan(mergeSortMax(75) + topAnswers);
    // top 10 is still finished and unchanged
    expect(computeMode(view && store, "top10").done).toBe(true);
  });

  it("switching the active mode keeps every session", () => {
    let store = startSession(createStore(), "full", { ids: ids(5), shuffle: false });
    store = startSession(store, "top10", { ids: ids(5), shuffle: false });
    expect(store.active).toBe("top10");
    store = setActive(store, "full");
    expect(store.active).toBe("full");
    expect(Object.keys(store.sessions).sort()).toEqual(["full", "top10"]);
    expect(setActive(store, "quick")).toBe(store); // no session → no change
  });

  it("undo only removes answers of the current mode", () => {
    const truth = ids(8);
    let store = startSession(createStore(), "full", { ids: truth, shuffle: false });
    store = play(store, "full", truth).store;
    store = startSession(store, "top10", { ids: [...truth, "x1", "x2"], shuffle: false });
    const v = computeMode(store, "top10");
    store = choose(store, "top10", v.pair[0], v.pair[1]);
    const fullAnswers = store.answers.filter((a) => a.m === "full").length;
    store = undo(store, "top10");
    store = undo(store, "top10"); // nothing left in top10: no change
    expect(store.answers.filter((a) => a.m === "top10")).toHaveLength(0);
    expect(store.answers.filter((a) => a.m === "full")).toHaveLength(fullAnswers);
  });

  it("restarting a mode keeps answers the other modes rely on", () => {
    const truth = ids(10);
    let store = play(startSession(createStore(), "full", { ids: truth, random: rng(9) }), "full", truth).store;
    store = startSession(store, "top10", { ids: truth, random: rng(10) });
    store = play(store, "top10", truth).store; // mostly answered by the full ranking already
    store = startSession(store, "full", { ids: truth, random: rng(11) }); // restart full
    expect(computeMode(store, "top10").done).toBe(true); // still finished
    expect(computeMode(store, "top10").result).toEqual(truth);
  });

  it("deleting a mode removes only its own unused answers", () => {
    const truth = ids(6);
    let store = play(startSession(createStore(), "full", { ids: truth, random: rng(1) }), "full", truth).store;
    store = deleteSession(store, "full");
    expect(store.sessions.full).toBeUndefined();
    expect(store.answers).toHaveLength(0);
    expect(store.active).toBeNull();
  });
});

describe("skip and tie", () => {
  it("skipping never picks a winner and the result is still correct", () => {
    for (const mode of ["full", "top10"]) {
      const random = rng(mode.length);
      const truth = shuffled(ids(40), random);
      const store = startSession(createStore(), mode, { ids: ids(40), random });
      const { view, skips } = play(store, mode, truth, { skipRate: 0.3, random });
      expect(skips).toBeGreaterThan(0);
      expect(view.result).toEqual(mode === "full" ? truth : truth.slice(0, 10));
    }
  });

  it("a skipped question is not shown again while others are available", () => {
    let store = startSession(createStore(), "full", { ids: ids(8), shuffle: false });
    const first = computeMode(store, "full").pair;
    store = skip(store, "full");
    const second = computeMode(store, "full").pair;
    expect(pairKey(...second)).not.toBe(pairKey(...first));
    expect(store.answers).toHaveLength(0);
  });

  it("never gets stuck: when only skipped questions remain they come back, oldest first", () => {
    let store = startSession(createStore(), "full", { ids: ["a", "b"], shuffle: false });
    store = skip(store, "full");
    const v = computeMode(store, "full");
    expect(v.onlySkipped).toBe(true);
    expect(v.pair).toEqual(["a", "b"]);
    // skip again: still the same question, still no answer
    store = skip(store, "full");
    expect(computeMode(store, "full").pair).toEqual(["a", "b"]);
    expect(store.answers).toHaveLength(0);
    // the user calls it a tie: the shown order is kept
    store = tie(store, "full");
    const done = computeMode(store, "full");
    expect(done.done).toBe(true);
    expect(done.result).toEqual(["a", "b"]);
    expect(store.answers[0]).toMatchObject({ w: "a", l: "b", tie: true });
  });

  it("several skips of the same pair in a big ranking still finish", () => {
    const truth = ids(30);
    let store = startSession(createStore(), "full", { ids: truth, shuffle: false });
    for (let i = 0; i < 50; i++) store = skip(store, "full");
    const { view } = play(store, "full", truth);
    expect(view.result).toEqual(truth);
  });

  it("undo still works after skips", () => {
    let store = startSession(createStore(), "full", { ids: ids(6), shuffle: false });
    const p = computeMode(store, "full").pair;
    store = choose(store, "full", p[0], p[1]);
    store = skip(store, "full");
    store = undo(store, "full");
    expect(store.answers).toHaveLength(0);
    expect(computeMode(store, "full").pair).toEqual(p);
  });

  it("ignores stale or invalid answers", () => {
    let store = startSession(createStore(), "full", { ids: ids(5), shuffle: false });
    const [a, b] = computeMode(store, "full").pair;
    const s1 = choose(store, "full", a, b);
    expect(choose(s1, "full", a, b)).toBe(s1);
    expect(choose(s1, "full", "m1", "zzz")).toBe(s1);
    expect(choose(s1, "quick", a, b)).toBe(s1);
  });
});

describe("manual order", () => {
  it("is applied on top of the result and kept when new movies are inserted", () => {
    const truth = ids(6);
    let store = play(startSession(createStore(), "full", { ids: truth, random: rng(4) }), "full", truth).store;
    const manual = ["m3", "m1", "m2", "m4", "m5", "m6"];
    store = setManual(store, "full", manual);
    expect(computeMode(store, "full").result).toEqual(manual);
    // a new movie that belongs between m1 and m2 in the true order
    const truth2 = ["m1", "n1", "m2", "m3", "m4", "m5", "m6"];
    store = addToSession(store, "full", ["n1"]);
    const r = play(store, "full", truth2).view;
    expect(r.algorithmResult).toEqual(truth2);
    expect(r.result).toEqual(["m3", "m1", "n1", "m2", "m4", "m5", "m6"]); // manual moves untouched
    // a reload keeps it
    const reloaded = normalizeStore(JSON.parse(JSON.stringify(play(store, "full", truth2).store)));
    expect(computeMode(reloaded, "full").result).toEqual(r.result);
    // reset
    expect(computeMode(setManual(reloaded, "full", null), "full").result).toEqual(truth2);
  });

  it("removes deleted movies from the manual order", () => {
    expect(applyManual(["a", "c"], ["c", "b", "a"])).toEqual(["c", "a"]);
    expect(applyManual(["a", "b", "c"], ["c", "a"])).toEqual(["c", "a", "b"]);
    expect(applyManual(["x", "a"], ["a"])).toEqual(["x", "a"]);
    expect(applyManual(null, ["a"])).toBeNull();
  });
});

describe("storage format", () => {
  it("migrates a v1 ranking (single full ranking) without losing answers", () => {
    const v1 = { version: 1, order: ["a", "b", "c"], inserts: ["d"], decisions: [{ w: "a", l: "b" }], startedAt: "2026-01-01T00:00:00Z" };
    const s = normalizeStore(v1);
    expect(s.active).toBe("full");
    expect(s.sessions.full).toMatchObject({ order: ["a", "b", "c"], inserts: ["d"], manual: null });
    expect(s.answers).toEqual([{ w: "a", l: "b", m: "full" }]);
    expect(computeMode(s, "full").answeredInMode).toBe(1);
  });

  it("cleans corrupted stores", () => {
    expect(normalizeStore(null)).toBeNull();
    const s = normalizeStore({ sessions: { quick: { order: ["a", "a", "b"], ratings: [4, 7, "none", "x"] }, bogus: {} }, answers: [{ w: "a", l: "a" }, { w: "a", l: "b", m: "zzz" }], active: "full" });
    expect(s.sessions.quick.order).toEqual(["a", "b"]);
    expect(s.sessions.quick.ratings).toEqual([4, "none"]);
    expect(s.answers).toEqual([{ w: "a", l: "b", m: "full" }]);
    expect(s.active).toBe("quick");
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe("comparison counts (documented in the README)", () => {
  it("matches the published bounds", () => {
    expect(mergeSortMax(74)).toBe(391);
    expect(mergeSortMax(75)).toBe(398);
    expect(mergeSortMax(200)).toBe(1345);
    expect(mergeSortMax(500)).toBe(3989);
    expect(topKMax(74, 10)).toBe(136);
    expect(topKMax(75, 10)).toBe(137);
    expect(topKMax(200, 10)).toBe(271);
    expect(topKMax(500, 10)).toBe(580);
    expect(topKMax(20, 10)).toBe(64);
  });
});
