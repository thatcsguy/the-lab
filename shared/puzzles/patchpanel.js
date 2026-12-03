// WO-02 Patch Panel: plugs sit in fixed holes on a pegboard, joined by cables.
// Click two plugs to swap their holes. Solved when no two cables cross.
//
// Playtest change: no free dragging. The holes are fixed; the only move is a
// swap, so the puzzle is a permutation search instead of a doodle.
import { rng } from '../rng.js';

export const BOARD = { w: 720, h: 460 };

export const TIERS = {
  easy: { plugs: 8, minSwaps: 3, label: 'Easy' },
  medium: { plugs: 11, minSwaps: 5, label: 'Medium' },
  hard: { plugs: 14, minSwaps: 7, label: 'Hard' },
};

function orient(p, q, s) {
  return Math.sign((q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x));
}
export function segmentsCross(a, b, c, d) {
  return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

// Distance from point p to segment ab.
function segDist(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// Which cables cross, given plug -> hole assignment.
export function crossings(holes, edges, at) {
  const bad = new Set();
  let n = 0;
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segmentsCross(holes[at[a]], holes[at[b]], holes[at[c]], holes[at[d]])) {
        n++;
        bad.add(i);
        bad.add(j);
      }
    }
  }
  return { n, bad: [...bad] };
}

// Minimum number of swaps to turn permutation `at` into the identity.
function swapDistance(at) {
  const seen = new Array(at.length).fill(false);
  let cycles = 0;
  for (let i = 0; i < at.length; i++) {
    if (seen[i]) continue;
    cycles++;
    for (let j = i; !seen[j]; j = at[j]) seen[j] = true;
  }
  return at.length - cycles;
}

// Plugs at either end of every crossing pair of cables.
function crossingPlugs(holes, edges, at) {
  const out = [];
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segmentsCross(holes[at[a]], holes[at[b]], holes[at[c]], holes[at[d]])) out.push([a, b, c, d]);
    }
  }
  return out;
}

// Can one or two swaps untangle it? Used to reject scrambles that are too
// easy. A swap that fixes everything must move a plug of every crossing, so
// the second swap only needs to try plugs from the first remaining crossing.
function solvableWithin2(holes, edges, at) {
  const n = at.length;
  const p = at.slice();
  const swap = (i, j) => ([p[i], p[j]] = [p[j], p[i]]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      swap(i, j);
      const left = crossingPlugs(holes, edges, p);
      if (left.length === 0) return true;
      for (const k of left[0]) {
        for (let l = 0; l < n; l++) {
          if (l === k) continue;
          swap(k, l);
          const ok = crossings(holes, edges, p).n === 0;
          swap(k, l);
          if (ok) return true;
        }
      }
      swap(i, j);
    }
  }
  return false;
}

