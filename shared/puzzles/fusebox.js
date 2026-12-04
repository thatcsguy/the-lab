// WO-14 Fuse Box: Lights Out on a wall-mounted breaker panel. Each switch
// flips its own lamp and the lamps it is wired to; the box is fixed when every
// lamp is lit.
//
// Normal boxes (3x3, 4x4, 5x5) are wired to their orthogonal neighbours.
// Chaotic boxes are the rare heavy panels that power a big feature of the room.
// The prototype wired each switch to 2-3 random switches anywhere on the board,
// which played as noise. Here the "odd" wiring is still odd but deducible:
//   - every link is a king or knight move (|dx|,|dy| <= 2, never (2,0), (0,2)
//     or (2,2)), at most one of a switch's links an orthogonal neighbour, so
//     it never reads as the normal pattern;
//   - each switch drives 1 to 3 other lamps and each lamp is driven by at most
//     3 other switches, so a lamp's feeders can be read off the board;
//   - the wiring follows a hidden order of the switches: a switch mostly
//     drives lamps of switches later in that order. So the lamp of the first
//     switch is a "feeder" lamp that only its own switch drives, and once a
//     lamp's other feeders are settled its own switch is forced. "Hover a dark
//     lamp, find its one unsettled feeder" settles 8 to 12 of the 16 switches;
//   - a few links run against the order. They are the branch points: at least
//     once the chain stalls and you have to compare two lamps that share all
//     but one unsettled feeder (that one is then forced). With those steps
//     every switch can be deduced, so there is exactly one solution (the
//     toggle matrix is full rank over GF(2));
//   - the scramble is 5-6 presses deep and at least one feeder lamp starts
//     dark, so there is always a forced first move;
//   - the wiring is drawn on the board: hover a switch for where it goes, hover
//     a lamp for what feeds it, and switches that are up keep their traces lit.
//
// Scrambles always press switches starting from all-lit, so every box is
// solvable. The 4x4 and 5x5 neighbour matrices are singular over GF(2)
// (nullity 4 and 2): several press sets fix the same board, so `par` is the
// lightest one over the null space, and the scramble is redrawn until par
// lands in the tier's range.
import { rng } from '../rng.js';

// Bumped when the generator changes: unsolved saved boxes are dealt again.
export const GEN = 3;

export const TIERS = {
  small: { n: 3, par: [3, 4], label: '3x3' },
  medium: { n: 4, par: [5, 6], label: '4x4' },
  large: { n: 5, par: [7, 9], label: '5x5' },
  chaotic: { n: 4, par: [5, 6], chaotic: true, label: '4x4 odd wiring' },
};

const ORTHO = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const ODD = [
  ...ORTHO,
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
];

export function popcount(m) {
  let c = 0;
  while (m) {
    m &= m - 1;
    c++;
  }
  return c;
}

export function neighbourLinks(n) {
  const out = [];
  for (let i = 0; i < n * n; i++) {
    const x = i % n;
    const y = Math.floor(i / n);
    out.push(ORTHO.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => b * n + a));
  }
  return out;
}

// Bit mask of the lamps switch i flips (itself plus its links).
export function masksOf(links) {
  return links.map((l, i) => l.reduce((m, j) => m | (1 << j), 1 << i));
}

// Gaussian elimination over GF(2) on the switch masks. Returns the rank, a
// basis of the null space (press sets that change nothing) and a solver.
export function analyse(masks) {
  const basis = []; // { v, combo, pivot }
  const nullSpace = [];
  masks.forEach((m, i) => {
    let v = m;
    let combo = 1 << i;
    for (const b of basis) {
      if (v & b.pivot) {
        v ^= b.v;
        combo ^= b.combo;
      }
    }
    if (!v) nullSpace.push(combo);
    else basis.push({ v, combo, pivot: v & -v });
  });
  // Press set (mask of switches) that flips exactly `target`, or -1.
  const solve = (target) => {
    let v = target;
    let combo = 0;
    for (const b of basis) {
      if (v & b.pivot) {
        v ^= b.v;
        combo ^= b.combo;
      }
    }
    return v ? -1 : combo;
  };
  return { rank: basis.length, nullSpace, solve };
}

// The lightest press set that flips exactly `dark` (all lamps lit afterwards).
export function minSolution(masks, dark, an = analyse(masks)) {
  const s0 = an.solve(dark);
  if (s0 < 0) return -1;
  let best = s0;
  const k = an.nullSpace.length;
  for (let c = 1; c < 1 << k; c++) {
    let s = s0;
    for (let b = 0; b < k; b++) if (c & (1 << b)) s ^= an.nullSpace[b];
    if (popcount(s) < popcount(best)) best = s;
  }
  return best;
}

// Lamps that only their own switch drives.
export function feeders(links) {
  const fed = new Set(links.flat());
  return links.map((_, j) => j).filter((j) => !fed.has(j));
}

