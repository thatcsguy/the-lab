// Station props, one set per puzzle type. Each layer is a merged geometry
// rendered as an InstancedMesh across all stations of that type:
//   base    always visible
//   mess    three layers that disappear as progress passes 3/10, 6/10 and solved
//   clean   appears when the station is solved
//   glow    optional unlit layer (light-table tops)
// Props face local +z (towards the player) and sit on the floor at y = 0.
import * as THREE from 'three';
import { Kit } from './geom.js';
import { PALETTE } from '/shared/puzzles/palette.js';
import { TIERS as DECANT_TIERS } from '/shared/puzzles/decanting.js';
import { rng } from '/shared/rng.js';
import { FUSE } from '/shared/layout/templates.js';

const C = PALETTE.map((p) => p.hex);
const GLASS = '#7f8f88'; // smoky lab glass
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

// Which prop set a station uses: decanting racks and fuse boxes come in one
// prop per size, and the chaotic boxes are bigger, heavier panels.
export const propKey = (s) => {
  if (s.type === 'decanting') return `decanting${decantCount(s.tier)}`;
  if (s.type !== 'fusebox') return s.type;
  return s.tier === 'chaotic' ? 'fuseboxBig' : `fusebox${FUSE_N[s.tier] ?? 4}`;
};

// ---- Decanting racks ---------------------------------------------------------
// One rack, two renderers: the live station (puzzles/decanting.js) and the
// instanced prop below build it from the same parts at the same size, so the
// rack you leave standing is the rack you played on. Station-local metres; a
// vial's origin is the centre of its rim.
export const DECANT = (() => {
  const D = { PITCH: 0.13, BOARD_Y: 1.0, R_GLASS: 0.045, R_LIQ: 0.038, TUBE: 0.3, LAYER_H: 0.07, CAP: 4 };
  D.RIM_Y = D.BOARD_Y + D.TUBE + D.R_GLASS;
  return D;
})();
// Vials in a rack of this tier (easy 6, medium and hidden 8, hard 10).
export const decantCount = (tier) => {
  const t = DECANT_TIERS[tier] ?? DECANT_TIERS.easy;
  return t.colours + t.empty;
};
export const decantWidth = (n) => (n - 1) * DECANT.PITCH + 0.2;
export const decantSlotX = (n, i) => (i - (n - 1) / 2) * DECANT.PITCH;
// Where the restart lever stands (the live one, and its stand-in on the prop).
export const decantLeverAt = (n) => [decantWidth(n) / 2 + 0.085, 0.95, 0.06];
// Top layer's rim, lower ones' dividers, relative to the liquid colour.
export const DECANT_SHADE = { top: 1.18, divider: 0.72 };

