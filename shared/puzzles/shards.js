// WO-04 Shard Table: a smashed piece of glassware lies in shards. Drag each
// shard into the dashed outline; it snaps when it's close and the right way
// up. On the rotated tier, a click (without dragging) turns a shard 90°.
//
// The drag itself is local to the client. Only drops are sent, and the server
// decides whether a drop snaps into place.
import { rng } from '../rng.js';

// Glassware is drawn in a 200 x 260 box and scaled up by SCALE.
export const SCALE = 1.5;
export const BOARD = { w: 1000, h: 560 };
export const TARGET = { x: 50, y: 110 }; // top-left of the scaled outline box
export const SNAP = 24;

export const TIERS = {
  easy: { cols: 3, rows: 3, rotate: false, label: 'Easy' },
  medium: { cols: 4, rows: 4, rotate: false, label: 'Medium' },
  hard: { cols: 4, rows: 5, rotate: true, label: 'Rotated' },
};

// Glassware outlines as polygons inside a 200 x 260 box.
function arc(cx, cy, r, a0, a1, steps) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

const RAW_SHAPES = {
  erlenmeyer: [
    [84, 10], [116, 10], [116, 20], [112, 20], [112, 95], [186, 228],
    ...arc(176, 238, 12, -0.6, Math.PI / 2, 5),
    [24, 250],
    ...arc(24, 238, 12, Math.PI / 2, Math.PI + 0.6, 5),
    [88, 95], [88, 20], [84, 20],
  ],
  beaker: [
    [12, 14], [34, 24], [34, 236],
    ...arc(52, 236, 18, Math.PI, Math.PI / 2, 5),
    [150, 254],
    ...arc(150, 236, 18, Math.PI / 2, 0, 5),
    [168, 24], [188, 14],
  ],
  roundFlask: [
    [84, 8], [116, 8], [116, 20], [111, 20], [111, 105],
    ...arc(100, 178, 74, -1.42, Math.PI + 1.42, 28),
    [89, 105], [89, 20], [84, 20],
  ],
  cylinder: [
    [40, 6], [160, 6], [160, 18], [146, 18], [146, 222], [176, 232], [176, 254], [24, 254], [24, 232], [54, 222], [54, 18], [40, 18],
  ],
};

export const SHAPES = Object.fromEntries(
  Object.entries(RAW_SHAPES).map(([k, pts]) => [k, pts.map(([x, y]) => [Math.round(x * SCALE * 10) / 10, Math.round(y * SCALE * 10) / 10])]),
);

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function generate(seed, tier) {
  const cfg = TIERS[tier] ?? TIERS.easy;
  const r = rng(seed);
  const shapeName = r.pick(Object.keys(SHAPES));
  const shape = SHAPES[shapeName];
  const { cols, rows } = cfg;
  const cw = (200 * SCALE) / cols;
  const ch = (260 * SCALE) / rows;

  // Jittered lattice; edge vertices stay on the box so pieces tile it.
  const V = [];
  for (let j = 0; j <= rows; j++) {
    V[j] = [];
    for (let i = 0; i <= cols; i++) {
      const edgeX = i === 0 || i === cols;
      const edgeY = j === 0 || j === rows;
      V[j][i] = [
        round(i * cw + (edgeX ? 0 : (r() - 0.5) * cw * 0.6)),
        round(j * ch + (edgeY ? 0 : (r() - 0.5) * ch * 0.6)),
      ];
    }
  }

  // Keep cells that overlap the glass enough to be a real shard.
  const pieces = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const poly = [V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]];
      let inside = 0;
      let sx = 0;
      let sy = 0;
      for (let a = 0; a < 10; a++) {
        for (let b = 0; b < 10; b++) {
          const u = (a + 0.5) / 10;
          const w = (b + 0.5) / 10;
          const tx = poly[0][0] + (poly[1][0] - poly[0][0]) * u;
          const ty = poly[0][1] + (poly[1][1] - poly[0][1]) * u;
          const bx = poly[3][0] + (poly[2][0] - poly[3][0]) * u;
          const by = poly[3][1] + (poly[2][1] - poly[3][1]) * u;
          const x = tx + (bx - tx) * w;
          const y = ty + (by - ty) * w;
          if (pointInPoly(x, y, shape)) {
            inside++;
            sx += x;
            sy += y;
          }
        }
      }
      if (inside >= 5) pieces.push({ poly, cx: round(sx / inside), cy: round(sy / inside) });
    }
  }

  // Scatter the shards across the right-hand side of the table.
  const cells = scatterCells(r, pieces.length);
  const pos = pieces.map((p, i) => scatter(r, p, cfg.rotate, cells[i]));
  return {
    tier,
    shape: shapeName,
    rotate: cfg.rotate,
    pieces,
    initial: pos.map((p) => ({ ...p })),
    pos,
    moves: 0,
    restarts: 0,
    solved: false,
  };
}

