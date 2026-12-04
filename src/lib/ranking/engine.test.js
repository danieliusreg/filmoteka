import { describe, it, expect } from "vitest";
import {
  createRankingState,
  computeRanking,
  recordChoice,
  undoChoice,
  addToRanking,
  normalizeRankingState,
  estimateTotal,
  pairKey,
} from "./engine.js";

/** Deterministic PRNG so failures are reproducible. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Simulates a user whose "true" preference is the position in `truth`. */
function runToEnd(state, truth, { isAlive = () => true, maxSteps = 100000 } = {}) {
  const rank = new Map(truth.map((id, i) => [id, i]));
  const asked = new Set();
  let steps = 0;
  let r = computeRanking(state, isAlive);
  while (!r.done) {
    const [a, b] = r.pair;
    expect(a).not.toBe(b);
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(isAlive(a) && isAlive(b)).toBe(true);
    const k = pairKey(a, b);
    expect(asked.has(k)).toBe(false); // never asked twice
    asked.add(k);
    const winner = rank.get(a) < rank.get(b) ? a : b;
    const loser = winner === a ? b : a;
    state = recordChoice(state, winner, loser, isAlive);
    r = computeRanking(state, isAlive);
    if (++steps > maxSteps) throw new Error("did not terminate");
  }
  return { state, result: r.result, steps };
}

const ids = (n, prefix = "m") => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

describe("ranking engine – correctness", () => {
  it("handles 0 movies", () => {
    const r = computeRanking(createRankingState([]));
    expect(r.done).toBe(true);
    expect(r.result).toEqual([]);
    expect(r.pair).toBeNull();
  });

  it("handles 1 movie", () => {
    const r = computeRanking(createRankingState(["a"]));
    expect(r.done).toBe(true);
    expect(r.result).toEqual(["a"]);
  });

  for (const n of [2, 3, 5, 10, 17, 50, 200]) {
    it(`produces the true order for ${n} movies (several random truths)`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const random = rng(seed * 97 + n);
        const truth = shuffled(ids(n), random);
        const state = createRankingState(ids(n), { random });
        const { result, steps } = runToEnd(state, truth);
        expect(result).toEqual(truth);
        expect(new Set(result).size).toBe(n);
        // merge sort bound: n*ceil(log2 n) - 2^ceil(log2 n) + 1
        const k = Math.ceil(Math.log2(n));
        expect(steps).toBeLessThanOrEqual(n * k - 2 ** k + 1);
      }
    });
  }

  it("uses far fewer comparisons than all pairs", () => {
    const n = 100;
    const truth = ids(n);
    const { steps } = runToEnd(createRankingState(ids(n), { random: rng(3) }), truth);
    expect(steps).toBeLessThan((n * (n - 1)) / 2 / 5);
  });

  it("estimate bounds contain the real number of remaining questions", () => {
    for (const n of [2, 5, 10, 33]) {
      const random = rng(n);
      const truth = shuffled(ids(n), random);
      let state = createRankingState(ids(n), { random });
      const rank = new Map(truth.map((id, i) => [id, i]));
      // walk through and check the bound at every step
      const history = [];
      let r = computeRanking(state);
      while (!r.done) {
        history.push([r.remainingMin, r.remainingMax]);
        const [a, b] = r.pair;
        const w = rank.get(a) < rank.get(b) ? a : b;
        state = recordChoice(state, w, w === a ? b : a);
        r = computeRanking(state);
      }
      const total = history.length;
      history.forEach(([min, max], i) => {
        const left = total - i;
        expect(min).toBeLessThanOrEqual(left);
        expect(max).toBeGreaterThanOrEqual(left);
      });
      const est = estimateTotal(n);
      expect(est.max).toBeGreaterThanOrEqual(total);
      expect(est.min).toBeLessThanOrEqual(total);
    }
  });

  it("terminates with a permutation even for inconsistent (intransitive) answers", () => {
    const n = 20;
    const random = rng(42);
    let state = createRankingState(ids(n), { random });
    let r = computeRanking(state);
    let guard = 0;
    while (!r.done && guard++ < 1000) {
      const [a, b] = r.pair;
      const w = random() < 0.5 ? a : b;
      state = recordChoice(state, w, w === a ? b : a);
      r = computeRanking(state);
    }
    expect(r.done).toBe(true);
    expect([...r.result].sort()).toEqual([...ids(n)].sort());
  });
});