export function decantRackKit(n) {
  const w = decantWidth(n);
  const B = DECANT.BOARD_Y;
  const k = new Kit()
    .box(w, 0.05, 0.22, WOOD, { y: B - 0.05 })
    // A dark, scorched splash-back taller than any carried vial: the pour is
    // always seen against a calm surface, never against the room.
    .box(w, 0.62, 0.03, '#2b2520', { y: B, z: -0.08 })
    // A rail across it, which is what keeps round-bottomed tubes upright.
    .box(w, 0.02, 0.02, WOOD, { y: B + 0.29, z: -0.055 })
    .box(0.035, 0.36, 0.22, WOOD_DARK, { x: -w / 2, y: B - 0.05 })
    .box(0.035, 0.36, 0.22, WOOD_DARK, { x: w / 2, y: B - 0.05 })
    .box(w, 0.018, 0.016, WOOD, { y: B, z: 0.075 });
  const r = rng(n * 31 + 7);
  // Grain on the rack's top and front: long darker streaks, a few lighter.
  for (let i = 0; i < 9; i++) {
    const z = -0.06 + r() * 0.17;
    const len = w * (0.3 + r() * 0.6);
    k.box(len, 0.001, 0.004 + r() * 0.006, i % 3 ? WOOD_DARK : '#b08050', { x: (r() - 0.5) * (w - len), y: B + 0.0003, z });
  }
  for (let i = 0; i < 3; i++) k.box(w * (0.4 + r() * 0.5), 0.004, 0.001, WOOD_DARK, { x: (r() - 0.5) * w * 0.3, y: B - 0.045 + i * 0.014, z: 0.1105 });
  // Old rings and splashes on the top, and soot on the back board.
  for (let i = 0; i < 4; i++) k.disc(0.025 + r() * 0.03, i % 2 ? '#3a2616' : '#4a3a22', { x: (r() - 0.5) * (w - 0.1), y: B + 0.0008 + i * 0.0002, z: 0.03 + r() * 0.06, sx: 1 + r() * 0.6 }, 12);
  // The back board: three planks, and soot from old spills and flames rising
  // off every vial mouth, spreading and thinning as it climbs.
  const BH = 0.62;
  const mouth = DECANT.RIM_Y - B;
  k.add(new THREE.PlaneGeometry(w - 0.002, BH, n * 10, 24), '#2b2520', { y: B + BH / 2, z: -0.0646 }).shade((x, y) => {
    const dy = y - B - mouth;
    let soot = 0;
    for (let i = 0; i < n; i++) {
      const sx = decantSlotX(n, i);
      const spread = 0.028 + 0.09 * Math.max(0, dy);
      soot += Math.exp(-(((x - sx) / spread) ** 2)) * Math.exp(-Math.max(0, dy) / 0.2) * Math.min(1, Math.max(0, (dy + 0.04) / 0.05));
    }
    // and a general darkening up toward the top edge
    const top = Math.max(0, (y - B) / BH - 0.7) * 0.5;
    return 1 - 0.55 * Math.min(1, soot) - top;
  });
  for (const f of [1 / 3, 2 / 3]) k.box(w, 0.004, 0.002, '#120f0d', { y: B + BH * f, z: -0.0642 });
  for (let i = 0; i < 2; i++) k.box(0.004, 0.004, 0.002, '#57472e', { x: (i ? 1 : -1) * (w / 2 - 0.03), y: B + BH * 0.5 + 0.03, z: -0.064 });
  // A brass label plate, its lettering long rubbed off.
  k.box(0.16, 0.045, 0.004, '#8a6a30', { x: 0, y: B + 0.53, z: -0.0635 });
  k.box(0.12, 0.006, 0.002, '#4a3a1c', { x: 0, y: B + 0.55, z: -0.061 });
  return k;
}

