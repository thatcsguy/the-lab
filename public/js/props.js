// Station props, one set per puzzle type. Each layer is a merged geometry
// rendered as an InstancedMesh across all stations of that type:
//   base    always visible
//   mess    three layers that disappear as progress passes 3/10, 6/10 and solved
//   clean   appears when the station is solved
//   glow    optional unlit layer (light-table tops)
// Props face local +z (towards the player) and sit on the floor at y = 0.
import { Kit } from './geom.js';
import { PALETTE } from '/shared/puzzles/palette.js';
import { rng } from '/shared/rng.js';
import { FUSE } from '/shared/layout/templates.js';

const C = PALETTE.map((p) => p.hex);
const GLASS = '#d8f3ff';
const WOOD = '#9a6a3f';
const WOOD_DARK = '#6e4a2b';
const STEEL = '#8d99a6';
const STEEL_DARK = '#3b4552';

// Where the progress beacon sits for each type (local coords).
export const BEACON = {
  decanting: { x: 0.62, z: -0.3, y0: 0.95, top: 2.1 },
  patchpanel: { x: 0.32, z: -0.1, y0: 1.8, top: 2.15 },
  shards: { x: 0.6, z: -0.36, y0: 0.9, top: 1.65 },
  // fuse boxes: on the right shoulder of the cabinet, clear of the caged lamp above it
  fusebox: { x: 0.36, z: 0.0, y0: FUSE.normal.y0 + FUSE.normal.h - 0.12, top: FUSE.normal.y0 + FUSE.normal.h + 0.02 },
  fuseboxBig: { x: 0.54, z: 0.0, y0: FUSE.big.y0 + FUSE.big.h - 0.16, top: FUSE.big.y0 + FUSE.big.h + 0.02 },
};

// Which prop set a station uses: fuse boxes come in one prop per grid size,
// and the chaotic ones are bigger, heavier panels.
export const propKey = (s) => {
  if (s.type !== 'fusebox') return s.type;
  return s.tier === 'chaotic' ? 'fuseboxBig' : `fusebox${FUSE_N[s.tier] ?? 4}`;
};

function decanting() {
  const y0 = 0.95; // island top
  const r = rng(11);
  const tubesX = [-0.4, -0.24, -0.08, 0.08, 0.24, 0.4];

  const base = new Kit()
    .box(1.06, 0.05, 0.3, WOOD, { y: y0 })
    .box(0.05, 0.36, 0.3, WOOD_DARK, { x: -0.53, y: y0 })
    .box(0.05, 0.36, 0.3, WOOD_DARK, { x: 0.53, y: y0 })
    .box(1.1, 0.04, 0.3, WOOD, { y: y0 + 0.3 });
  // Glass tubes (the part above the liquid) and corks.
  for (const x of tubesX) {
    base.cyl(0.058, 0.058, 0.12, GLASS, { x, y: y0 + 0.33 }, 10);
    base.cyl(0.05, 0.045, 0.05, '#c79a64', { x, y: y0 + 0.45 }, 8);
  }

  // Mixed liquids (mess C, gone when solved) vs. sorted liquids (clean).
  const mixed = new Kit({ grade: false });
  const sorted = new Kit({ grade: false });
  tubesX.forEach((x, i) => {
    for (let k = 0; k < 4; k++) {
      mixed.cyl(0.056, 0.056, 0.07, C[(i * 3 + k * 5 + (k % 2)) % 8], { x, y: y0 + 0.05 + k * 0.07 }, 10);
      sorted.cyl(0.056, 0.056, 0.07, C[i], { x, y: y0 + 0.05 + k * 0.07 }, 10);
    }
    mixed.sphere(0.056, C[(i * 3) % 8], { x, y: y0 + 0.05, sy: 0.5 }, 10, 6);
    sorted.sphere(0.056, C[i], { x, y: y0 + 0.05, sy: 0.5 }, 10, 6);
  });
  // A tidy label card when solved.
  sorted.box(0.3, 0.12, 0.01, '#f4efe2', { x: -0.3, y: y0 + 0.08, z: 0.2, rx: -0.4 });

  // Mess A: puddles on the bench and the floor, drips down the bench front.
  const messA = new Kit()
    .disc(0.28, C[0], { x: 0.25, y: y0 + 0.006, z: 0.25, sz: 0.7 })
    .disc(0.5, C[3], { x: -0.3, y: 0.008, z: 0.95, sx: 1.2 })
    .disc(0.22, C[3], { x: 0.25, y: 0.009, z: 1.25 })
    .disc(0.12, C[1], { x: 0.55, y: 0.01, z: 0.75 })
    .box(0.06, 0.5, 0.01, C[0], { x: 0.3, y: y0 - 0.5, z: 0.455 })
    .box(0.05, 0.3, 0.01, C[3], { x: -0.35, y: y0 - 0.3, z: 0.455 });

  // Mess B: a knocked-over flask and a stray beaker with stirring rods.
  const messB = new Kit()
    .cyl(0.05, 0.16, 0.26, GLASS, { x: 0.0, y: y0 + 0.13, z: 0.27, rz: Math.PI / 2, center: true }, 12)
    .cyl(0.045, 0.045, 0.12, GLASS, { x: -0.19, y: y0 + 0.13, z: 0.27, rz: Math.PI / 2, center: true }, 8)
    .disc(0.2, C[4], { x: 0.12, y: y0 + 0.007, z: 0.3, sx: 1.4 })
    .cyl(0.08, 0.07, 0.16, GLASS, { x: -0.5, y: y0, z: 0.25 }, 12)
    .box(0.01, 0.01, 0.3, STEEL, { x: 0.45, y: y0 + 0.005, z: 0.3, ry: 0.6 })
    .box(0.01, 0.01, 0.3, STEEL, { x: 0.4, y: y0 + 0.005, z: 0.32, ry: -0.3 });

  // Mess C also carries a pile of dirty glassware on the floor.
  for (let i = 0; i < 3; i++) {
    mixed.cyl(0.05, 0.05, 0.2, GLASS, { x: -0.6 + r() * 0.3, y: 0.05, z: 0.7 + r() * 0.2, rz: Math.PI / 2, ry: r() * 3, center: true }, 8);
  }

  return { base: base.build(), mess: [messA.build(), messB.build(), mixed.build()], clean: sorted.build() };
}