// How far a player gets by deduction alone. Each lamp gives one equation: the
// sum of its feeders' presses. `chain` is how many switches pure forced moves
// settle from the start (a lamp with exactly one unsettled feeder forces it);
// when that stalls, a branch point compares two lamps whose unsettled feeders
// differ by exactly one switch, which forces that one, and the chain goes on.
// `pairs` counts those branch points; `solved` is whether every switch gets
// settled this way.
export function deduction(links) {
  const T = links.length;
  const full = (1 << T) - 1;
  const rows = links.map((_, j) => 1 << j);
  links.forEach((l, i) => l.forEach((j) => (rows[j] |= 1 << i)));
  let done = 0;
  let chain = -1;
  let pairs = 0;
  for (;;) {
    let moved = false;
    for (const r of rows) {
      const open = r & ~done;
      if (open && popcount(open) === 1) {
        done |= open;
        moved = true;
      }
    }
    if (moved) continue;
    if (chain < 0) chain = popcount(done);
    if (done === full) break;
    let found = false;
    for (let a = 0; a < T && !found; a++) {
      for (let b = a + 1; b < T && !found; b++) {
        const open = (rows[a] ^ rows[b]) & ~done;
        if (open && popcount(open) === 1) {
          done |= open;
          found = true;
        }
      }
    }
    if (!found) break;
    pairs++;
  }
  return { chain, pairs, solved: done === full };
}

// Switches settled by pure forced moves from the start.
export const forcedChain = (links) => deduction(links).chain;

const CHAIN = [8, 12]; // forced moves before the first branch point
const CANDIDATES = 3; // fair wirings to choose from (the one with the most branch points wins)

// Chaotic wiring for an n x n box: see the header for the rules.
export function chaoticLinks(n, r) {
  const T = n * n;
  const plain = neighbourLinks(n);
  const near = (i) => {
    const x = i % n;
    const y = Math.floor(i / n);
    return ODD.map(([dx, dy]) => [x + dx, y + dy, Math.abs(dx) + Math.abs(dy) === 1])
      .filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n)
      .map(([a, b, orth]) => ({ j: b * n + a, orth }));
  };
  let best = null;
  let bestPairs = -1;
  let found = 0;
  for (let attempt = 0; attempt < 3000 && found < CANDIDATES; attempt++) {
    const order = r.shuffle([...Array(T).keys()]);
    const pos = [];
    order.forEach((i, k) => (pos[i] = k));
    const fan = new Array(T).fill(0);
    const links = new Array(T);
    const orthUsed = new Array(T).fill(false);
    let ok = true;
    for (const i of order) {
      const want = 1 + (r() < 0.6 ? 1 : 0) + (r() < 0.2 ? 1 : 0);
      const cand = near(i)
        .filter((c) => fan[c.j] < 3)
        .map((c) => ({ ...c, fwd: pos[c.j] > pos[i], key: fan[c.j] + r() * 1.5 + (c.orth ? 0.8 : 0) }))
        .sort((a, b) => a.key - b.key);
      const pick = [];
      for (const c of cand) {
        if (!c.fwd || pick.length >= want) continue;
        if (c.orth && orthUsed[i]) continue;
        if (c.orth) orthUsed[i] = true;
        pick.push(c.j);
      }
      // The tail of the order has nobody later nearby: one link back.
      if (!pick.length) {
        const back = cand.find((c) => !c.orth || !orthUsed[i]);
        if (!back) {
          ok = false;
          break;
        }
        if (back.orth) orthUsed[i] = true;
        pick.push(back.j);
      }
      for (const j of pick) fan[j]++;
      links[i] = pick;
    }
    if (!ok) continue;
    // One deliberate link against the order: a branch point.
    for (const i of r.shuffle([...Array(T).keys()])) {
      if (links[i].length >= 3) continue;
      const back = near(i).filter((c) => pos[c.j] < pos[i] && fan[c.j] < 3 && !links[i].includes(c.j) && !(c.orth && orthUsed[i]));
      if (!back.length) continue;
      const c = back[r.int(back.length)];
      if (c.orth) orthUsed[i] = true;
      links[i].push(c.j);
      fan[c.j]++;
      break;
    }
    links.forEach((l) => l.sort((a, b) => a - b));
    if (links.every((l, i) => l.join() === plain[i].join())) continue;
    const d = deduction(links);
    if (!d.solved || d.pairs < 1 || d.chain < CHAIN[0] || d.chain > CHAIN[1]) continue;
    if (analyse(masksOf(links)).rank !== T) continue; // implied by `solved`; belt and braces
    found++;
    if (d.pairs > bestPairs) {
      best = links;
      bestPairs = d.pairs;
    }
  }
  if (!best) throw new Error('fusebox: no fair chaotic wiring found');
  return best;
}