// The shared vial parts, in vial space (origin at the rim's centre).
export function decantVialGeos() {
  const { R_GLASS, R_LIQ, TUBE, LAYER_H } = DECANT;
  return {
    tube: new THREE.CylinderGeometry(R_GLASS, R_GLASS, TUBE, 18, 1, true).translate(0, -TUBE / 2, 0),
    bowl: new THREE.SphereGeometry(R_GLASS, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -TUBE, 0),
    rim: new THREE.TorusGeometry(R_GLASS + 0.001, 0.0032, 6, 20).rotateX(Math.PI / 2),
    // a highlight strip down the front of the glass
    shine: new THREE.PlaneGeometry(0.006, TUBE * 0.62).translate(R_GLASS * 0.55, -TUBE * 0.42, R_GLASS * 0.8),
    layer: new THREE.CylinderGeometry(R_LIQ, R_LIQ, LAYER_H, 16).translate(0, LAYER_H / 2, 0),
    disc: new THREE.CylinderGeometry(R_LIQ + 0.0006, R_LIQ + 0.0006, 0.003, 16),
    cap: new THREE.SphereGeometry(R_LIQ, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    cork: new THREE.CylinderGeometry(0.047, 0.037, 0.045, 12).translate(0, 0.005, 0),
  };
}

// A vial's liquid as the live rack draws it at rest: layers with a darker
// divider on each and a brighter rim on the top one, over a rounded end.
// `cols` are THREE.Colors bottom first; `x` is the vial's slot.
export function decantLiquid(kit, geos, cols, x = 0, y = DECANT.RIM_Y) {
  const { TUBE, LAYER_H } = DECANT;
  const c = new THREE.Color();
  cols.forEach((col, k) => {
    const y0 = y - TUBE + k * LAYER_H;
    kit.add(geos.layer.clone(), col, { x, y: y0 });
    kit.add(geos.disc.clone(), c.copy(col).multiplyScalar(k === cols.length - 1 ? DECANT_SHADE.top : DECANT_SHADE.divider), { x, y: y0 + LAYER_H });
  });
  if (cols.length) kit.add(geos.cap.clone(), cols[0], { x, y: y - TUBE });
  return kit;
}

// The restart lever at rest ('off'), as kit3d.js makeLever() builds it: the
// plate and knob (inked) here; its bare arm and lamp are drawn by decant-racks.js.
export const LEVER_UP = -0.45;
function leverStandIn(k, at) {
  k.ungraded(() =>
    k.at({ x: at[0], y: at[1], z: at[2] }, (kk) => {
      kk.box(0.06, 0.012, 0.1, '#3b4552', { y: 0.006, center: true });
      kk.at({ y: 0.014, z: 0.02, rx: LEVER_UP }, (p) => p.sphere(0.018, '#e0503a', { y: 0.09 }, 14, 10));
    }),
  );
}

function decanting(n) {
  const y0 = DECANT.BOARD_Y - 0.05; // the bench top
  const w = decantWidth(n);
  const r = rng(11);
  const geos = decantVialGeos();

  // The rack itself (its glass, rims and lever arm are per-vial instances in decant-racks.js).
  const base = decantRackKit(n);
  leverStandIn(base, decantLeverAt(n));

  // Mess C: the rack still mixed, at the live rack's layer size: every
  // colour four times, never a finished vial, the last two vials empty.
  const m = n - 2;
  const rm = rng(100 + n);
  const pal = rm.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, m);
  let layers;
  const fine = (L) => {
    for (let i = 0; i < m; i++) if (L.slice(i * 4, i * 4 + 4).every((c) => c === L[i * 4])) return false;
    return true;
  };
  do layers = rm.shuffle(pal.flatMap((c) => [c, c, c, c]));
  while (!fine(layers));
  const mixed = new Kit({ grade: false });
  for (let i = 0; i < m; i++) decantLiquid(mixed, geos, layers.slice(i * 4, i * 4 + 4).map((c) => new THREE.Color(C[c])), decantSlotX(n, i));

  // Mess A: puddles on the bench and the floor, drips down the bench front.
  // Spills: the liquid gone dark on the stone, with a wet highlight at the edge.
  const wet = (k, r, c, o) => {
    k.disc(r * 1.04, '#7a7870', { ...o, y: o.y - 0.0025 });
    k.disc(r, new THREE.Color(c).lerp(new THREE.Color('#15120f'), 0.8), o);
    return k;
  };
  const messA = new Kit();
  wet(messA, 0.28, C[0], { x: 0.25, y: y0 + 0.006, z: 0.25, sz: 0.7 });
  wet(messA, 0.5, C[3], { x: -0.3, y: 0.008, z: 0.95, sx: 1.2 });
  wet(messA, 0.22, C[3], { x: 0.25, y: 0.009, z: 1.25 });
  wet(messA, 0.12, C[1], { x: 0.55, y: 0.01, z: 0.75 });
  messA
    .box(0.06, 0.5, 0.01, new THREE.Color(C[0]).lerp(new THREE.Color('#15120f'), 0.5), { x: 0.3, y: y0 - 0.5, z: 0.455 })
    .box(0.05, 0.3, 0.01, new THREE.Color(C[3]).lerp(new THREE.Color('#15120f'), 0.5), { x: -0.35, y: y0 - 0.3, z: 0.455 });

  // Mess B: a knocked-over flask, a stray beaker with stirring rods, and a
  // pile of dirty glassware on the floor.
  const messB = new Kit()
    .cyl(0.05, 0.16, 0.26, GLASS, { x: 0.0, y: y0 + 0.13, z: 0.27, rz: Math.PI / 2, center: true }, 12)
    .cyl(0.045, 0.045, 0.12, GLASS, { x: -0.19, y: y0 + 0.13, z: 0.27, rz: Math.PI / 2, center: true }, 8)
    .disc(0.2, new THREE.Color(C[4]).lerp(new THREE.Color('#15120f'), 0.55), { x: 0.12, y: y0 + 0.007, z: 0.3, sx: 1.4 })
    .cyl(0.08, 0.07, 0.16, GLASS, { x: -w / 2 + 0.05, y: y0, z: 0.25 }, 12)
    .box(0.01, 0.01, 0.3, STEEL, { x: 0.45, y: y0 + 0.005, z: 0.3, ry: 0.6 })
    .box(0.01, 0.01, 0.3, STEEL, { x: 0.4, y: y0 + 0.005, z: 0.32, ry: -0.3 });
  for (let i = 0; i < 3; i++) {
    messB.cyl(0.05, 0.05, 0.2, GLASS, { x: -0.6 + r() * 0.3, y: 0.05, z: 0.7 + r() * 0.2, rz: Math.PI / 2, ry: r() * 3, center: true }, 8);
  }
  for (const g of Object.values(geos)) g.dispose();

  // Solved: nothing extra. The sorted liquid and the corks are the real
  // rack's, from the server's look (decant-racks.js).
  return {
    base: base.build(),
    mess: [messA.build(), messB.build(), mixed.build()],
    messUnlit: [false, false, true], // liquids are unlit, as on the live rack
    clean: new Kit().build(),
    ink: 0.008, // the live station's outline, so nothing thickens when you step back
  };
}