// The cabinet body without its fixed sockets; also used by the live station.
export function patchCabinetKit() {
  const H = 1.8;
  return new Kit()
    .box(0.96, H - 0.08, 0.56, '#4b5b70', { y: 0.08 })
    .box(0.9, 0.08, 0.5, STEEL_DARK, { y: 0 })
    .box(0.98, 0.04, 0.58, '#5d6f86', { y: H - 0.04 })
    // pegboard face
    .box(0.8, 1.05, 0.02, '#d9c08f', { y: 0.55, z: 0.285 })
    .box(0.84, 0.04, 0.03, STEEL_DARK, { y: 0.53, z: 0.29 })
    .box(0.84, 0.04, 0.03, STEEL_DARK, { y: 1.6, z: 0.29 })
    // hazard label and a little status window
    .box(0.5, 0.08, 0.01, '#ffd23f', { y: 1.66, z: 0.285 })
    .box(0.12, 0.08, 0.012, '#1d2733', { x: 0.3, y: 1.66, z: 0.287 })
    // side vents
    .box(0.01, 0.3, 0.3, STEEL_DARK, { x: 0.485, y: 1.2 })
    .box(0.01, 0.3, 0.3, STEEL_DARK, { x: -0.485, y: 1.2 });
}

function patchpanel() {
  const base = patchCabinetKit();
  // Sockets on the pegboard.
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) base.cyl(0.022, 0.022, 0.02, '#3a2f24', { x: -0.3 + i * 0.2, y: 0.68 + j * 0.2, z: 0.3, rx: Math.PI / 2, center: true }, 8);

  const wild = [C[0], C[2], C[1], C[3], C[5], C[6]];
  // Mess A: heap of cable on the floor in front.
  const messA = new Kit();
  for (let i = 0; i < 7; i++) {
    messA.torus(0.22 + i * 0.05, 0.024, wild[i % wild.length], { x: -0.15 + (i % 3) * 0.15, y: 0.03 + i * 0.018, z: 0.75 + (i % 3) * 0.08, rx: Math.PI / 2 + (i - 3) * 0.1, ry: i }, Math.PI * 2, 20);
  }
  // loose ends snaking off across the floor
  messA.tube([[0.3, 0.03, 0.8], [0.7, 0.03, 1.0], [0.9, 0.03, 1.5], [0.6, 0.03, 1.9]], 0.022, C[0], {}, 16);
  messA.tube([[-0.3, 0.03, 0.8], [-0.8, 0.03, 1.1], [-0.7, 0.03, 1.6]], 0.022, C[2], {}, 14);
  // Mess B: spaghetti across the board.
  const messB = new Kit();
  const r = rng(7);
  for (let i = 0; i < 6; i++) {
    const pts = [];
    const x0 = -0.32 + r() * 0.64;
    const y0 = 0.7 + r() * 0.8;
    const x1 = -0.32 + r() * 0.64;
    const y1 = 0.7 + r() * 0.8;
    pts.push([x0, y0, 0.31], [(x0 + x1) / 2 + (r() - 0.5) * 0.6, Math.min(y0, y1) - 0.25 - r() * 0.3, 0.36 + r() * 0.08], [x1, y1, 0.31]);
    messB.tube(pts, 0.016, wild[i % wild.length], {}, 16);
  }
  // Mess C: cables spilling out of the top and dangling to the floor.
  const messC = new Kit()
    .tube([[0.3, 1.5, 0.31], [0.45, 1.2, 0.42], [0.42, 0.5, 0.45], [0.55, 0.02, 0.7]], 0.02, C[0], {}, 18)
    .tube([[-0.25, 1.3, 0.31], [-0.4, 0.9, 0.45], [-0.3, 0.3, 0.5], [-0.55, 0.02, 0.55]], 0.02, C[1], {}, 18)
    .tube([[0.0, 1.8, 0.1], [0.2, 2.0, 0.3], [0.4, 1.9, 0.5], [0.52, 1.3, 0.4]], 0.02, C[2], {}, 18)
    // a caution sign leaning on the cabinet
    .box(0.36, 0.42, 0.02, '#ffd23f', { x: -0.3, y: 0, z: 0.45, rx: -0.25 })
    .box(0.24, 0.05, 0.022, '#1d2733', { x: -0.3, y: 0.22, z: 0.448, rx: -0.25 });

  // Clean: the same kind of board the player solves. Straight green cables
  // between sockets, none crossing, with a plug in every socket they touch.
  const clean = new Kit();
  const sx = (i) => -0.3 + i * 0.2;
  const sy = (j) => 0.68 + j * 0.2;
  const touched = new Set();
  for (const j of [0, 2, 4]) {
    clean.tube([[sx(0), sy(j), 0.335], [sx(3), sy(j), 0.335]], 0.009, '#5fd35f', {}, 2);
    for (let i = 0; i < 4; i++) touched.add(`${i},${j}`);
  }
  for (const i of [0, 3]) {
    clean.tube([[sx(i), sy(0), 0.335], [sx(i), sy(4), 0.335]], 0.009, '#5fd35f', {}, 2);
    for (let j = 0; j < 5; j++) touched.add(`${i},${j}`);
  }
  for (const key of touched) {
    const [i, j] = key.split(',').map(Number);
    clean.cyl(0.021, 0.021, 0.035, '#f4efe2', { x: sx(i), y: sy(j), z: 0.3175, rx: Math.PI / 2, center: true }, 10);
  }
  clean.box(0.12, 0.08, 0.013, '#5fd35f', { x: 0.3, y: 1.66, z: 0.288 });

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build() };
}