function bitsToArray(m, T) {
  return Array.from({ length: T }, (_, i) => (m >> i) & 1);
}

export function generate(seed, tier) {
  const cfg = TIERS[tier] ?? TIERS.small;
  const r = rng(seed);
  const n = cfg.n;
  const T = n * n;
  const links = cfg.chaotic ? chaoticLinks(n, r) : neighbourLinks(n);
  const masks = masksOf(links);
  const an = analyse(masks);
  const [lo, hi] = cfg.par;
  // Chaotic boxes: at least one feeder lamp starts dark, so there is a forced
  // first move to find (the solution is unique, so a dark feeder must be pressed).
  const feedMask = cfg.chaotic ? feeders(links).reduce((m, j) => m | (1 << j), 0) : 0;
  let dark = 0;
  let par = 0;
  let fallback = null;
  for (let t = 0; t < 2000; t++) {
    // Press k distinct switches from all-lit (k a little above par for the
    // singular boards, since some presses may cancel over the null space).
    const extra = an.nullSpace.length ? r.int(3) : 0;
    const k = lo + r.int(hi - lo + 1) + extra;
    const picks = r.shuffle([...Array(T).keys()]).slice(0, Math.min(T, k));
    const d = picks.reduce((m, i) => m ^ masks[i], 0);
    if (!d) continue;
    const best = popcount(minSolution(masks, d, an));
    // Never nearly finished: at least a few lamps dark.
    const darkN = popcount(d);
    if (darkN < Math.min(4, T - 2)) continue;
    fallback ??= { d, best };
    if (best < lo || best > hi) continue;
    if (feedMask && popcount(d & feedMask) < 1) continue;
    dark = d;
    par = best;
    break;
  }
  if (!dark) ({ d: dark, best: par } = fallback);
  const lit = bitsToArray(~dark & ((1 << T) - 1), T);
  return { gen: GEN, tier, n, chaotic: !!cfg.chaotic, links, initial: lit.slice(), lit, flips: new Array(T).fill(0), par, moves: 0, restarts: 0, solved: false };
}

function press(state, i) {
  state.lit[i] ^= 1;
  for (const j of state.links[i]) state.lit[j] ^= 1;
  state.flips[i] ^= 1;
}

// move = { op: 'press', i } | { op: 'restart' }
export function apply(state, move) {
  if (state.solved) return { ok: false, error: 'solved' };
  if (move?.op === 'restart') {
    state.lit = state.initial.slice();
    state.flips = state.flips.map(() => 0);
    state.moves = 0;
    state.restarts++;
    return { ok: true };
  }
  if (move?.op !== 'press') return { ok: false, error: 'bad op' };
  const { i } = move;
  if (!Number.isInteger(i) || i < 0 || i >= state.lit.length) return { ok: false, error: 'bad switch' };
  press(state, i);
  state.moves++;
  if (state.lit.every((v) => v)) state.solved = true;
  return { ok: true };
}

export function litCount(state) {
  return state.lit.reduce((a, b) => a + b, 0);
}

// Coarse progress says only "untouched", "someone is on it" and "fixed". The
// share of lamps lit would be misleading: one press can light most of a
// board, and the count goes down and up again on the way to the solution.
export const TOUCHED = 0.2;
export function progress(state) {
  if (state.solved) return 1;
  if (!state.moves && !state.restarts) return 0;
  return TOUCHED;
}

// Dev helper: press a share of the lightest solution.
export function devSolve(state, fraction) {
  if (state.solved) return;
  const T = state.lit.length;
  const dark = state.lit.reduce((m, v, i) => (v ? m : m | (1 << i)), 0);
  const sol = minSolution(masksOf(state.links), dark);
  if (sol < 0) return;
  const presses = [...Array(T).keys()].filter((i) => (sol >> i) & 1);
  const k = fraction >= 1 ? presses.length : Math.max(1, Math.floor(presses.length * fraction));
  for (const i of presses.slice(0, k)) press(state, i);
  state.moves += k;
  if (state.lit.every((v) => v)) state.solved = true;
}

export function view(state) {
  return {
    tier: state.tier,
    n: state.n,
    chaotic: state.chaotic,
    links: state.links,
    lit: state.lit,
    flips: state.flips,
    moves: state.moves,
    restarts: state.restarts,
    solved: state.solved,
  };
}

// What everyone else sees of the box from across the room: which lamps are
// lit, as a bit mask (at most 25 bits). Sent with the coarse station updates.
export function look(state) {
  return state.lit.reduce((m, v, i) => (v ? m | (1 << i) : m), 0);
}

export default { type: 'fusebox', name: 'Fuse Box', wo: 'WO-14', gen: GEN, TIERS, generate, apply, progress, view, devSolve, look };