describe("ranking engine – interaction safety", () => {
  it("ignores answers that do not match the current pair (double clicks)", () => {
    let state = createRankingState(ids(5), { shuffle: false });
    const [a, b] = computeRanking(state).pair;
    const after1 = recordChoice(state, a, b);
    expect(after1.decisions).toHaveLength(1);
    // same click again: the pair has changed, so it must be ignored
    const after2 = recordChoice(after1, a, b);
    expect(after2).toBe(after1);
    // a made-up pair is ignored too
    expect(recordChoice(after1, "m1", "nope")).toBe(after1);
    expect(recordChoice(after1, null, undefined)).toBe(after1);
  });

  it("undo returns to the previous question and allows a different answer", () => {
    let state = createRankingState(ids(6), { shuffle: false });
    const firstPair = computeRanking(state).pair;
    state = recordChoice(state, firstPair[0], firstPair[1]);
    const secondPair = computeRanking(state).pair;
    expect(secondPair).not.toEqual(firstPair);
    state = undoChoice(state);
    expect(computeRanking(state).pair).toEqual(firstPair);
    state = recordChoice(state, firstPair[1], firstPair[0]);
    expect(state.decisions).toEqual([{ w: firstPair[1], l: firstPair[0] }]);
  });

  it("undo after completion reopens the last question", () => {
    const truth = ids(4);
    const { state } = runToEnd(createRankingState(truth, { shuffle: false }), truth);
    const last = state.decisions[state.decisions.length - 1];
    const reopened = computeRanking(undoChoice(state));
    expect(reopened.done).toBe(false);
    expect(pairKey(...reopened.pair)).toBe(pairKey(last.w, last.l));
  });

  it("undo on an empty ranking is a no-op", () => {
    const s = createRankingState(ids(3));
    expect(undoChoice(s)).toBe(s);
  });

  it("survives a JSON round trip (reload) mid-ranking", () => {
    const truth = shuffled(ids(12), rng(5));
    let state = createRankingState(ids(12), { random: rng(6) });
    const rank = new Map(truth.map((id, i) => [id, i]));
    for (let i = 0; i < 9; i++) {
      const [a, b] = computeRanking(state).pair;
      const w = rank.get(a) < rank.get(b) ? a : b;
      state = recordChoice(state, w, w === a ? b : a);
    }
    const reloaded = JSON.parse(JSON.stringify(state));
    expect(computeRanking(reloaded).pair).toEqual(computeRanking(state).pair);
    expect(runToEnd(reloaded, truth).result).toEqual(truth);
  });

  it("normalizes corrupted state", () => {
    const s = normalizeRankingState({
      order: ["a", "b", "a", null, 3],
      inserts: ["b", "c"],
      decisions: [{ w: "a", l: "a" }, null, { w: "a" }, { w: "a", l: "b" }],
    });
    expect(s.order).toEqual(["a", "b", "3"]);
    expect(s.inserts).toEqual(["c"]);
    expect(s.decisions).toEqual([{ w: "a", l: "b" }]);
    expect(normalizeRankingState("garbage")).toBeNull();
    expect(computeRanking(null).done).toBe(true);
  });
});

