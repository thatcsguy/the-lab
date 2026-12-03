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
  const mixed = new Kit();
  const sorted = new Kit();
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
  const glow = new Kit().box(1.24, 0.012, 0.74, '#d9f4ff', { y: H });

  const r = rng(5);
  const SHARD = '#bfe9ff';
  const messA = new Kit();
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = 0.55 + r() * 0.7;
    messA.shard(shardPoly(r, 0.06 + r() * 0.1), 0.012, i % 3 ? SHARD : '#ffffff', { x: Math.cos(a) * d * 1.2, y: 0.005, z: Math.sin(a) * d * 0.9 + 0.35 });
  }
  const messB = new Kit();
  for (let i = 0; i < 8; i++) messB.shard(shardPoly(r, 0.06 + r() * 0.05), 0.012, SHARD, { x: -0.5 + r(), y: H + 0.01, z: -0.25 + r() * 0.5 });
  // Mess C: the broken stub of the flask and a couple of big shards.
  const messC = new Kit()
    .cyl(0.12, 0.17, 0.1, SHARD, { x: -0.25, y: H + 0.01, z: -0.05 }, 12)
    .shard([[0, 0], [0.18, 0.05], [0.05, 0.16]], 0.012, SHARD, { x: 0.15, y: H + 0.01, z: 0.05 })
    .shard([[0, 0], [0.12, -0.1], [0.2, 0.08]], 0.012, SHARD, { x: 0.3, y: H + 0.01, z: -0.15 })
    .box(0.22, 0.01, 0.3, '#f4efe2', { x: 0.42, y: H + 0.01, z: 0.12, ry: 0.3 }); // "incident report"

  // Clean: the flask, whole again, with a ribbon of green liquid.
  const clean = new Kit()
    .cyl(0.06, 0.18, 0.26, SHARD, { x: -0.37, y: H + 0.01, z: 0.03 }, 16)
    .cyl(0.12, 0.18, 0.1, '#5fd35f', { x: -0.37, y: H + 0.012, z: 0.03, sx: 1.04, sz: 1.04 }, 16)
    .cyl(0.055, 0.055, 0.14, SHARD, { x: -0.37, y: H + 0.27, z: 0.03 }, 12)
    .torus(0.058, 0.012, '#e8f8ff', { x: -0.37, y: H + 0.41, z: 0.03, rx: Math.PI / 2 }, Math.PI * 2, 14);

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build(), glow: glow.build() };
}

export const PROP_BUILDERS = { decanting, patchpanel, shards };