// A shuffled, jittered grid over the right-hand side of the table, one cell
// per shard, so loose shards start apart instead of piled on each other.
const SCATTER = { minX: 480, maxX: BOARD.w - 70, minY: 70, maxY: BOARD.h - 70 };
function scatterCells(r, n) {
  const w = SCATTER.maxX - SCATTER.minX;
  const h = SCATTER.maxY - SCATTER.minY;
  const cols = Math.max(1, Math.round(Math.sqrt((n * w) / h)));
  const rows = Math.ceil(n / cols);
  const cw = w / cols;
  const ch = h / rows;
  const cells = [];
  for (let a = 0; a < rows; a++) for (let b = 0; b < cols; b++) cells.push({ x: SCATTER.minX + (b + 0.5) * cw, y: SCATTER.minY + (a + 0.5) * ch, jx: cw * 0.18, jy: ch * 0.18 });
  return r.shuffle(cells);
}

function scatter(r, p, rotate, c) {
  // Offset so the piece's centroid lands in its cell.
  const x = round(c.x + r.float(-c.jx, c.jx) - p.cx);
  const y = round(c.y + r.float(-c.jy, c.jy) - p.cy);
  return { x, y, rot: rotate ? r.int(4) * 90 : 0, lock: false };
}

function round(n) {
  return Math.round(n * 10) / 10;
}

// move = { op: 'drop', i, x, y, rot } | { op: 'restart' }
export function apply(state, move) {
  if (state.solved) return { ok: false, error: 'solved' };
  if (move?.op === 'restart') {
    state.pos = state.initial.map((p) => ({ ...p }));
    state.moves = 0;
    state.restarts++;
    return { ok: true };
  }
  if (move?.op !== 'drop') return { ok: false, error: 'bad op' };
  const { i, x, y } = move;
  const rot = state.rotate ? move.rot : 0;
  const piece = state.pieces[i];
  const p = state.pos[i];
  if (!piece || !p || p.lock) return { ok: false, error: 'bad shard' };
  if (![x, y, rot].every(Number.isFinite) || rot % 90 !== 0) return { ok: false, error: 'bad drop' };
  // Keep the centroid on the table.
  const cx = Math.max(10, Math.min(BOARD.w - 10, x + piece.cx));
  const cy = Math.max(10, Math.min(BOARD.h - 10, y + piece.cy));
  p.x = round(cx - piece.cx);
  p.y = round(cy - piece.cy);
  p.rot = ((rot % 360) + 360) % 360;
  let snapped = false;
  if (p.rot === 0 && Math.abs(p.x - TARGET.x) < SNAP && Math.abs(p.y - TARGET.y) < SNAP) {
    p.x = TARGET.x;
    p.y = TARGET.y;
    p.lock = true;
    snapped = true;
  }
  state.moves++;
  if (state.pos.every((q) => q.lock)) state.solved = true;
  return { ok: true, snapped };
}

export function progress(state) {
  if (state.solved) return 1;
  return state.pos.filter((p) => p.lock).length / state.pos.length;
}

// Dev helper: lock a share of the shards into place.
export function devSolve(state, fraction) {
  const n = state.pos.length;
  const k = fraction >= 1 ? n : Math.floor(n * fraction);
  for (let i = 0; i < k; i++) Object.assign(state.pos[i], { x: TARGET.x, y: TARGET.y, rot: 0, lock: true });
  if (state.pos.every((q) => q.lock)) state.solved = true;
}

export function view(state) {
  return {
    tier: state.tier,
    board: BOARD,
    target: TARGET,
    shape: SHAPES[state.shape],
    rotate: state.rotate,
    pieces: state.pieces,
    pos: state.pos,
    moves: state.moves,
    restarts: state.restarts,
    solved: state.solved,
  };
}

export default { type: 'shards', name: 'Shard Table', wo: 'WO-04', TIERS, generate, apply, progress, view, devSolve };