function shardPoly(r, size) {
  const n = 3 + r.int(2);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.8;
    const d = size * (0.5 + r() * 0.6);
    pts.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  return pts;
}

function shards() {
  const H = 0.9;
  const base = new Kit();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) base.box(0.06, H - 0.05, 0.06, STEEL_DARK, { x: sx * 0.64, z: sz * 0.39 });
  base
    .box(1.4, 0.08, 0.9, '#5a6878', { y: H - 0.08 })
    .box(1.3, 0.04, 0.8, '#3b4552', { y: 0.2 })
    .box(1.44, 0.03, 0.06, '#7f8d9c', { y: H - 0.01, z: 0.42 })
    .box(1.44, 0.03, 0.06, '#7f8d9c', { y: H - 0.01, z: -0.42 })
    // a dustpan and brush hanging on the side
    .box(0.02, 0.22, 0.18, '#e0503a', { x: 0.71, y: 0.45 });

  // Unlit glowing glass top.
  const glow = new Kit({ grade: false }).box(1.24, 0.012, 0.74, '#a9c4cc', { y: H }); // dimmer than it was: the hall is dark

  const r = rng(5);
  const SHARD = '#bfe9ff';
  const messA = new Kit({ grade: false });
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = 0.55 + r() * 0.7;
    messA.shard(shardPoly(r, 0.06 + r() * 0.1), 0.012, i % 3 ? SHARD : '#ffffff', { x: Math.cos(a) * d * 1.2, y: 0.005, z: Math.sin(a) * d * 0.9 + 0.35 });
  }
  const messB = new Kit({ grade: false });
  for (let i = 0; i < 8; i++) messB.shard(shardPoly(r, 0.06 + r() * 0.05), 0.012, SHARD, { x: -0.5 + r(), y: H + 0.01, z: -0.25 + r() * 0.5 });
  // Mess C: the broken stub of the flask and a couple of big shards.
  const messC = new Kit({ grade: false })
    .cyl(0.12, 0.17, 0.1, SHARD, { x: -0.25, y: H + 0.01, z: -0.05 }, 12)
    .shard([[0, 0], [0.18, 0.05], [0.05, 0.16]], 0.012, SHARD, { x: 0.15, y: H + 0.01, z: 0.05 })
    .shard([[0, 0], [0.12, -0.1], [0.2, 0.08]], 0.012, SHARD, { x: 0.3, y: H + 0.01, z: -0.15 })
    .box(0.22, 0.01, 0.3, '#f4efe2', { x: 0.42, y: H + 0.01, z: 0.12, ry: 0.3 }); // "incident report"

  // Clean: the flask, whole again, with a ribbon of green liquid.
  const clean = new Kit({ grade: false })
    .cyl(0.06, 0.18, 0.26, SHARD, { x: -0.37, y: H + 0.01, z: 0.03 }, 16)
    .cyl(0.12, 0.18, 0.1, '#5fd35f', { x: -0.37, y: H + 0.012, z: 0.03, sx: 1.04, sz: 1.04 }, 16)
    .cyl(0.055, 0.055, 0.14, SHARD, { x: -0.37, y: H + 0.27, z: 0.03 }, 12)
    .torus(0.058, 0.012, '#e8f8ff', { x: -0.37, y: H + 0.41, z: 0.03, rx: Math.PI / 2 }, Math.PI * 2, 14);

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build(), glow: glow.build() };
}


