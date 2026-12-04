// WO-01 Decanting Rack: pour the top layer of one vial onto a matching colour
// or into an empty vial until every vial holds a single colour.
//
// Playtest changes: no undo, only restart. In the "hidden" tier, layers start
// unknown and a layer, once seen, stays known for good (even after a restart),
// because knowledge belongs to the layer, not to the slot it sits in.
import { rng } from '../rng.js';

export const CAP = 4;

export const TIERS = {
  easy: { colours: 4, empty: 2, hidden: false, label: 'Easy' },
  medium: { colours: 6, empty: 2, hidden: false, label: 'Medium' },
  hard: { colours: 8, empty: 2, hidden: false, label: 'Hard' },
  hidden: { colours: 6, empty: 2, hidden: true, label: 'Hidden layers' },
};

// Colour indices are shared with the client palette (public/js/puzzles/palette.js).
// A layer is { id, c }: id is its identity (for "stays revealed"), c its colour.

const isDone = (v) => v.every((x) => x.length === 0 || (x.length === CAP && x.every((l) => l.c === x[0].c)));
const top = (x) => x[x.length - 1];

function canPour(v, a, b) {
  return a !== b && v[a].length > 0 && v[b].length < CAP && (v[b].length === 0 || top(v[b]).c === top(v[a]).c);
}

function pour(v, a, b) {
  const c = top(v[a]).c;
  const moved = [];
  while (v[a].length && top(v[a]).c === c && v[b].length < CAP) {
    const l = v[a].pop();
    v[b].push(l);
    moved.push(l.id);
  }
  return moved;
}

// The same rule on a client view (colour arrays; tops are never hidden).
export function canPourView(vials, cap, a, b) {
  const A = vials[a];
  const B = vials[b];
  if (!A || !B || a === b || !A.length || B.length >= cap) return false;
  return B.length === 0 || B[B.length - 1] === A[A.length - 1];
}

// Depth-first solver used to make sure generated racks are solvable.
// Returns the list of [from, to] pours, or null.
export function solvePath(v0, limit) {
  const seen = new Set();
  let nodes = 0;
  const path = [];
  const key = (v) => v.map((x) => x.map((l) => l.c).join(',')).sort().join('|');
  const dfs = (v) => {
    if (isDone(v)) return true;
    if (++nodes > limit) return false;
    const k = key(v);
    if (seen.has(k)) return false;
    seen.add(k);
    for (let a = 0; a < v.length; a++) {
      for (let b = 0; b < v.length; b++) {
        if (!canPour(v, a, b)) continue;
        // Moving a single-colour vial into an empty one never helps.
        if (!v[b].length && v[a].every((l) => l.c === v[a][0].c)) continue;
        const n = v.map((x) => x.slice());
        pour(n, a, b);
        path.push([a, b]);
        if (dfs(n)) return true;
        path.pop();
      }
    }
    return false;
  };
  return dfs(v0.map((x) => x.slice())) ? path : null;
}

export function generate(seed, tier) {
  const cfg = TIERS[tier] ?? TIERS.easy;
  const r = rng(seed);
  // Pick a random subset of the 8 palette colours so racks look different.
  const palette = r.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, cfg.colours);
  // Every rack should take a similar effort: solvable, and at most one pair of
  // same-colour neighbours anywhere at the start (no half-sorted racks, no
  // vial that arrives already complete). About a quarter of shuffles pass.
  let vials = null;
  let fallback = null;
  let last = null;
  for (let attempt = 0; attempt < 200 && !vials; attempt++) {
    const layers = [];
    for (const c of palette) for (let i = 0; i < CAP; i++) layers.push(c);
    r.shuffle(layers);
    let id = 0;
    const v = [];
    for (let i = 0; i < cfg.colours; i++) v.push(layers.slice(i * CAP, i * CAP + CAP).map((c) => ({ id: id++, c })));
    for (let i = 0; i < cfg.empty; i++) v.push([]);
    last = v;
    const mixed = pairs(v) <= 1;
    if (!mixed && fallback) continue; // only worth a solver run if it could be used
    if (isDone(v) || !solvePath(v, 40000)) continue;
    if (mixed) vials = v;
    else fallback = v;
  }
  vials ??= fallback;
  if (!vials) {
    // Never seen in testing; ship the last shuffle rather than nothing.
    console.warn(`decanting: no solvable rack for seed ${seed} (${tier})`);
    vials = last;
  }
  const state = {
    tier,
    hidden: cfg.hidden,
    initial: vials.map((x) => x.map((l) => ({ ...l }))),
    vials,
    seen: [], // layer ids that have been revealed (only used when hidden)
    moves: 0,
    restarts: 0,
    solved: false,
  };
  reveal(state);
  return state;
}