// Every patch cable in the lab is the same braided cotton, so nothing about
// the colour says which wire is which: state shows as heat (patchpanel.js).
export const CABLE = '#cdbf9f';
export const BRASS = '#b8964a';

// The cabinet body without its fixed sockets; also used by the live station.
export function patchCabinetKit() {
  const H = 1.8;
  const k = new Kit();
  // The slate is three slabs: hairline seams between them, and a bolt in
  // each corner; rivets along the iron bars.
  for (const y of [0.9, 1.25]) k.box(0.8, 0.004, 0.002, '#141316', { y, z: 0.2955 });
  for (const x of [-0.38, 0.38]) for (const y of [0.58, 0.87, 0.93, 1.22, 1.28, 1.57]) k.sphere(0.008, '#4a4a50', { x, y, z: 0.297 }, 6, 4);
  for (let i = 0; i < 9; i++) for (const y of [0.55, 1.62]) k.sphere(0.007, '#56585e', { x: -0.4 + i * 0.1, y, z: 0.306 }, 6, 4);
  return k
    .box(0.96, H - 0.08, 0.56, '#34373c', { y: 0.08 }) // cast iron
    .box(0.9, 0.08, 0.5, STEEL_DARK, { y: 0 })
    .box(0.98, 0.04, 0.58, '#45494f', { y: H - 0.04 })
    // slate board
    .box(0.8, 1.05, 0.02, '#2b2a2e', { y: 0.55, z: 0.285 })
    .box(0.84, 0.04, 0.03, STEEL_DARK, { y: 0.53, z: 0.29 })
    .box(0.84, 0.04, 0.03, STEEL_DARK, { y: 1.6, z: 0.29 })
    // hazard label and a little status window
    .box(0.5, 0.08, 0.01, HAZARD, { y: 1.66, z: 0.285 })
    .box(0.12, 0.08, 0.012, '#1d2733', { x: 0.3, y: 1.66, z: 0.287 })
    // side vents
    .box(0.01, 0.3, 0.3, STEEL_DARK, { x: 0.485, y: 1.2 })
    .box(0.01, 0.3, 0.3, STEEL_DARK, { x: -0.485, y: 1.2 });
}