// ---- Fuse boxes (wall-mounted) ---------------------------------------------------
// Local frame: the box's centre is at x = z = 0, its front faces +z, its back
// is at z = -d/2 and the wall is FUSE.standoff further back. y is from the floor.
const FUSE_BODY = '#b8743c'; // rust-orange sheet steel: easy to spot on a grey-green wall
const FUSE_BODY_BIG = '#4f5b64';
const HAZARD = '#b08a2e'; // ochre: hazard paint gone dull
const INK = '#1b1f22';

// Board colours shared by the stand-in prop and the live panel.
export const FUSE_COL = {
  board: '#1e2824',
  module: '#46534e', // each cell's raised backing plate: one lamp, one switch
  plate: '#6c7883',
  lever: '#ece6d4', // light handle so up / down reads on the dark board
  tip: '#e2412f',
  smoke: '#2b2826', // an off lamp is smoked glass, not a red light
  lit: '#ffc56b',
  flagOff: '#14191b',
  flagOn: '#3ee0ff', // the window a raised lever uncovers
  copper: '#b86a2e',
};

// The door is folded right back, a little toward you.
const DOOR_RY = -2.98;

// Grid size per tier.
export const FUSE_N = { small: 3, medium: 4, large: 5, chaotic: 4 };

export function fuseDimsOf(big) {
  const D = big ? FUSE.big : FUSE.normal;
  const wallZ = -D.d / 2 - FUSE.standoff;
  const boardZ = -D.d / 2 + 0.02 + 0.012; // front face of the inner board
  const lampY = big ? FUSE.lampY.big : FUSE.lampY.normal;
  // The door is a narrow leaf (a cartoon cabinet: nobody checks it would
  // close), so folded back it fits in the eye view beside the board.
  const doorW = big ? 0.52 : 0.36;
  return { ...D, wallZ, boardZ, lampY, doorW, bulb: [0, lampY, wallZ + 0.17] };
}