// Mark every top layer as seen.
function reveal(state) {
  if (!state.hidden) return;
  const seen = new Set(state.seen);
  for (const x of state.vials) if (x.length) seen.add(top(x).id);
  state.seen = [...seen];
}

// move = { op: 'pour', from, to } | { op: 'restart' }
// Returns { ok, error?, moved? }.
export function apply(state, move) {
  if (state.solved) return { ok: false, error: 'solved' };
  if (move?.op === 'restart') {
    state.vials = state.initial.map((x) => x.map((l) => ({ ...l })));
    state.moves = 0;
    state.restarts++;
    reveal(state);
    return { ok: true };
  }
  if (move?.op !== 'pour') return { ok: false, error: 'bad op' };
  const { from, to } = move;
  const n = state.vials.length;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n) {
    return { ok: false, error: 'bad vial' };
  }
  if (!canPour(state.vials, from, to)) return { ok: false, error: "That pour won't land there." };
  const moved = pour(state.vials, from, to);
  // Every layer that moved has shown its colour, so it is known from now on.
  if (state.hidden) state.seen = [...new Set([...state.seen, ...moved])];
  reveal(state);
  state.moves++;
  if (isDone(state.vials)) state.solved = true;
  return { ok: true, moved };
}

// True when no pour is possible and the rack isn't solved: time to restart.
export function stuck(state) {
  if (state.solved) return false;
  const v = state.vials;
  for (let a = 0; a < v.length; a++) for (let b = 0; b < v.length; b++) if (canPour(v, a, b)) return false;
  return true;
}

// Rough 0..1 progress: adjacent same-colour layer pairs, relative to the start.
function pairs(v) {
  let n = 0;
  for (const x of v) for (let i = 1; i < x.length; i++) if (x[i].c === x[i - 1].c) n++;
  return n;
}

export function progress(state) {
  if (state.solved) return 1;
  const total = state.initial.reduce((n, x) => n + x.length, 0);
  const max = total - total / CAP; // CAP - 1 pairs per colour
  const p0 = pairs(state.initial);
  return Math.max(0, Math.min(0.95, (pairs(state.vials) - p0) / Math.max(1, max - p0)));
}

// Dev helper: play the first `fraction` of a solution from the current state.
export function devSolve(state, fraction) {
  const path = solvePath(state.vials, 400000);
  if (!path) return;
  const k = fraction >= 1 ? path.length : Math.floor(path.length * fraction);
  for (let i = 0; i < k; i++) apply(state, { op: 'pour', from: path[i][0], to: path[i][1] });
}

// What the player's client is allowed to see: colours of unseen layers are -1.
export function view(state) {
  const seen = new Set(state.seen);
  return {
    tier: state.tier,
    cap: CAP,
    hidden: state.hidden,
    vials: state.vials.map((x) => x.map((l) => (state.hidden && !seen.has(l.id) ? -1 : l.c))),
    moves: state.moves,
    restarts: state.restarts,
    solved: state.solved,
    stuck: stuck(state),
  };
}

// What everyone sees of a finished rack: one colour per vial (-1 for an empty
// one), so the rack left standing is the rack that was solved. A rack still
// being worked shows the stock mess instead, so there is no look until then.
export function look(state) {
  if (!state.solved) return undefined;
  return state.vials.map((x) => (x.length ? x[0].c : -1));
}

// `lookIfSolved`: a rack nobody has generated yet is unsolved, so the server
// need not deal it just to learn that it has no look.
export default { type: 'decanting', name: 'Decanting Rack', wo: 'WO-01', TIERS, generate, apply, progress, view, stuck, devSolve, look, lookIfSolved: true };