function patchpanel() {
  const base = patchCabinetKit();
  // Sockets on the slate, each in a brass ring.
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 5; j++) {
      const at = { x: -0.3 + i * 0.2, y: 0.68 + j * 0.2, z: 0.3 };
      base.cyl(0.022, 0.022, 0.02, '#2a211a', { ...at, rx: Math.PI / 2, center: true }, 8);
      base.torus(0.027, 0.004, BRASS, { ...at, z: 0.302 }, Math.PI * 2, 14);
    }
  }

  // Mess A: heap of cable on the floor in front.
  const messA = new Kit();
  for (let i = 0; i < 7; i++) {
    messA.torus(0.22 + i * 0.05, 0.024, CABLE, { x: -0.15 + (i % 3) * 0.15, y: 0.03 + i * 0.018, z: 0.75 + (i % 3) * 0.08, rx: Math.PI / 2 + (i - 3) * 0.1, ry: i }, Math.PI * 2, 20);
  }
  // loose ends snaking off across the floor
  messA.tube([[0.3, 0.03, 0.8], [0.7, 0.03, 1.0], [0.9, 0.03, 1.5], [0.6, 0.03, 1.9]], 0.022, CABLE, {}, 16);
  messA.tube([[-0.3, 0.03, 0.8], [-0.8, 0.03, 1.1], [-0.7, 0.03, 1.6]], 0.022, CABLE, {}, 14);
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
    messB.tube(pts, 0.016, CABLE, {}, 16);
  }
  // Mess C: cables spilling out of the top and dangling to the floor.
  const messC = new Kit()
    .tube([[0.3, 1.5, 0.31], [0.45, 1.2, 0.42], [0.42, 0.5, 0.45], [0.55, 0.02, 0.7]], 0.02, CABLE, {}, 18)
    .tube([[-0.25, 1.3, 0.31], [-0.4, 0.9, 0.45], [-0.3, 0.3, 0.5], [-0.55, 0.02, 0.55]], 0.02, CABLE, {}, 18)
    .tube([[0.0, 1.8, 0.1], [0.2, 2.0, 0.3], [0.4, 1.9, 0.5], [0.52, 1.3, 0.4]], 0.02, CABLE, {}, 18)
    // a caution sign leaning on the cabinet
    .box(0.36, 0.42, 0.02, HAZARD, { x: -0.3, y: 0, z: 0.45, rx: -0.25 })
    .box(0.24, 0.05, 0.022, '#1d2733', { x: -0.3, y: 0.22, z: 0.448, rx: -0.25 });

  // Clean: the same kind of board the player solves. Straight cables between
  // sockets, none crossing, with a brass plug in every socket they touch.
  const clean = new Kit();
  const sx = (i) => -0.3 + i * 0.2;
  const sy = (j) => 0.68 + j * 0.2;
  const touched = new Set();
  for (const j of [0, 2, 4]) {
    clean.tube([[sx(0), sy(j), 0.335], [sx(3), sy(j), 0.335]], 0.009, CABLE, {}, 2);
    for (let i = 0; i < 4; i++) touched.add(`${i},${j}`);
  }
  for (const i of [0, 3]) {
    clean.tube([[sx(i), sy(0), 0.335], [sx(i), sy(4), 0.335]], 0.009, CABLE, {}, 2);
    for (let j = 0; j < 5; j++) touched.add(`${i},${j}`);
  }
  for (const key of touched) {
    const [i, j] = key.split(',').map(Number);
    clean.cyl(0.021, 0.021, 0.035, BRASS, { x: sx(i), y: sy(j), z: 0.3175, rx: Math.PI / 2, center: true }, 10);
  }
  clean.box(0.12, 0.08, 0.013, '#55663a', { x: 0.3, y: 1.66, z: 0.288 }); // a dull green 'passed' tab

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
    .box(1.4, 0.08, 0.9, '#4a3220', { y: H - 0.08 })
    .box(1.3, 0.04, 0.8, '#3a2617', { y: 0.2 })
    .box(1.44, 0.03, 0.06, '#6a5232', { y: H - 0.01, z: 0.42 })
    .box(1.44, 0.03, 0.06, '#6a5232', { y: H - 0.01, z: -0.42 })
    // a tin dustpan hanging on the side
    .box(0.02, 0.22, 0.18, '#4a4640', { x: 0.71, y: 0.45 });

  // Unlit glowing glass top.
  const glow = new Kit({ grade: false }).box(1.24, 0.012, 0.74, '#3a3128', { y: H }); // blackened slate in a dim lamp pool, not a lightbox

  const r = rng(5);
  const SHARD = '#7f9a78'; // smoky green bottle glass
  const messA = new Kit({ grade: false });
  for (let i = 0; i < 18; i++) {
    const a = r() * Math.PI * 2;
    const d = 0.55 + r() * 0.7;
    messA.shard(shardPoly(r, 0.06 + r() * 0.1), 0.012, i % 3 ? SHARD : '#a8925e', { x: Math.cos(a) * d * 1.2, y: 0.005, z: Math.sin(a) * d * 0.9 + 0.35 });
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
    .cyl(0.12, 0.18, 0.1, '#6a7a3a', { x: -0.37, y: H + 0.012, z: 0.03, sx: 1.04, sz: 1.04 }, 16)
    .cyl(0.055, 0.055, 0.14, SHARD, { x: -0.37, y: H + 0.27, z: 0.03 }, 12)
    .torus(0.058, 0.012, '#c8d0b8', { x: -0.37, y: H + 0.41, z: 0.03, rx: Math.PI / 2 }, Math.PI * 2, 14);

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build(), glow: glow.build() };
}


// ---- Fuse boxes (wall-mounted) ---------------------------------------------------
// Local frame: the box's centre is at x = z = 0, its front faces +z, its back
// is at z = -d/2 and the wall is FUSE.standoff further back. y is from the floor.
const FUSE_BODY = '#7a5232'; // weathered oak: warmer than the stone, so it still reads on the wall
const FUSE_BODY_BIG = '#45413c';
const FUSE_SEAM = '#2a1c12';
const FUSE_IRON = '#2c2a28';
const HAZARD = '#b08a2e'; // ochre: hazard paint gone dull
const INK = '#1b1f22';