// Grid geometry for an n x n panel. Every cell is a module: a raised plate
// with its lamp at the top and its switch below, and a gutter round it, so a
// switch obviously belongs to the lamp on its own plate.
export function fuseGrid(big, n) {
  const D = fuseDimsOf(big);
  const pitch = big ? 0.17 : { 3: 0.15, 4: 0.118, 5: 0.096 }[n] ?? 0.1;
  const py = pitch * (big ? 1.3 : 1.36);
  const cy0 = D.y0 + (big ? 0.5 : 0.36);
  const x0 = -((n - 1) * pitch) / 2;
  const y0 = cy0 + ((n - 1) * py) / 2; // row 0 is the top row
  const cell = (i) => ({ x: x0 + (i % n) * pitch, y: y0 - Math.floor(i / n) * py });
  const p = pitch;
  return {
    n,
    pitch,
    py,
    cy0,
    boardZ: D.boardZ,
    cell,
    module: { w: p * 0.84, h: py - p * 0.12 },
    lamp: (i) => ({ x: cell(i).x, y: cell(i).y + p * 0.33 }),
    sw: (i) => ({ x: cell(i).x, y: cell(i).y - p * 0.22 }),
    plate: (i) => ({ x: cell(i).x, y: cell(i).y - p * 0.24, w: p * 0.4, h: p * 0.6 }),
    flag: (i) => ({ x: cell(i).x, y: cell(i).y - p * 0.42, w: p * 0.36, h: p * 0.22 }), // the window a raised lever uncovers
    // Which cell a board point is in (or -1).
    at(x, y) {
      const c = Math.round((x - x0) / pitch);
      const r = Math.round((y0 - y) / py);
      if (c < 0 || r < 0 || c >= n || r >= n) return -1;
      if (Math.abs(x - (x0 + c * pitch)) > pitch * 0.5 || Math.abs(y - (y0 - r * py)) > py * 0.5) return -1;
      return r * n + c;
    },
    // Is a board point on the lamp half of cell i (rather than its switch)?
    onLamp: (i, y) => y > cell(i).y + p * 0.07,
  };
}

// The rule, as a pictogram (no words): a switch with a red ring and the lamps
// it lights, joined by copper traces. Normal boxes: a plus of five. Chaotic
// boxes: the same switch reaching odd, far-off lamps. Drawn facing +z (or -z
// with face = -1) in a square of side `size` centred at (cx, cy).
function rulePicto(k, cx, cy, z, size, chaotic, face = 1) {
  const g = chaotic ? 4 : 3;
  const step = size / g;
  const r = step * 0.24;
  const at = (c, rr) => ({ x: cx + (c - (g - 1) / 2) * step, y: cy + ((g - 1) / 2 - rr) * step });
  const me = chaotic ? [1, 1] : [1, 1];
  const hits = chaotic
    ? [
        [1, 1],
        [3, 2],
        [0, 2],
        [2, 3],
      ]
    : [
        [1, 1],
        [0, 1],
        [2, 1],
        [1, 0],
        [1, 2],
      ];
  const lit = new Set(hits.map(([c, rr]) => `${c},${rr}`));
  const A = at(...me);
  for (const [c, rr] of hits) {
    if (c === me[0] && rr === me[1]) continue;
    const B = at(c, rr);
    const len = Math.hypot(B.x - A.x, B.y - A.y);
    k.box(len, step * 0.09, 0.002, FUSE_COL.copper, { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: z + face * 0.001, rz: Math.atan2(B.y - A.y, B.x - A.x), center: true });
  }
  for (let rr = 0; rr < g; rr++) {
    for (let c = 0; c < g; c++) {
      const P = at(c, rr);
      k.cyl(r, r, 0.002, lit.has(`${c},${rr}`) ? FUSE_COL.lit : '#4a4440', { x: P.x, y: P.y, z: z + face * 0.002, rx: Math.PI / 2, center: true }, 14);
    }
  }
  k.torus(r * 1.45, r * 0.28, FUSE_COL.tip, { x: A.x, y: A.y, z: z + face * 0.003 }, Math.PI * 2, 16);
}

