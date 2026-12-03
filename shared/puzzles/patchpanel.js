// WO-02 Patch Panel: plugs sit in fixed holes on a pegboard, joined by cables.
// Click two plugs to swap their holes. Solved when no two cables cross.
//
// Playtest change: no free dragging. The holes are fixed; the only move is a
// swap, so the puzzle is a permutation search instead of a doodle.
import { rng } from '../rng.js';

export const BOARD = { w: 720, h: 460 };

export const TIERS = {
  easy: { plugs: 8, minSwaps: 3, label: 'Easy' },
  medium: { plugs: 10, minSwaps: 5, label: 'Medium' },
  hard: { plugs: 12, minSwaps: 7, label: 'Hard' },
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

// Playtest change: holes used to snap to the pegboard's 30 px grid, which
// lined plugs up in rows and columns, so a cable running along a row could
// not be told from one ending halfway. Holes are now jittered and then nudged
// apart until no hole sits close to the straight run between two others (as
// far as the board allows: every pair of holes can end up joined by some
// cable). On top of that, the cables actually on the board at the start, and
// in the solution, must keep well clear of every plug they don't end at.
const MARGIN = { x: 62, y: 56 };
export const CABLE_CLEAR = 30; // board units: a cable's gap to plugs it doesn't end at

// The worst near-collinear triple: the smallest gap between a hole and the
// straight run between two other holes. Board units.
export function collinearity(holes) {
  let m = Infinity;
  const n = holes.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = 0; k < n; k++) if (k !== i && k !== j) m = Math.min(m, segDist(holes[k], holes[i], holes[j]));
    }
  }
  return m;
}

// Smallest gap between a cable, as plugged in `at`, and a plug it doesn't end at.
export function cableClearance(holes, edges, at) {
  let m = Infinity;
  for (const [a, b] of edges) {
    const A = holes[at[a]];
    const B = holes[at[b]];
    for (let h = 0; h < holes.length; h++) if (h !== at[a] && h !== at[b]) m = Math.min(m, segDist(holes[h], A, B));
  }
  return m;
}

function layoutScore(h, spacing) {
  let m = collinearity(h);
  for (let i = 0; i < h.length; i++) {
    for (let j = i + 1; j < h.length; j++) {
      const d = Math.hypot(h[i].x - h[j].x, h[i].y - h[j].y);
      if (d < spacing) m = Math.min(m, d - spacing);
    }
  }
  return m;
}

function placeHoles(r, N) {
  const { w: W, h: H } = BOARD;
  const spacing = N > 10 ? 100 : N > 8 ? 110 : 125;
  const clampX = (x) => Math.min(W - MARGIN.x, Math.max(MARGIN.x, x));
  const clampY = (y) => Math.min(H - MARGIN.y, Math.max(MARGIN.y, y));
  const h = Array.from({ length: N }, () => ({ x: r.float(MARGIN.x, W - MARGIN.x), y: r.float(MARGIN.y, H - MARGIN.y) }));
  let score = layoutScore(h, spacing);
  // Hill climb: jiggle one hole at a time, keep it if the worst gap didn't shrink.
  let step = 70;
  for (let it = 0; it < 2400; it++) {
    const i = r.int(N);
    const old = h[i];
    h[i] = { x: clampX(old.x + r.float(-step, step)), y: clampY(old.y + r.float(-step, step)) };
    const s2 = layoutScore(h, spacing);
    if (s2 >= score) score = s2;
    else h[i] = old;
    if (it % 300 === 299) step = Math.max(5, step * 0.8);
  }
  return h.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
}

export const GEN = 2; // bump when generate() changes layouts; unsolved saves regenerate

export function generate(seed, tier) {
  const cfg = TIERS[tier] ?? TIERS.easy;
  const r = rng(seed);
  const N = cfg.plugs;
  const holes = placeHoles(r, N);

  // Cables: a planar graph on the solved layout (plug i in hole i). Greedy
  // shortest non-crossing edges, max degree 4.
  const cand = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) cand.push([i, j, Math.hypot(holes[i].x - holes[j].x, holes[i].y - holes[j].y)]);
  cand.sort((a, b) => a[2] - b[2]);
  const deg = new Array(N).fill(0);
  const edges = [];
  const target = Math.round(N * 1.5);
  const nearOther = (i, j) => holes.some((h, k) => k !== i && k !== j && segDist(h, holes[i], holes[j]) < CABLE_CLEAR);
  for (const [i, j] of cand) {
    if (deg[i] >= 4 || deg[j] >= 4) continue;
    if (nearOther(i, j)) continue;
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
  // tangled, far from the known solution, not solvable in 1-2 swaps, and no
  // cable runs close past a plug it doesn't end at. If no draw manages the
  // last part, take the valid one whose cables keep the widest berth.
  let at = null;
  let best = null;
  let bestClear = -1;
  let fallback = null;
  for (let t = 0; t < 3000 && !at; t++) {
    const p = r.shuffle(holes.map((_, i) => i));
    const c = crossings(holes, edges, p).n;
    if (c === 0) continue;
    fallback ??= p;
    if (c < N / 2 || swapDistance(p) < cfg.minSwaps) continue;
    const clear = cableClearance(holes, edges, p);
    if (clear <= bestClear) continue;
    if (solvableWithin2(holes, edges, p)) continue;
    best = p;
    bestClear = clear;
    if (clear >= CABLE_CLEAR) at = p;
  }
  at ??= best ?? fallback;

  return { gen: GEN, tier, holes, edges, initial: at.slice(), at, moves: 0, restarts: 0, solved: false, start: crossings(holes, edges, at).n };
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

export default { type: 'patchpanel', name: 'Patch Panel', wo: 'WO-02', gen: GEN, TIERS, generate, apply, progress, view, devSolve };