// Board colours shared by the stand-in prop and the live panel.
export const FUSE_COL = {
  board: '#1e2824',
  module: '#3e3a35', // each cell's raised backing plate: one lamp, one switch
  plate: '#6a6157', // pale slate under a black toggle, so up / down reads
  lever: '#1c1816', // bakelite
  tip: '#a8823c', // brass knob (bone once thrown, in the live panel)
  tipUp: '#e2d6b8',
  smoke: '#2b2826', // an off lamp is smoked glass, not a red light
  lit: '#ffc56b',
  flagOff: '#14191b',
  flagOn: '#d8c49a', // the bone-enamel window a raised lever uncovers
  copper: '#b86a2e',
  bezel: '#8a7448', // brass
  soot: '#161311',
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
  k.torus(r * 1.45, r * 0.28, '#a83228', { x: A.x, y: A.y, z: z + face * 0.003 }, Math.PI * 2, 16);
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
    for (const sx of [-1, 1]) for (const fy of [0, 1]) k.cyl(0.018, 0.018, 0.02, '#5a5650', { x: sx * (w / 2 - 0.03), y: y0 + 0.03 + fy * (h - 0.06), z: d / 2 + 0.012, rx: Math.PI / 2, center: true }, 8);
    k.box(0.012, 0.34, 0.2, HAZARD, { x: w / 2 + 0.006, y: y0 + h * 0.45 - 0.06 });
    k.box(0.05, 0.22, 0.1, STEEL_DARK, { x: w / 2 + 0.025, y: y0 + h * 0.45 });
    if (handle) k.box(0.04, 0.04, 0.2, '#d8452f', { x: w / 2 + 0.075, y: y0 + h * 0.45 + 0.16, z: 0.04, rx: -0.5 });
  } else {
    k.box(w, lip, 0.01, FUSE_IRON, { y: y0 + h - lip, z: d / 2 })
      .box(w, lip, 0.01, FUSE_IRON, { y: y0, z: d / 2 })
      .box(lip, h, 0.01, FUSE_IRON, { x: -w / 2 + lip / 2, y: y0, z: d / 2 })
      .box(lip, h, 0.01, FUSE_IRON, { x: w / 2 - lip / 2, y: y0, z: d / 2 });
    // The restart lever's mount on the right side, on a hazard plate.
    k.box(0.012, 0.26, 0.14, HAZARD, { x: w / 2 + 0.006, y: y0 + 0.17 });
    k.box(0.03, 0.16, 0.08, STEEL_DARK, { x: w / 2 + 0.015, y: y0 + 0.22 });
  }
  // Plank seams down the sides, and soot from years of arcing up the inside.
  if (!big) {
    for (const sx of [-1, 1]) {
      for (let i = 1; i < 3; i++) k.box(0.003, h - 0.02, 0.005, FUSE_SEAM, { x: sx * (w / 2 + 0.001), y: y0 + 0.01, z: -d / 2 + (i * d) / 3 });
      for (let i = 1; i < 4; i++) k.box(0.003, 0.005, d - 0.03, FUSE_SEAM, { x: sx * (w / 2 - t - 0.001), y: y0 + (i * h) / 4, z: 0.01 });
      k.box(0.003, h * 0.5, d * 0.7, FUSE_COL.soot, { x: sx * (w / 2 - t - 0.0015), y: y0 + h * 0.45, z: -0.01 });
    }
  }
  // Iron strap hinges and the door, swung right round to lie open against the
  // wall. Its inside, which faces you now, carries the rule as a big pictogram
  // on a stained sheet of paper pinned to the planks.
  for (const fy of [0.15, 0.85]) k.cyl(0.013, 0.013, 0.07, FUSE_IRON, { x: -w / 2, y: y0 + h * fy - 0.035, z: d / 2 }, 8);
  const dw = D.doorW;
  k.at({ x: -w / 2, z: d / 2, ry: DOOR_RY }, (kk) => {
    kk.box(dw, h, 0.02, body, { x: dw / 2, y: y0, z: 0.012 });
    // Planks: seams on both faces.
    for (let i = 1; i < 4; i++) for (const fz of [-0.0005, 0.0225]) kk.box(0.004, h - 0.01, 0.003, FUSE_SEAM, { x: (i * dw) / 4, y: y0 + 0.005, z: fz });
    // Strap hinges across the inside, top and bottom, with rivets.
    for (const fy of [0.07, 0.88]) {
      kk.box(dw * 0.88, 0.032, 0.005, FUSE_IRON, { x: dw * 0.44, y: y0 + h * fy, z: -0.001 });
      for (let i = 0; i < 4; i++) kk.sphere(0.006, '#45403a', { x: 0.03 + i * dw * 0.26, y: y0 + h * fy + 0.016, z: -0.004 }, 6, 4);
    }
    kk.box(dw * 0.86, h * 0.62, 0.004, '#b9a983', { x: dw / 2, y: y0 + h * 0.2, z: -0.0, rz: 0.012 });
    // A tea-coloured stain and a scorch on the paper, and the pins.
    kk.cyl(dw * 0.16, dw * 0.16, 0.001, '#9a8662', { x: dw * 0.72, y: y0 + h * 0.74, z: -0.0025, rx: Math.PI / 2, center: true, sx: 1.3 }, 14);
    kk.cyl(dw * 0.1, dw * 0.1, 0.001, '#6e5a40', { x: dw * 0.2, y: y0 + h * 0.26, z: -0.0025, rx: Math.PI / 2, center: true, sx: 1.6 }, 12);
    for (const [px, py] of [[0.1, 0.8], [0.9, 0.81], [0.1, 0.21], [0.9, 0.2]]) kk.sphere(0.007, '#8a6a30', { x: dw * px, y: y0 + h * py, z: -0.004 }, 6, 4);
    kk.box(0.03, 0.12, 0.03, '#6e5a32', { x: dw - 0.05, y: y0 + h * 0.45, z: 0.035 });
  });
  // Conduit from the top of the box up the wall.
  const cr = big ? 0.05 : 0.025;
  k.cyl(cr, cr, 2.38 - (y0 + h), '#4a4640', { x: w * 0.3, y: y0 + h, z: wallZ + cr + 0.01 }, 10);
  k.box(cr * 2.6, 0.05, FUSE.standoff + 0.05, '#4a4640', { x: w * 0.3, y: y0 + h - 0.01, z: wallZ + (FUSE.standoff + 0.05) / 2 });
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
    k.cyl(p * 0.26, p * 0.26, 0.001, FUSE_COL.soot, { x: L.x, y: L.y + p * 0.03, z: Z + 0.0068, rx: Math.PI / 2, center: true, sz: 1.25 }, 14);
    k.cyl(p * 0.15, p * 0.15, 0.006, FUSE_COL.smoke, { x: L.x, y: L.y, z: Z + 0.009, rx: Math.PI / 2, center: true }, 12);
    k.torus(p * 0.17, p * 0.03, FUSE_COL.bezel, { x: L.x, y: L.y, z: Z + 0.008 }, Math.PI * 2, 14);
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
  // Plain cable, as on the Patch Panel: no puzzle colours outside the puzzles.
  for (let i = 0; i < 4; i++) {
    const x0 = (i - 1.5) * 0.08;
    messB.tube([[x0, y0 + 0.02, 0.0], [x0 + (r() - 0.5) * 0.2, y0 - 0.3, 0.12], [x0 + (r() - 0.5) * 0.4, 0.25, 0.25 + r() * 0.15], [x0 + (r() - 0.5) * 0.6, 0.01, 0.4 + r() * 0.3]], 0.008, CABLE, {}, 16);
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
    .sphere(0.02, '#6f8a3a', { x: -w / 2 + 0.08, y: y0 + h - (big ? 0.08 : 0.065), z: D.boardZ + 0.015 }, 10, 8)
    .box(0.07, 0.045, 0.004, '#c9a650', { x: w / 2 + 0.03, y: y0 + h * 0.3, z: d / 2 - 0.02, rz: 0.15 });

  return { base: base.build(), mess: [messA.build(), messB.build(), messC.build()], clean: clean.build(), glow: fusePictoKit(big).build() };
}

export const PROP_BUILDERS = {
  decanting6: () => decanting(6),
  decanting8: () => decanting(8),
  decanting10: () => decanting(10),
  patchpanel,
  shards,
  fusebox3: () => fuseProp(false, 3),
  fusebox4: () => fuseProp(false, 4),
  fusebox5: () => fuseProp(false, 5),
  fuseboxBig: () => fuseProp(true, FUSE_N.chaotic),
};