// The cabinet: brackets, body, inner board, open door, conduit, caged wall
// lamp (the bulb itself is drawn lit or dark by fuse-areas.js). Shared by the
// instanced prop and the live station. `handle` adds the static breaker handle
// of a big box (the live panel has a working restart lever there instead).
export function fuseCabinetKit(big = false, { handle = false } = {}) {
  const D = fuseDimsOf(big);
  const { w, h, d, y0, wallZ, lampY } = D;
  const t = 0.02;
  const zb = -d / 2;
  const body = big ? FUSE_BODY_BIG : FUSE_BODY;
  const k = new Kit();
  // Standoff brackets into the wall.
  for (const sx of [-1, 1]) for (const fy of [0.12, 0.82]) k.box(0.05, 0.05, FUSE.standoff, STEEL_DARK, { x: sx * (w / 2 - 0.09), y: y0 + h * fy, z: zb - FUSE.standoff / 2 });
  // Body: back, sides, top, bottom.
  k.box(w, h, t, body, { y: y0, z: zb + t / 2 })
    .box(t, h, d, body, { x: -(w / 2 - t / 2), y: y0 })
    .box(t, h, d, body, { x: w / 2 - t / 2, y: y0 })
    .box(w, t, d, body, { y: y0 + h - t })
    .box(w, t, d, body, { y: y0 });
  // Inner board, and a header strip across the top with the rule on it.
  k.box(w - 0.06, h - 0.06, 0.012, FUSE_COL.board, { y: y0 + 0.03, z: zb + t + 0.006 });
  const hh = big ? 0.085 : 0.07;
  const hy = y0 + h - (big ? 0.12 : 0.1);
  k.box(w - 0.1, hh, 0.01, '#14191b', { y: hy, z: D.boardZ + 0.005 });
  // Front lip.
  const lip = big ? 0.045 : 0.03;
  if (big) {
    // Hazard stripes all round the front frame.
    const seg = 0.07;
    const run = (len, place) => {
      const n = Math.round(len / seg);
      for (let i = 0; i < n; i++) place(-len / 2 + (i + 0.5) * (len / n), len / n, i % 2 ? INK : HAZARD);
    };
    run(w, (u, l, c) => k.box(l, lip, 0.012, c, { x: u, y: y0 + h - lip, z: d / 2 }).box(l, lip, 0.012, c, { x: u, y: y0, z: d / 2 }));
    run(h - 2 * lip, (u, l, c) => k.box(lip, l, 0.012, c, { x: -w / 2 + lip / 2, y: y0 + h / 2 + u - l / 2, z: d / 2 }).box(lip, l, 0.012, c, { x: w / 2 - lip / 2, y: y0 + h / 2 + u - l / 2, z: d / 2 }));
    // Corner bolts; the main breaker on the right side is the restart lever.
    for (const sx of [-1, 1]) for (const fy of [0, 1]) k.cyl(0.018, 0.018, 0.02, '#c8d0d6', { x: sx * (w / 2 - 0.03), y: y0 + 0.03 + fy * (h - 0.06), z: d / 2 + 0.012, rx: Math.PI / 2, center: true }, 8);
    k.box(0.012, 0.34, 0.2, HAZARD, { x: w / 2 + 0.006, y: y0 + h * 0.45 - 0.06 });
    k.box(0.05, 0.22, 0.1, STEEL_DARK, { x: w / 2 + 0.025, y: y0 + h * 0.45 });
    if (handle) k.box(0.04, 0.04, 0.2, '#d8452f', { x: w / 2 + 0.075, y: y0 + h * 0.45 + 0.16, z: 0.04, rx: -0.5 });
  } else {
    k.box(w, lip, 0.01, '#4d5a55', { y: y0 + h - lip, z: d / 2 })
      .box(w, lip, 0.01, '#4d5a55', { y: y0, z: d / 2 })
      .box(lip, h, 0.01, '#4d5a55', { x: -w / 2 + lip / 2, y: y0, z: d / 2 })
      .box(lip, h, 0.01, '#4d5a55', { x: w / 2 - lip / 2, y: y0, z: d / 2 });
    // The restart lever's mount on the right side, on a hazard plate.
    k.box(0.012, 0.26, 0.14, HAZARD, { x: w / 2 + 0.006, y: y0 + 0.17 });
    k.box(0.03, 0.16, 0.08, STEEL_DARK, { x: w / 2 + 0.015, y: y0 + 0.22 });
  }
  // Hinges and the door, swung right round to lie open against the wall. Its
  // inside, which faces you now, carries the rule as a big pictogram.
  for (const fy of [0.15, 0.85]) k.cyl(0.012, 0.012, 0.07, '#9aa5b1', { x: -w / 2, y: y0 + h * fy - 0.035, z: d / 2 }, 8);
  const dw = D.doorW;
  k.at({ x: -w / 2, z: d / 2, ry: DOOR_RY }, (kk) => {
    kk.box(dw, h, 0.02, body, { x: dw / 2, y: y0, z: 0.012 });
    kk.box(dw * 0.86, h * 0.62, 0.004, '#e8dfc2', { x: dw / 2, y: y0 + h * 0.2, z: -0.0 });
    kk.box(0.03, 0.12, 0.03, '#c8d0d6', { x: dw - 0.05, y: y0 + h * 0.45, z: 0.035 });
  });
  // Conduit from the top of the box up the wall.
  const cr = big ? 0.05 : 0.025;
  k.cyl(cr, cr, 2.38 - (y0 + h), '#7f8d9c', { x: w * 0.3, y: y0 + h, z: wallZ + cr + 0.01 }, 10);
  k.box(cr * 2.6, 0.05, FUSE.standoff + 0.05, '#7f8d9c', { x: w * 0.3, y: y0 + h - 0.01, z: wallZ + (FUSE.standoff + 0.05) / 2 });
  // The caged wall lamp above: bracket, cap, cage.
  const [, by, bz] = fuseDimsOf(big).bulb;
  const cage = big ? 0.1 : 0.075;
  k.box(0.04, 0.04, bz - wallZ, STEEL_DARK, { y: by + cage + 0.02, z: wallZ + (bz - wallZ) / 2 });
  k.cyl(cage * 0.7, cage * 0.9, 0.05, '#3b4552', { y: by + cage - 0.03, z: bz }, 12);
  for (const fy of [-0.6, 0.05]) k.torus(cage, 0.005, '#2a3036', { y: by + fy * cage, z: bz, rx: Math.PI / 2 }, Math.PI * 2, 16);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    k.box(0.006, cage * 1.6, 0.006, '#2a3036', { x: Math.cos(a) * cage, y: by - cage * 0.95, z: bz + Math.sin(a) * cage });
  }
  return k;
}