export function generate(seed, tier) {
  const cfg = TIERS[tier] ?? TIERS.easy;
  const r = rng(seed);
  const N = cfg.plugs;
  const { w: W, h: H } = BOARD;

  // Holes: well-spaced points on the pegboard's 30 px grid, in general
  // position, so no cable can ever run straight through a third hole.
  let holes = [];
  let clear = 22;
  for (let t = 0; t < 400 && holes.length < N; t++) {
    holes = [];
    let guard = 0;
    while (holes.length < N && guard++ < 800) {
      const p = { x: Math.round(r.float(60, W - 60) / 30) * 30, y: Math.round(r.float(55, H - 55) / 30) * 30 };
      if (!holes.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > (N > 12 ? 92 : N > 9 ? 105 : 120))) continue;
      let ok = true;
      for (let i = 0; i < holes.length && ok; i++) {
        for (let j = i + 1; j < holes.length && ok; j++) if (segDist(p, holes[i], holes[j]) < clear) ok = false;
        for (let k = 0; k < holes.length && ok; k++) if (k !== i && segDist(holes[k], p, holes[i]) < clear) ok = false;
      }
      if (ok) holes.push(p);
    }
    if (t % 10 === 9) clear *= 0.85;
  }

  // Cables: a planar graph on the solved layout (plug i in hole i). Greedy
  // shortest non-crossing edges, max degree 4.
  const cand = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) cand.push([i, j, Math.hypot(holes[i].x - holes[j].x, holes[i].y - holes[j].y)]);
  cand.sort((a, b) => a[2] - b[2]);
  const deg = new Array(N).fill(0);
  const edges = [];
  const target = Math.round(N * 1.5);
  for (const [i, j] of cand) {
    if (deg[i] >= 4 || deg[j] >= 4) continue;
    const crossesExisting = edges.some(
      ([a, b]) => a !== i && a !== j && b !== i && b !== j && segmentsCross(holes[i], holes[j], holes[a], holes[b]),
    );
    if (crossesExisting) continue;
    edges.push([i, j]);
    deg[i]++;
    deg[j]++;
    if (edges.length >= target) break;
  }
  // A plug with no cable can never be wrong, so it is dead weight. Give every
  // bare plug its shortest non-crossing cable, ignoring the degree cap.
  for (let i = 0; i < N; i++) {
    if (deg[i] > 0) continue;
    for (const [a0, b0] of cand) {
      if (a0 !== i && b0 !== i) continue;
      const j = a0 === i ? b0 : a0;
      const crosses = edges.some(
        ([a, b]) => a !== i && a !== j && b !== i && b !== j && segmentsCross(holes[i], holes[j], holes[a], holes[b]),
      );
      if (crosses) continue;
      edges.push([i, j]);
      deg[i]++;
      deg[j]++;
      break;
    }
  }

  // Scramble: plug k sits in hole at[k]. Keep drawing until it's properly
  // tangled, far from the known solution, and not solvable in 1-2 swaps.
  let at = null;
  let fallback = null;
  for (let t = 0; t < 400; t++) {
    const p = r.shuffle(holes.map((_, i) => i));
    const c = crossings(holes, edges, p).n;
    if (c === 0) continue;
    fallback ??= p;
    if (c < N / 2 || swapDistance(p) < cfg.minSwaps) continue;
    if (solvableWithin2(holes, edges, p)) continue;
    at = p;
    break;
  }
  at ??= fallback;

  return { tier, holes, edges, initial: at.slice(), at, moves: 0, restarts: 0, solved: false, start: crossings(holes, edges, at).n };
}

// move = { op: 'swap', a, b } (plug indices) | { op: 'restart' }
export function apply(state, move) {
  if (state.solved) return { ok: false, error: 'solved' };
  if (move?.op === 'restart') {
    state.at = state.initial.slice();
    state.moves = 0;
    state.restarts++;
    return { ok: true };
  }
  if (move?.op !== 'swap') return { ok: false, error: 'bad op' };
  const { a, b } = move;
  const n = state.at.length;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n || a === b) {
    return { ok: false, error: 'bad plug' };
  }
  [state.at[a], state.at[b]] = [state.at[b], state.at[a]];
  state.moves++;
  if (crossings(state.holes, state.edges, state.at).n === 0) state.solved = true;
  return { ok: true };
}

export function progress(state) {
  if (state.solved) return 1;
  const c = crossings(state.holes, state.edges, state.at).n;
  return Math.max(0, Math.min(0.95, 1 - c / Math.max(1, state.start)));
}

// Dev helper: put a share of the plugs back in their home holes.
export function devSolve(state, fraction) {
  const n = state.at.length;
  const k = fraction >= 1 ? n : Math.floor(n * fraction);
  for (let plug = 0; plug < k; plug++) {
    if (state.at[plug] === plug) continue;
    const other = state.at.indexOf(plug);
    [state.at[plug], state.at[other]] = [state.at[other], state.at[plug]];
  }
  if (crossings(state.holes, state.edges, state.at).n === 0) state.solved = true;
}

export function view(state) {
  const { n, bad } = crossings(state.holes, state.edges, state.at);
  return {
    tier: state.tier,
    board: BOARD,
    holes: state.holes,
    edges: state.edges,
    at: state.at,
    crossings: n,
    bad,
    moves: state.moves,
    restarts: state.restarts,
    solved: state.solved,
    start: state.start,
  };
}

export default { type: 'patchpanel', name: 'Patch Panel', wo: 'WO-02', TIERS, generate, apply, progress, view, devSolve };