describe("ranking engine – collection changes", () => {
  it("deleting movies mid-ranking keeps all earlier answers and a correct order", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const random = rng(seed);
      const all = ids(15);
      const truth = shuffled(all, random);
      const rank = new Map(truth.map((id, i) => [id, i]));
      let state = createRankingState(all, { random });
      for (let i = 0; i < 12; i++) {
        const [a, b] = computeRanking(state).pair;
        const w = rank.get(a) < rank.get(b) ? a : b;
        state = recordChoice(state, w, w === a ? b : a);
      }
      const deleted = new Set([truth[0], truth[7], truth[14]]);
      const isAlive = (id) => !deleted.has(id);
      const answeredBefore = state.decisions.length;
      const { state: finalState, result } = runToEnd(state, truth, { isAlive });
      expect(result).toEqual(truth.filter(isAlive));
      expect(finalState.decisions.slice(0, answeredBefore)).toEqual(state.decisions);
    }
  });

  it("never asks about a deleted movie", () => {
    let state = createRankingState(ids(8), { shuffle: false });
    const deleted = new Set(["m1", "m2", "m3"]);
    const isAlive = (id) => !deleted.has(id);
    let r = computeRanking(state, isAlive);
    while (!r.done) {
      expect(r.pair.some((id) => deleted.has(id))).toBe(false);
      state = recordChoice(state, r.pair[0], r.pair[1], isAlive);
      r = computeRanking(state, isAlive);
    }
    expect(r.result).toHaveLength(5);
  });

  it("adding movies after completion only needs binary insertion", () => {
    const base = ids(16);
    const truthAll = shuffled([...base, "n1", "n2", "n3"], rng(11));
    const truthBase = truthAll.filter((id) => base.includes(id));
    const { state: done } = runToEnd(createRankingState(base, { random: rng(12) }), truthBase);
    const before = done.decisions.length;
    const extended = addToRanking(done, ["n1", "n2", "n3", "m1" /* already ranked */]);
    expect(extended.inserts).toEqual(["n1", "n2", "n3"]);
    const { state: finalState, result } = runToEnd(extended, truthAll);
    expect(result).toEqual(truthAll);
    // each insert costs at most ceil(log2(n+1)) comparisons
    const extra = finalState.decisions.length - before;
    expect(extra).toBeLessThanOrEqual(3 * Math.ceil(Math.log2(20)));
  });

  it("adding movies mid-ranking keeps earlier answers", () => {
    const base = ids(10);
    const truthAll = shuffled([...base, "n1", "n2"], rng(21));
    const rank = new Map(truthAll.map((id, i) => [id, i]));
    let state = createRankingState(base, { random: rng(22) });
    for (let i = 0; i < 6; i++) {
      const [a, b] = computeRanking(state).pair;
      const w = rank.get(a) < rank.get(b) ? a : b;
      state = recordChoice(state, w, w === a ? b : a);
    }
    const kept = state.decisions;
    state = addToRanking(state, ["n1", "n2"]);
    const { state: finalState, result } = runToEnd(state, truthAll);
    expect(result).toEqual(truthAll);
    expect(finalState.decisions.slice(0, kept.length)).toEqual(kept);
  });

  it("deleting and adding at the same time", () => {
    const base = ids(12);
    const truthAll = shuffled([...base, "n1"], rng(31));
    const deleted = new Set(["m3", "m4"]);
    const isAlive = (id) => !deleted.has(id);
    let state = createRankingState(base, { random: rng(32) });
    const rank = new Map(truthAll.map((id, i) => [id, i]));
    for (let i = 0; i < 5; i++) {
      const [a, b] = computeRanking(state).pair;
      const w = rank.get(a) < rank.get(b) ? a : b;
      state = recordChoice(state, w, w === a ? b : a);
    }
    state = addToRanking(state, ["n1"]);
    const { result } = runToEnd(state, truthAll, { isAlive });
    expect(result).toEqual(truthAll.filter(isAlive));
  });

  it("a deleted movie that is restored keeps its old answers", () => {
    const all = ids(6);
    const truth = shuffled(all, rng(41));
    const { state } = runToEnd(createRankingState(all, { random: rng(42) }), truth);
    const without = computeRanking(state, (id) => id !== truth[2]);
    expect(without.done).toBe(true);
    expect(without.result).toEqual(truth.filter((id) => id !== truth[2]));
    expect(computeRanking(state).result).toEqual(truth);
  });
});