// The rule pictograms (header strip and inside of the door), drawn unlit and
// without ink outlines (an outline swamps such small flat shapes).
export function fusePictoKit(big) {
  const D = fuseDimsOf(big);
  const { w, h, y0 } = D;
  const k = new Kit({ grade: false });
  const hh = big ? 0.085 : 0.07;
  const hy = y0 + h - (big ? 0.12 : 0.1);
  rulePicto(k, 0, hy + hh / 2, D.boardZ + 0.01, hh * 0.86, big);
  k.at({ x: -w / 2, z: D.d / 2, ry: DOOR_RY }, (kk) => rulePicto(kk, D.doorW / 2, y0 + h * 0.51, -0.002, D.doorW * 0.76, big, -1));
  return k;
}

// Where the live panel's restart lever goes: sticking out of the right side
// of the cabinet like a main breaker, pulled toward you.
export function fuseLever(big) {
  const D = fuseDimsOf(big);
  return big
    ? { at: [D.w / 2 + 0.05, D.y0 + D.h * 0.45 + 0.11, 0], rot: [0, 0, -Math.PI / 2], scale: 1.8 }
    : { at: [D.w / 2 + 0.03, D.y0 + 0.3, 0], rot: [0, 0, -Math.PI / 2], scale: 1.5 };
}

// The static board of an n x n panel: modules, switch plates, levers down,
// dark lamps (fuse-areas.js lights them for everyone once the box is fixed).
export function fuseBoardKit(k, big, n) {
  return k.ungraded(() => fuseBoard(k, big, n));
}
function fuseBoard(k, big, n) {
  const G = fuseGrid(big, n);
  const p = G.pitch;
  const Z = G.boardZ;
  for (let i = 0; i < n * n; i++) {
    const C = G.cell(i);
    const L = G.lamp(i);
    const P = G.plate(i);
    const F = G.flag(i);
    const S = G.sw(i);
    k.box(G.module.w, G.module.h, 0.006, FUSE_COL.module, { x: C.x, y: C.y, z: Z + 0.003, center: true });
    k.cyl(p * 0.15, p * 0.15, 0.006, FUSE_COL.smoke, { x: L.x, y: L.y, z: Z + 0.009, rx: Math.PI / 2, center: true }, 12);
    k.torus(p * 0.17, p * 0.03, '#b7c1c9', { x: L.x, y: L.y, z: Z + 0.008 }, Math.PI * 2, 14);
    k.box(P.w, P.h, 0.006, FUSE_COL.plate, { x: P.x, y: P.y, z: Z + 0.009, center: true });
    k.box(F.w, F.h, 0.002, FUSE_COL.flagOff, { x: F.x, y: F.y, z: Z + 0.0125, center: true });
    // lever down: from the pivot, down and out
    k.cyl(p * 0.045, p * 0.06, p * 0.2, FUSE_COL.lever, { x: S.x, y: S.y - p * 0.09, z: Z + 0.03, rx: 0.5, center: true }, 8);
    k.sphere(p * 0.075, FUSE_COL.tip, { x: S.x, y: S.y - p * 0.175, z: Z + 0.075 }, 10, 8);
  }
  return k;
}

function fuseProp(big, n) {
  const D = fuseDimsOf(big);
  const { w, h, d, y0, wallZ } = D;
  const base = fuseCabinetKit(big, { handle: true });
  fuseBoardKit(base, big, n);
  if (big) {
    // Hazard tape on the floor marks the spot.
    const fz0 = d / 2 + 0.15;
    const fw = 1.7;
    const fd = 1.4;
    const tape = (x, z, lw, ld) => base.box(lw, 0.006, ld, HAZARD, { x, y: 0.002, z });
    tape(0, fz0, fw, 0.07);
    tape(0, fz0 + fd, fw, 0.07);
    tape(-fw / 2, fz0 + fd / 2, 0.07, fd);
    tape(fw / 2, fz0 + fd / 2, 0.07, fd);
  }

  const r = rng(big ? 41 : 23);
  const SOOT = '#1c1916';
  // Mess A: soot up the wall and burnt fuses on the floor.
  const messA = new Kit();
  // Scorch marks licking up the wall from the top of the box.
  for (let i = 0; i < 3; i++) {
    const rad = (big ? 0.2 : 0.13) + r() * 0.08;
    messA.disc(rad, SOOT, { x: (i - 1) * w * 0.28 + (r() - 0.5) * 0.08, y: y0 + h + rad * (0.6 + r() * 0.8), z: wallZ + 0.004 + i * 0.0006, rx: Math.PI / 2, sz: 1.6 }, 10);
  }
  for (let i = 0; i < 5; i++) {
    messA.cyl(0.012, 0.012, 0.06, i % 2 ? '#d9c08f' : '#3a2f24', { x: (r() - 0.5) * 0.8, y: 0.012, z: d / 2 + 0.2 + r() * 0.5, rz: Math.PI / 2, ry: r() * 3, center: true }, 6);
  }
  messA.disc(0.35, '#2a2420', { x: 0.1, y: 0.007, z: d / 2 + 0.35, sx: 1.4 }, 14);
  // Mess B: wires spilling out of the bottom and down to the floor.
  const messB = new Kit();
  const wcol = ['#d8452f', '#2b5fbf', '#e8c15a', '#1b1f22'];
  for (let i = 0; i < 4; i++) {
    const x0 = (i - 1.5) * 0.08;
    messB.tube([[x0, y0 + 0.02, 0.0], [x0 + (r() - 0.5) * 0.2, y0 - 0.3, 0.12], [x0 + (r() - 0.5) * 0.4, 0.25, 0.25 + r() * 0.15], [x0 + (r() - 0.5) * 0.6, 0.01, 0.4 + r() * 0.3]], 0.008, wcol[i], {}, 16);
  }
  // Mess C: "out of order" tape across the front (hidden while you work it).
  const messC = new Kit();
  const len = Math.hypot(w, h) * 0.95;
  const ang = Math.atan2(h, w);
  for (const s of [-1, 1]) {
    const nn = 9;
    for (let i = 0; i < nn; i++) {
      const u = -len / 2 + (i + 0.5) * (len / nn);
      messC.box(len / nn, 0.05, 0.004, i % 2 ? INK : HAZARD, { x: Math.cos(ang) * u * s, y: y0 + h / 2 + Math.sin(ang) * u - 0.025, z: d / 2 + 0.02 + (s > 0 ? 0.004 : 0), rz: ang * s, center: false });
    }
  }
  // Clean: a green pilot lamp and a brass inspection tag.
  const clean = new Kit()
    .sphere(0.02, '#5fd35f', { x: -w / 2 + 0.08, y: y0 + h - (big ? 0.08 : 0.065), z: D.boardZ + 0.015 }, 10, 8)
    .box(0.07, 0.045, 0.004, '#c9a650', { x: w / 2 + 0.03, y: y0 + h * 0.3, z: d / 2 - 0.02, rz: 0.15 });

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build(), glow: fusePictoKit(big).build() };
}

export const PROP_BUILDERS = {
  decanting,
  patchpanel,
  shards,
  fusebox3: () => fuseProp(false, 3),
  fusebox4: () => fuseProp(false, 4),
  fusebox5: () => fuseProp(false, 5),
  fuseboxBig: () => fuseProp(true, FUSE_N.chaotic),
};
