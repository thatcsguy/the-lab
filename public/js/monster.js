// The Doctor's creature: a big stitched body on a stone slab in the middle of
// the hall, and the machine that will shock it to life. Every chore in the lab
// charges one Leyden jar on the rack behind it; when the whole lab is clean the
// knife switch drops, the pylons arc and it wakes up.
//
// Layout (colliders) comes from MONSTER_PARTS in shared/layout/mess.js. Model
// space: origin on the floor under the middle of the slab, x along the slab
// (head to the west), y up, z across (+z is the south side, where the right
// arm hangs off the edge).
import * as THREE from 'three';
import { Kit, toonVC, outlineMaterial, gradientMap } from './geom.js';
import { LAYOUT, ROOM } from '/shared/lab-layout.js';
import { MONSTER_PARTS } from '/shared/layout/mess.js';
import { rng } from '/shared/rng.js';
import { drawIcon } from './book-art.js';

// Its own palette (the castle grade is off for all of it).
const SKIN = '#5d7559';
const SKIN_DARK = '#4a5f48';
const SKIN_SHADE = '#3e4f3b';
const SKIN_LIGHT = '#7a9572';
const SOCKET = '#1f261d';
const LIPS = '#1e241b';
const HAIR = '#1d1a18';
const HAIR_LIGHT = '#3a342e';
const STITCH = '#151312';
const SCAR = '#7a4a40';
const SHEET = '#b8ad94';
const SHEET_DARK = '#8f8670';
const STONE = '#4e4d4b';
const STONE_DARK = '#383735';
const OAK = '#4a3220';
const OAK_DARK = '#2e1f12';
const IRON = '#34373c';
const IRON_DARK = '#1d1f23';
const LEATHER = '#4a2c1c';
const BRASS = '#a8843a';
const COPPER = '#a6643a';
const COPPER_DARK = '#6e3f24';
const CERAMIC = '#bdb5a0';
const CERAMIC_DARK = '#8f887a';
const RUBBER = '#191716';
const TIN = '#4e504e';
const BOOT = '#5a4030';
const BOOT_DARK = '#2a1e16';
const SOLE = '#0f0e0e';
const SLATE = '#24262a';

const Y0 = 0.9; // top of the slab
// The head: big, propped on a block, lolling toward the south side.
const HEAD = { x: -1.5, y: Y0 + 0.3, z: 0.02, roll: 0.5, s: 1.18 };
const PART = Object.fromEntries(MONSTER_PARTS.map((p) => [p.id, p]));

// Which pictogram (book-art.js) stands for which chore on the jar plates.
const JOB_ICON = { dec: 'drop', pat: 'coil', shd: 'crystal', fus: 'lightning', fil: 'stamp', lib: 'feather' };

const lerpPts = (x, pts) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
};
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// A (tapered) cylinder from a to b.
function rod(a, b, r0, r1 = r0, seg = 10) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
// A box from a to b (straps, bars), `w` across and `t` thick, `up` the face normal.
function bar(a, b, w, t, up = V(0, 1, 0)) {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(w, t, len);
  const fwd = b.clone().sub(a).normalize();
  const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const nUp = new THREE.Vector3().crossVectors(fwd, side).normalize();
  g.applyMatrix4(new THREE.Matrix4().makeBasis(side, nUp, fwd));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// ---- The body's shape under the sheet ---------------------------------------
// Height of the body above the slab top at (x, z), or -1 where there is none.
const torsoW = (x) => lerpPts(x, [[-1.12, 0.3], [-0.95, 0.37], [-0.6, 0.35], [-0.2, 0.3], [0.12, 0.33], [0.32, 0.3]]);
const torsoT = (x) => lerpPts(x, [[-1.12, 0.38], [-0.9, 0.48], [-0.55, 0.47], [-0.2, 0.38], [0.12, 0.33], [0.32, 0.3]]);
const legR = (x) => lerpPts(x, [[0.1, 0.17], [0.7, 0.135], [0.8, 0.14], [1.3, 0.105], [1.45, 0.1]]);
const legZ = (x) => lerpPts(x, [[0.1, 0.16], [1.45, 0.2]]);
function bodyTop(x, z) {
  let h = -1;
  if (x >= -1.12 && x <= 0.32) {
    const w = torsoW(x);
    if (Math.abs(z) < w) h = torsoT(x) * Math.sqrt(1 - (z / w) ** 2);
  }
  if (x >= 0.1 && x <= 1.45) {
    const r = legR(x);
    const lz = legZ(x);
    for (const s of [-1, 1]) {
      const d = Math.abs(z - s * lz);
      if (d < r) h = Math.max(h, r + Math.sqrt(r * r - d * d));
    }
  }
  return h;
}

// The sheet: chest to shins, draped over the body (each point hangs from the
// highest bit of body near it), tucked in at the sides.
const SHEET_X0 = -0.45;
const SHEET_X1 = 1.38;
const SHEET_W = 1.3;
const bodySamples = (() => {
  const out = [];
  for (let x = -1.1; x <= 1.45; x += 0.04) for (let z = -0.42; z <= 0.42; z += 0.04) {
    const h = bodyTop(x, z);
    if (h > 0) out.push([x, z, h]);
  }
  return out;
})();
function drape(x, z) {
  let best = 0;
  for (const [px, pz, h] of bodySamples) {
    const v = h - 1.15 * Math.hypot(x - px, z - pz);
    if (v > best) best = v;
  }
  // Tucked in along the sides, a few folds.
  const edge = 1 - smooth(0.46, SHEET_W / 2, Math.abs(z));
  const fold = 0.006 * Math.sin(x * 19 + z * 5) * Math.sin(z * 13 + 1.3) + 0.004 * Math.sin(x * 41 - z * 9);
  return 0.012 + Math.max(0, best * (0.25 + 0.75 * edge) + fold * Math.min(1, best * 8));
}

// ---- Build -------------------------------------------------------------------

export function buildMonster(scene, { coneTexture, poolTexture }) {
  const M = LAYOUT.landmarks.monster;
  const root = new THREE.Group();
  root.position.set(M.x, 0, M.z);
  scene.add(root);
  const overhead = []; // hidden in the overview
  const outline = outlineMaterial(0.014);
  const addKit = (kit, parent = root, mat = toonVC, ol = outline) => {
    const g = kit.build();
    const m = new THREE.Mesh(g, mat);
    parent.add(m);
    if (ol) parent.add(new THREE.Mesh(g, ol));
    return m;
  };

  // ---- Slab ------------------------------------------------------------------
  const mk = new Kit({ grade: false });
  {
    mk.box(4.05, 0.1, 1.62, STONE_DARK, { y: 0 });
    mk.box(3.9, 0.62, 1.5, STONE, { y: 0.1 });
    // Sunk panels on the long faces, a darker cap course.
    for (const s of [-1, 1]) for (const px of [-1.3, 0, 1.3]) mk.box(1.08, 0.36, 0.02, STONE_DARK, { x: px, y: 0.22, z: s * 0.755 });
    for (const s of [-1, 1]) mk.box(0.02, 0.36, 1.2, STONE_DARK, { x: s * 1.955, y: 0.22 });
    mk.box(4.0, 0.06, 1.58, STONE_DARK, { y: 0.72 });
    // Oak top with iron bands.
    mk.box(4.2, 0.12, 1.7, OAK, { y: 0.78 });
    for (let k = 0; k < 9; k++) mk.box(4.18, 0.004, 0.012, OAK_DARK, { y: Y0 - 0.002, z: -0.8 + k * 0.2 });
    for (const bx of [-1.8, -0.62, 0.62, 1.8]) mk.box(0.08, 0.14, 1.74, IRON_DARK, { x: bx, y: 0.77 });
    // Corner posts with rings, eye-bolts along the edges for the chains.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * 2.0;
        const z = sz * 0.76;
        mk.cyl(0.05, 0.06, 0.3, IRON, { x, y: Y0, z }, 10);
        mk.sphere(0.065, IRON, { x, y: Y0 + 0.31, z }, 10, 8);
        mk.torus(0.075, 0.016, IRON_DARK, { x: x - sx * 0.07, y: Y0 + 0.2, z, ry: Math.PI / 2 }, Math.PI * 2, 12);
      }
    }
    for (const [x, sz] of [[0.3, -1], [-0.72, 1]]) {
      mk.box(0.12, 0.05, 0.05, IRON, { x, y: Y0 - 0.06, z: sz * 0.87 });
      mk.torus(0.05, 0.013, IRON_DARK, { x, y: Y0 - 0.1, z: sz * 0.9, ry: Math.PI / 2 }, Math.PI * 2, 10);
    }
    // A folded pad under the head.
    mk.box(0.52, 0.04, 0.6, SHEET_DARK, { x: -1.47, y: Y0 });
  }

  // ---- Pylons ----------------------------------------------------------------
  const toroids = [];
  for (const id of ['pylon-w', 'pylon-e']) {
    const P = PART[id];
    const x = P.x;
    const z = P.z;
    mk.cyl(0.56, 0.6, 0.12, IRON_DARK, { x, z }, 20);
    mk.cyl(0.52, 0.52, 0.5, IRON, { x, y: 0.12, z }, 20);
    for (const y of [0.16, 0.58]) mk.torus(0.53, 0.025, IRON_DARK, { x, y, z, rx: Math.PI / 2 }, Math.PI * 2, 24);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      mk.sphere(0.022, IRON_DARK, { x: x + Math.cos(a) * 0.525, y: 0.37, z: z + Math.sin(a) * 0.525 }, 6, 4);
    }
    mk.cyl(0.4, 0.46, 0.12, IRON_DARK, { x, y: 0.62, z }, 16);
    // Ribbed ceramic insulator, then the copper coil, then the toroid.
    mk.cyl(0.17, 0.17, 1.5, CERAMIC_DARK, { x, y: 0.74, z }, 12);
    for (let k = 0; k < 8; k++) mk.cyl(0.33 - k * 0.012, 0.36 - k * 0.012, 0.07, CERAMIC, { x, y: 0.78 + k * 0.18, z }, 16);
    mk.cyl(0.22, 0.24, 0.1, IRON_DARK, { x, y: 2.22, z }, 14);
    mk.cyl(0.2, 0.2, 1.1, '#2a1c14', { x, y: 2.3, z }, 14);
    for (let k = 0; k < 12; k++) mk.torus(0.215, 0.03, k % 2 ? COPPER : COPPER_DARK, { x, y: 2.36 + k * 0.085, z, rx: Math.PI / 2 }, Math.PI * 2, 16);
    mk.cyl(0.08, 0.2, 0.32, IRON, { x, y: 3.4, z }, 12);
    mk.cyl(0.05, 0.05, 0.2, BRASS, { x, y: 3.7, z }, 8);
    mk.torus(0.6, 0.15, COPPER, { x, y: 3.8, z, rx: Math.PI / 2 }, Math.PI * 2, 28);
    mk.sphere(0.12, BRASS, { x, y: 3.98, z }, 12, 8);
    toroids.push(V(x, 3.8, z));
  }

  // ---- Jar rack --------------------------------------------------------------
  const R = PART.jars;
  const JAR = { r: 0.19, h: 0.52, y: 0.9, pitch: 0.6 };
  const jarJobs = LAYOUT.jobs.map((j) => j.id).filter((id) => JOB_ICON[id]);
  const jarX = (i) => R.x + (i - (jarJobs.length - 1) / 2) * JAR.pitch;
  {
    mk.box(3.6, 0.08, 0.6, OAK, { x: R.x, y: 0.82, z: R.z });
    mk.box(3.6, 0.14, 0.03, OAK_DARK, { x: R.x, y: 0.68, z: R.z + 0.285 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mk.box(0.07, 0.82, 0.07, IRON, { x: R.x + sx * 1.72, z: R.z + sz * 0.25 });
    mk.box(3.5, 0.04, 0.5, OAK_DARK, { x: R.x, y: 0.22, z: R.z });
    for (const sz of [-1, 1]) mk.box(3.5, 0.03, 0.025, IRON_DARK, { x: R.x, y: 0.22, z: R.z + sz * 0.25 });
    // Spare coils and a crate on the bottom shelf.
    for (const [px, c] of [[-1.1, COPPER_DARK], [-0.7, COPPER], [0.9, COPPER_DARK]]) mk.torus(0.13, 0.05, c, { x: R.x + px, y: 0.31, z: R.z, rx: Math.PI / 2 }, Math.PI * 2, 14);
    mk.box(0.5, 0.3, 0.4, OAK_DARK, { x: R.x + 0.2, y: 0.26, z: R.z });
    jarJobs.forEach((id, i) => {
      const x = jarX(i);
      const z = R.z;
      mk.cyl(JAR.r + 0.03, JAR.r + 0.03, 0.03, OAK_DARK, { x, y: JAR.y - 0.03, z }, 16);
      mk.cyl(JAR.r + 0.006, JAR.r + 0.006, 0.15, TIN, { x, y: JAR.y, z }, 18);
      mk.cyl(JAR.r + 0.01, JAR.r + 0.01, 0.045, OAK, { x, y: JAR.y + JAR.h, z }, 16);
      mk.cyl(0.016, 0.016, 0.24, BRASS, { x, y: JAR.y + JAR.h + 0.04, z }, 6);
      mk.sphere(0.045, BRASS, { x, y: JAR.y + JAR.h + 0.29, z }, 10, 8);
    });
    // A brass bus bar joining the terminals, down to the pylons at both ends.
    const by = JAR.y + JAR.h + 0.29;
    mk.add(rod(V(jarX(0), by, R.z), V(jarX(jarJobs.length - 1), by, R.z), 0.014, 0.014, 6), BRASS);
  }

  // ---- Switch console --------------------------------------------------------
  const Cn = PART.console;
  {
    const x = Cn.x;
    const z = Cn.z;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mk.box(0.08, 0.08, 0.08, IRON_DARK, { x: x + sx * 0.25, z: z + sz * 0.45 });
    mk.box(0.62, 0.82, 1.0, OAK, { x, y: 0.08, z });
    mk.box(0.66, 0.04, 1.04, OAK_DARK, { x, y: 0.9, z });
    for (const sz of [-1, 1]) mk.box(0.64, 0.7, 0.02, OAK_DARK, { x, y: 0.14, z: z + sz * 0.501 });
    mk.box(0.02, 0.6, 0.85, OAK_DARK, { x: x + 0.311, y: 0.2, z });
    // A slate board standing on it, facing east (the operator's side).
    mk.box(0.08, 0.72, 0.96, SLATE, { x: x - 0.18, y: 0.94, z });
    mk.box(0.1, 0.04, 1.0, IRON_DARK, { x: x - 0.18, y: 1.66, z });
    // Knife-switch jaws (low) and hinge clips (high) for two blades.
    for (const bz of [-0.09, 0.09]) {
      mk.box(0.07, 0.07, 0.035, COPPER, { x: x - 0.1, y: 1.0, z: z + bz });
      mk.box(0.07, 0.06, 0.06, CERAMIC, { x: x - 0.12, y: 0.98, z: z + bz });
      mk.box(0.06, 0.06, 0.035, COPPER, { x: x - 0.11, y: 1.5, z: z + bz });
      mk.box(0.05, 0.05, 0.06, CERAMIC, { x: x - 0.12, y: 1.49, z: z + bz });
    }
    mk.add(rod(V(x - 0.12, 1.525, z - 0.14), V(x - 0.12, 1.525, z + 0.14), 0.012, 0.012, 6), BRASS);
    // Two dials either side of the switch.
    for (const sz of [-1, 1]) {
      mk.cyl(0.11, 0.11, 0.03, BRASS, { x: x - 0.125, y: 1.3, z: z + sz * 0.33, rz: -Math.PI / 2, center: true }, 18);
      mk.cyl(0.095, 0.095, 0.02, '#d8cfb4', { x: x - 0.11, y: 1.3, z: z + sz * 0.33, rz: -Math.PI / 2, center: true }, 18);
    }
    // Cables from the console into the floor.
    mk.tube([[x - 0.22, 1.0, z - 0.4], [x - 0.3, 0.6, z - 0.55], [x - 0.35, 0.05, z - 0.75]], 0.035, RUBBER, {}, 10);
  }
  // The switch blades: a separate group, hinged at the top clips.
  const swGroup = new THREE.Group();
  swGroup.position.set(Cn.x - 0.12, 1.525, Cn.z);
  root.add(swGroup);
  {
    const k = new Kit({ grade: false });
    for (const bz of [-0.09, 0.09]) k.box(0.02, 0.5, 0.025, COPPER, { y: -0.5, z: bz });
    k.box(0.04, 0.04, 0.3, IRON_DARK, { y: -0.48 });
    k.add(rod(V(0, -0.47, 0), V(0.16, -0.47, 0), 0.016, 0.016, 6), IRON_DARK);
    k.add(rod(V(0.16, -0.47, -0.12), V(0.16, -0.47, 0.12), 0.035, 0.035, 10), '#3a2414');
    for (const s of [-1, 1]) k.sphere(0.04, '#2a180e', { x: 0.16, y: -0.47, z: s * 0.13 }, 8, 6);
    addKit(k, swGroup);
  }
  const SW_OPEN = 2.55; // raised, up and out toward the operator
  const SW_SHUT = 0;
  swGroup.rotation.z = SW_OPEN;
  // Dial needles.
  const needles = [];
  for (const sz of [-1, 1]) {
    const n = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.08, 0.012).translate(0, 0.035, 0), new THREE.MeshBasicMaterial({ color: 0x1a1410 }));
    n.position.set(Cn.x - 0.098, 1.3, Cn.z + sz * 0.33);
    root.add(n);
    needles.push(n);
  }

  // ---- Floor cables ------------------------------------------------------------
  {
    const [pw, pe] = toroids;
    const c = (pts, r = 0.05, col = RUBBER) => mk.tube(pts, r, col, {}, 28);
    const fy = 0.05;
    c([[pw.x + 0.45, 0.3, pw.z + 0.2], [pw.x + 0.7, fy, pw.z + 0.35], [R.x - 1.4, fy, R.z + 0.55], [R.x - 1.75, 0.4, R.z + 0.1], [R.x - 1.7, 0.85, R.z]]);
    c([[pe.x - 0.45, 0.3, pe.z + 0.2], [pe.x - 0.7, fy, pe.z + 0.35], [R.x + 1.4, fy, R.z + 0.55], [R.x + 1.75, 0.4, R.z + 0.1], [R.x + 1.7, 0.85, R.z]]);
    c([[pe.x + 0.4, 0.25, pe.z + 0.35], [pe.x + 0.6, fy, pe.z + 0.9], [Cn.x - 0.1, fy, Cn.z - 1.2], [Cn.x - 0.35, fy, Cn.z - 0.75]]);
    c([[Cn.x - 0.36, fy, Cn.z + 0.3], [Cn.x - 0.9, fy, Cn.z + 0.95], [1.6, fy, 1.1], [0.6, fy, 1.05], [0.2, 0.12, 0.84], [0.1, 0.45, 0.8]], 0.04);
    c([[pw.x - 0.3, 0.3, pw.z + 0.45], [pw.x - 0.6, fy, pw.z + 1.2], [-2.6, fy, 0.3], [-2.2, fy, 0.95], [-1.2, 0.1, 0.92], [-1.1, 0.5, 0.86]], 0.04);
    // Sagging leads from the toroids up to the ring.
    c([[pw.x + 0.5, 3.7, pw.z + 0.3], [pw.x + 0.9, 3.2, pw.z + 1.2], [-1.9, 3.7, -1.2], [-1.85, 4.15, -0.95]], 0.035);
    c([[pe.x - 0.5, 3.7, pe.z + 0.3], [pe.x - 0.9, 3.15, pe.z + 1.2], [0.5, 3.6, -1.2], [0.35, 4.15, -0.95]], 0.035);
  }
  addKit(mk);

  // Brass plates with each chore's pictogram on the rack's apron.
  {
    const PW = 256;
    const PH = 112;
    const canvas = document.createElement('canvas');
    canvas.width = PW;
    canvas.height = PH * jarJobs.length;
    const g = canvas.getContext('2d');
    jarJobs.forEach((id, i) => {
      const y = i * PH;
      const grd = g.createLinearGradient(0, y, 0, y + PH);
      grd.addColorStop(0, '#c9a45a');
      grd.addColorStop(0.5, '#a8843a');
      grd.addColorStop(1, '#7a5e28');
      g.fillStyle = grd;
      g.fillRect(0, y, PW, PH);
      g.strokeStyle = '#4a3618';
      g.lineWidth = 6;
      g.strokeRect(5, y + 5, PW - 10, PH - 10);
      g.fillStyle = '#5a4220';
      for (const [rx, ry] of [[16, 16], [PW - 16, 16], [16, PH - 16], [PW - 16, PH - 16]]) {
        g.beginPath();
        g.arc(rx, y + ry, 5, 0, 7);
        g.fill();
      }
      const job = LAYOUT.jobs.find((j) => j.id === id);
      g.fillStyle = job.color;
      g.fillRect(PW - 70, y + 24, 36, PH - 48);
      g.strokeStyle = '#3a2a14';
      g.lineWidth = 3;
      g.strokeRect(PW - 70, y + 24, 36, PH - 48);
      drawIcon(g, JOB_ICON[id], 96, y + PH / 2, PH * 0.32, '#2a1e10');
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const parts = jarJobs.map((id, i) => {
      const pg = new THREE.PlaneGeometry(0.34, 0.15);
      const uv = pg.attributes.uv;
      const n = jarJobs.length;
      for (let k = 0; k < uv.count; k++) uv.setY(k, (n - 1 - i + uv.getY(k)) / n);
      pg.translate(jarX(i), 0.68, R.z + 0.302);
      return pg;
    });
    const plates = new THREE.Mesh(mergeAll(parts), new THREE.MeshToonMaterial({ map: tex, gradientMap }));
    root.add(plates);
  }

  // ---- The body ------------------------------------------------------------------
  const body = new THREE.Group(); // everything that twitches when the current runs
  root.add(body);
  const bk = new Kit({ grade: false });
  // Head: blocky, flat-topped, lying face up with the crown to the west,
  // propped on a block and turned a little toward the south side.
  bk.box(0.28, 0.08, 0.46, OAK_DARK, { x: -1.52, y: Y0 });
  bk.at({ x: HEAD.x, y: HEAD.y, z: HEAD.z, rx: HEAD.roll, s: HEAD.s }, (k) => {
    const c = { center: true };
    k.box(0.32, 0.38, 0.4, SKIN, { ...c, x: -0.08 }); // cranium
    k.box(0.21, 0.31, 0.36, SKIN, { ...c, x: 0.14, y: -0.01 }); // jaw
    k.box(0.05, 0.27, 0.31, SKIN_DARK, { ...c, x: 0.255, y: -0.02 }); // square chin
    for (const s of [-1, 1]) k.box(0.16, 0.2, 0.02, SKIN_SHADE, { ...c, x: 0.14, y: 0.0, z: s * 0.18 }); // hollow cheeks
    // Hair: a flat black slab on the crown, a ragged fringe on the forehead.
    k.box(0.05, 0.36, 0.39, HAIR, { ...c, x: -0.24, y: 0.015 });
    k.box(0.03, 0.29, 0.32, HAIR, { ...c, x: -0.275, y: 0.02 });
    for (let n = 0; n < 5; n++) k.box(0.005, 0.25, 0.008, HAIR_LIGHT, { ...c, x: -0.291, y: 0.02, z: -0.12 + n * 0.06 });
    k.box(0.12, 0.045, 0.43, HAIR, { ...c, x: -0.16, y: 0.2 });
    for (const s of [-1, 1]) k.box(0.09, 0.3, 0.03, HAIR, { ...c, x: -0.18, y: 0.04, z: s * 0.205 });
    for (const s of [-1, 1]) k.box(0.1, 0.05, 0.03, HAIR, { ...c, x: -0.09, y: 0.15, z: s * 0.205 }); // sideburns
    const fr = rng(41);
    for (let n = 0; n < 7; n++) {
      const len = 0.04 + fr() * 0.06;
      k.box(len, 0.04, 0.058, HAIR, { ...c, x: -0.1 + len / 2, y: 0.2, z: -0.174 + n * 0.058 });
    }
    // Stitched scar across the forehead.
    k.box(0.016, 0.01, 0.28, SCAR, { ...c, x: -0.005, y: 0.192, ry: 0.15 });
    for (let n = 0; n < 7; n++) k.box(0.06, 0.012, 0.012, STITCH, { ...c, x: -0.005 + (n - 3) * 0.006, y: 0.195, z: -0.12 + n * 0.04 });
    // The face, kept bold so it reads from across the hall: a lighter face
    // plate, a heavy brow, deep sockets with the lids shut, a long nose, a
    // stitched slot of a mouth.
    k.box(0.2, 0.012, 0.33, SKIN_LIGHT, { ...c, x: 0.145, y: 0.148 });
    k.box(0.08, 0.085, 0.4, SKIN_DARK, { ...c, x: 0.06, y: 0.2 });
    for (const s of [-1, 1]) {
      k.box(0.075, 0.02, 0.12, SOCKET, { ...c, x: 0.125, y: 0.153, z: s * 0.09 });
      k.box(0.03, 0.024, 0.1, SKIN_SHADE, { ...c, x: 0.145, y: 0.155, z: s * 0.09 }); // shut lid
      k.box(0.07, 0.14, 0.035, SKIN_DARK, { ...c, x: -0.02, y: 0.0, z: s * 0.212 }); // ears
    }
    k.box(0.12, 0.1, 0.08, SKIN, { ...c, x: 0.165, y: 0.19 });
    k.box(0.05, 0.05, 0.085, SKIN_DARK, { ...c, x: 0.2, y: 0.205 });
    k.box(0.024, 0.04, 0.09, SOCKET, { ...c, x: 0.205, y: 0.163 });
    k.box(0.025, 0.014, 0.19, LIPS, { ...c, x: 0.232, y: 0.152 });
    for (let n = 0; n < 3; n++) k.box(0.06, 0.018, 0.012, STITCH, { ...c, x: 0.232, y: 0.156, z: -0.06 + n * 0.06 });
  });
  {
    // Neck, bolts and clamps.
    bk.add(rod(V(-1.34, Y0 + 0.26, 0.04), V(-1.0, Y0 + 0.2, 0), 0.15, 0.16, 14), SKIN);
    for (const s of [-1, 1]) {
      bk.box(0.12, 0.12, 0.03, IRON_DARK, { x: -1.16, y: Y0 + 0.13, z: s * 0.14 });
      bk.add(rod(V(-1.16, Y0 + 0.2, s * 0.15), V(-1.16, Y0 + 0.27, s * 0.4), 0.05, 0.05, 10), '#70757c');
      bk.add(rod(V(-1.16, Y0 + 0.265, s * 0.385), V(-1.16, Y0 + 0.275, s * 0.425), 0.075, 0.075, 6), '#4a4e54');
      for (const dx of [-0.04, 0.04]) bk.sphere(0.012, IRON, { x: -1.16 + dx, y: Y0 + 0.22, z: s * 0.158 }, 6, 4);
    }
    // Stitches round the neck.
    bk.box(0.008, 0.01, 0.24, STITCH, { x: -1.06, y: Y0 + 0.335, z: 0 });
    for (let n = 0; n < 6; n++) bk.box(0.035, 0.012, 0.01, STITCH, { x: -1.06, y: Y0 + 0.334, z: -0.1 + n * 0.04 });
  }
  // Shoulders and the left arm, lying on top of the sheet.
  for (const s of [-1, 1]) bk.sphere(0.2, SKIN, { x: -0.96, y: Y0 + 0.2, z: s * 0.33 }, 16, 12);
  const armOn = (x, z, r) => Y0 + drape(x, z) + r * 0.9;
  {
    const sh = V(-0.96, Y0 + 0.22, -0.42);
    const el = V(-0.38, armOn(-0.38, -0.5, 0.12), -0.5);
    const wr = V(0.18, armOn(0.18, -0.46, 0.09), -0.46);
    bk.add(rod(sh, el, 0.14, 0.12, 14), SKIN);
    bk.sphere(0.12, SKIN, { x: el.x, y: el.y, z: el.z }, 12, 10);
    bk.add(rod(el, wr, 0.12, 0.09, 14), SKIN);
    stitchRing(bk, sh.clone().lerp(el, 0.12), el.clone().sub(sh).normalize(), 0.14);
    stitchRing(bk, wr.clone().lerp(el, 0.06), wr.clone().sub(el).normalize(), 0.1);
    hand(bk, wr, V(1, -0.05, 0.08).normalize(), V(0, 1, 0), false);
    // Manacle and chain to the eye-bolt on the north edge.
    bk.add(new THREE.TorusGeometry(0.105, 0.028, 6, 14).rotateY(Math.PI / 2).translate(wr.x - 0.03, wr.y, wr.z), IRON);
    chain(bk, V(wr.x, wr.y - 0.06, wr.z - 0.1), V(0.3, Y0 - 0.1, -0.9), 7, 0.05);
  }
  // Big boots standing up at the east end.
  for (const s of [-1, 1]) {
    const bz = s * 0.19;
    bk.at({ x: 1.42, y: Y0, z: bz, rx: s * 0.32 }, (k) => {
      k.add(rod(V(-0.32, 0.13, 0), V(0.02, 0.14, 0), 0.13, 0.14, 12), BOOT); // shaft
      k.box(0.22, 0.48, 0.22, BOOT, { x: 0.08, y: 0.0 });
      k.cyl(0.11, 0.11, 0.22, BOOT, { x: 0.08, y: 0.48, rx: Math.PI / 2, center: true }, 12);
      k.box(0.09, 0.56, 0.25, SOLE, { x: 0.22, y: -0.02 });
      k.box(0.11, 0.15, 0.25, SOLE, { x: 0.23, y: -0.02 });
      k.box(0.23, 0.12, 0.23, BOOT_DARK, { x: 0.08, y: 0.4 }); // toe cap
      for (let j = 0; j < 4; j++) k.box(0.01, 0.012, 0.14, '#3a3430', { x: -0.035, y: 0.2 + j * 0.06 });
      k.box(0.25, 0.03, 0.245, '#2a2624', { x: 0.08, y: 0.08 });
    });
  }
  // Leather straps over chest, waist and shins, buckled on the south side.
  const strapAt = (x, arm) => {
    const pts = [];
    for (let k = 0; k <= 26; k++) {
      const z = -0.87 + (k / 26) * 1.74;
      let y = Math.abs(z) < SHEET_W / 2 ? Y0 + drape(x, z) : Y0;
      if (arm && Math.abs(z - arm.z) < arm.r) y = Math.max(y, arm.y + Math.sqrt(arm.r * arm.r - (z - arm.z) ** 2));
      pts.push(V(x, y + 0.012, z));
    }
    pts.unshift(V(x, Y0 - 0.12, -0.87));
    pts.push(V(x, Y0 - 0.12, 0.87));
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k];
      const b = pts[k + 1];
      const side = Math.abs(a.z) > 0.86 && Math.abs(b.z) > 0.86;
      bk.add(bar(a, b, 0.11, 0.018, side ? V(0, 0, Math.sign(a.z)) : V(0, 1, 0)), LEATHER);
    }
    const bi = pts.findIndex((p) => p.z > 0.5);
    const bp = pts[bi];
    bk.box(0.15, 0.025, 0.1, BRASS, { x: bp.x, y: bp.y - 0.008, z: bp.z, rx: -0.5 });
    bk.box(0.09, 0.03, 0.06, LEATHER, { x: bp.x, y: bp.y - 0.004, z: bp.z, rx: -0.5 });
  };
  strapAt(-0.6, { z: -0.47, y: armOn(-0.6, -0.47, 0.13) - 0.02, r: 0.13 });
  strapAt(0.02, { z: -0.47, y: armOn(0.02, -0.47, 0.1) - 0.02, r: 0.1 });
  strapAt(1.02, null);
  // The open, empty manacle on the south edge: the right arm got loose.
  bk.add(new THREE.TorusGeometry(0.1, 0.025, 6, 14, Math.PI * 1.4).rotateX(0.4).translate(-0.72, Y0 - 0.32, 0.95), IRON);
  chain(bk, V(-0.72, Y0 - 0.1, 0.9), V(-0.72, Y0 - 0.22, 0.95), 3, 0.05);
  // Sheet hems.
  for (const hx of [SHEET_X0 + 0.01, SHEET_X1 - 0.01]) {
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const z = -SHEET_W / 2 + (k / 16) * SHEET_W;
      pts.push([hx, Y0 + drape(hx, z) + 0.008, z]);
    }
    bk.tube(pts, 0.022, SHEET_DARK, {}, 32);
  }
  addKit(bk, body);

  // The chest: bare from the collarbones to the sheet, with the electrode
  // plate the lance points at. Its own mesh so it can breathe.
  const chest = new THREE.Group();
  chest.position.y = Y0;
  body.add(chest);
  const PLATE = V(-0.82, Y0 + 0.485, 0);
  {
    const k = new Kit({ grade: false });
    k.cyl(1, 1, 0.54, SKIN, { x: -0.87, y: 0, rz: Math.PI / 2, sx: 0.475, sz: 0.36, center: true }, 20);
    k.cyl(1, 1, 0.26, SKIN, { x: -0.5, y: 0, rz: Math.PI / 2, sx: 0.45, sz: 0.335, center: true }, 20);
    // Ribs under the skin.
    for (const s of [-1, 1]) for (let r = 0; r < 3; r++) k.box(0.025, 0.01, 0.16, SKIN_DARK, { x: -0.62 + r * 0.07, y: 0.425 - r * 0.012, z: s * 0.17, ry: s * 0.35, center: true });
    // Y incision: collarbones to the sternum, then down under the sheet.
    for (const s of [-1, 1]) {
      const a = V(-1.05, 0.36, s * 0.24);
      const b = V(-0.92, 0.465, 0);
      k.add(bar(a, b, 0.012, 0.01), STITCH);
      for (let j = 1; j < 5; j++) {
        const p = a.clone().lerp(b, j / 5);
        k.box(0.04, 0.01, 0.008, STITCH, { x: p.x, y: p.y, z: p.z, ry: s * 0.5 + Math.PI / 2, center: true });
      }
    }
    k.box(0.46, 0.01, 0.014, STITCH, { x: -0.68, y: 0.468, z: 0 });
    for (let j = 0; j < 9; j++) k.box(0.012, 0.01, 0.05, STITCH, { x: -0.88 + j * 0.05, y: 0.469, z: 0 });
    // Copper electrode plate with a terminal post.
    k.cyl(0.11, 0.115, 0.025, COPPER, { x: PLATE.x, y: 0.462, z: 0 }, 18);
    k.torus(0.1, 0.008, COPPER_DARK, { x: PLATE.x, y: 0.488, z: 0, rx: Math.PI / 2 }, Math.PI * 2, 18);
    k.cyl(0.02, 0.025, 0.06, BRASS, { x: PLATE.x, y: 0.485, z: 0 }, 8);
    k.sphere(0.03, BRASS, { x: PLATE.x, y: 0.55, z: 0 }, 8, 6);
    addKit(k, chest);
  }

  // The sheet.
  const sheetGeo = new THREE.PlaneGeometry(SHEET_X1 - SHEET_X0, SHEET_W, 30, 18);
  sheetGeo.rotateX(-Math.PI / 2);
  sheetGeo.translate((SHEET_X0 + SHEET_X1) / 2, 0, 0);
  const sp = sheetGeo.attributes.position;
  const sheetBase = new Float32Array(sp.count);
  const sheetHeave = new Float32Array(sp.count);
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const z = sp.getZ(i);
    const y = Y0 + drape(x, z);
    sp.setY(i, y);
    sheetBase[i] = y;
    // How much this bit rises when the chest breathes.
    sheetHeave[i] = (y - Y0) * Math.exp(-(((x + 0.35) / 0.4) ** 2));
  }
  sheetGeo.computeVertexNormals();
  const sheet = new THREE.Mesh(sheetGeo, new THREE.MeshToonMaterial({ color: SHEET, map: stainTexture(), gradientMap, side: THREE.DoubleSide }));
  body.add(sheet);

  // The right arm: hangs off the south edge, a group of its own (it moves).
  const shoulder = new THREE.Group();
  shoulder.position.set(-0.97, Y0 + 0.22, 0.36);
  body.add(shoulder);
  const elbow = new THREE.Group();
  const EL = V(0.12, -0.17, 0.6); // relative to the shoulder
  elbow.position.copy(EL);
  shoulder.add(elbow);
  {
    const k = new Kit({ grade: false });
    k.add(rod(V(0, 0, 0), EL, 0.14, 0.12, 14), SKIN);
    k.sphere(0.12, SKIN, { x: EL.x, y: EL.y, z: EL.z }, 12, 10);
    stitchRing(k, EL.clone().multiplyScalar(0.14), EL.clone().normalize(), 0.14);
    addKit(k, shoulder);
    const f = new Kit({ grade: false });
    const WR = V(0.08, -0.54, 0.07);
    f.add(rod(V(0, 0, 0), WR, 0.12, 0.09, 14), SKIN);
    stitchRing(f, WR.clone().multiplyScalar(0.94), WR.clone().normalize(), 0.1);
    hand(f, WR, WR.clone().normalize(), V(0, 0, 1), true);
    addKit(f, elbow);
  }

  // Eyes: hidden until it wakes, then amber.
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffa62a, transparent: true, opacity: 0 });
  const eyes = new THREE.Group();
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 6).scale(1, 0.5, 1.4), eyeMat);
    e.position.set(0.13, 0.165, s * 0.095);
    eyes.add(e);
  }
  const eyeGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: 0xff9a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  eyeGlow.position.set(0.12, 0.22, 0);
  eyeGlow.scale.setScalar(0.55);
  eyes.add(eyeGlow);
  eyes.position.set(HEAD.x, HEAD.y, HEAD.z); // the head's pivot (see the head above)
  eyes.rotation.x = HEAD.roll;
  eyes.scale.setScalar(HEAD.s);
  body.add(eyes);
  eyes.visible = false;

  // ---- Jars: glass, and a glowing charge column in the chore's colour ------------
  const glassMat = new THREE.MeshToonMaterial({ color: '#9fb4a8', gradientMap, transparent: true, opacity: 0.28, depthWrite: false });
  const jars = jarJobs.map((id, i) => {
    const x = jarX(i);
    const job = LAYOUT.jobs.find((j) => j.id === id);
    const col = new THREE.Color(job.color);
    const hsl = col.getHSL({});
    const hot = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.25), Math.min(0.62, hsl.l * 1.15));
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r, JAR.r, JAR.h, 18, 1, true).translate(0, JAR.h / 2, 0), glassMat);
    glass.position.set(x, JAR.y, R.z);
    glass.renderOrder = 3;
    root.add(glass);
    const colMat = new THREE.MeshBasicMaterial({ color: hot });
    const column = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r * 0.72, JAR.r * 0.72, 1, 14).translate(0, 0.5, 0), colMat);
    column.position.set(x, JAR.y + 0.02, R.z);
    column.scale.y = 0.001;
    column.visible = false;
    root.add(column);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.set(x, JAR.y + 0.3, R.z);
    halo.scale.setScalar(0.9);
    root.add(halo);
    return { id, column, colMat, hot, halo, lvl: 0, target: 0, ph: i * 1.3 };
  });

  // ---- Overhead: the ring, the lance, the skylight -------------------------------
  const RING = V(PLATE.x, 4.2, 0);
  const LANCE_TIP = V(PLATE.x, 2.2, 0);
  {
    const k = new Kit({ grade: false });
    k.torus(1.5, 0.07, IRON, { x: RING.x, y: RING.y, z: RING.z, rx: Math.PI / 2 }, Math.PI * 2, 40);
    k.torus(1.36, 0.03, COPPER, { x: RING.x, y: RING.y - 0.06, z: RING.z, rx: Math.PI / 2 }, Math.PI * 2, 40);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      k.cyl(0.035, 0.035, 0.1, CERAMIC, { x: RING.x + Math.cos(a) * 1.43, y: RING.y - 0.09, z: RING.z + Math.sin(a) * 1.43 }, 8);
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const p = V(RING.x + Math.cos(a) * 1.5, RING.y, RING.z + Math.sin(a) * 1.5);
      k.add(bar(p, V(RING.x, RING.y + 0.05, RING.z), 0.05, 0.05), IRON_DARK);
      chain(k, p.clone().setY(RING.y + 0.05), V(p.x * 0.9 + RING.x * 0.1, ROOM.height - 0.05, p.z * 0.9), 15, 0.085);
    }
    k.cyl(0.14, 0.18, 0.22, IRON, { x: RING.x, y: RING.y - 0.12, z: RING.z }, 14);
    for (let i = 0; i < 4; i++) k.cyl(0.11 - i * 0.012, 0.12 - i * 0.012, 0.05, CERAMIC, { x: RING.x, y: RING.y - 0.32 - i * 0.12, z: RING.z }, 12);
    k.add(rod(V(RING.x, RING.y - 0.12, RING.z), LANCE_TIP, 0.04, 0.012, 10), COPPER);
    k.sphere(0.04, BRASS, { x: LANCE_TIP.x, y: LANCE_TIP.y, z: LANCE_TIP.z }, 10, 8);
    // Electrode leads from the neck bolts up to the ring.
    k.tube([[-1.16, Y0 + 0.275, -0.42], [-1.25, Y0 + 0.55, -0.6], [-1.3, 2.6, -0.95], [-1.25, RING.y - 0.06, -1.34]], 0.02, RUBBER, {}, 24);
    k.tube([[-1.16, Y0 + 0.275, 0.42], [-1.3, Y0 + 0.22, 0.66], [-1.95, Y0 + 0.25, 0.62], [-2.25, 2.4, 0.3], [-2.3, RING.y - 0.06, 0.05]], 0.02, RUBBER, {}, 28);
    // The skylight: a lead-glazed hatch in the ceiling between two beams.
    const SK = { x: -0.2, z: 0, w: 2.8, d: 2.0, y: ROOM.height - 0.02 };
    k.box(SK.w + 0.3, 0.04, 0.15, OAK_DARK, { x: SK.x, y: SK.y - 0.04, z: SK.z - SK.d / 2 });
    k.box(SK.w + 0.3, 0.04, 0.15, OAK_DARK, { x: SK.x, y: SK.y - 0.04, z: SK.z + SK.d / 2 });
    k.box(0.15, 0.04, SK.d, OAK_DARK, { x: SK.x - SK.w / 2, y: SK.y - 0.04, z: SK.z });
    k.box(0.15, 0.04, SK.d, OAK_DARK, { x: SK.x + SK.w / 2, y: SK.y - 0.04, z: SK.z });
    for (let i = 1; i < 6; i++) k.box(0.025, 0.02, SK.d, '#1a1a1c', { x: SK.x - SK.w / 2 + (i * SK.w) / 6, y: SK.y - 0.03, z: SK.z });
    for (let i = 1; i < 4; i++) k.box(SK.w, 0.02, 0.025, '#1a1a1c', { x: SK.x, y: SK.y - 0.03, z: SK.z - SK.d / 2 + (i * SK.d) / 4 });
    const m = addKit(k);
    overhead.push(m, root.children[root.children.length - 1]);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(SK.w, SK.d).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4c5f86, fog: false }));
    glass.position.set(SK.x, SK.y, SK.z);
    root.add(glass);
    overhead.push(glass);
    // Moonlight falling through it onto the slab.
    const H = SK.y - 0.05;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.25, 1.75, H, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 0.72).translate(0, -H / 2, 0),
      new THREE.MeshBasicMaterial({ map: coneTexture(), color: 0x8fa8d8, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    );
    shaft.position.set(SK.x, SK.y - 0.02, SK.z);
    shaft.renderOrder = 2;
    root.add(shaft);
    overhead.push(shaft);
  }
  // A cold pool of light on the floor round the slab.
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0x6f88c0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.scale.set(7.5, 1, 5);
  pool.position.set(0, 0.03, 0);
  pool.renderOrder = -1;
  root.add(pool);

  // The one real light: cold, from the skylight, strobing during the strike.
  const BASE_COL = new THREE.Color(0x9fb8ff);
  const ARC_COL = new THREE.Color(0xe4ecff);
  const light = new THREE.PointLight(0x9fb8ff, 0, 9, 1.4);
  light.position.set(0, 3.4, 0);
  root.add(light);
  const LIGHT_BASE = 10;

  // ---- Charge: toroid glow, sparks, arcs -----------------------------------------
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xa9c4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const toroidGlows = toroids.map((p) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.2, 8, 28).rotateX(Math.PI / 2), glowMat);
    m.position.copy(p);
    root.add(m);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: 0x9fb8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.position.copy(p).add(V(0, 0.15, 0));
    s.scale.setScalar(2.6);
    root.add(s);
    return { m, s };
  });
  const SPARKS = 48;
  const spPos = new Float32Array(SPARKS * 3).fill(-50);
  const spVel = new Float32Array(SPARKS * 3);
  const spLife = new Float32Array(SPARKS);
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const sparks = new THREE.Points(spGeo, new THREE.PointsMaterial({ map: poolTexture(), color: 0xcfe0ff, size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false;
  root.add(sparks);
  let spNext = 0;
  const spark = (p, n, speed) => {
    for (let k = 0; k < n; k++) {
      const i = spNext++ % SPARKS;
      spPos.set([p.x, p.y, p.z], i * 3);
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 0.8 + 0.2;
      spVel.set([Math.cos(a) * speed * u, (Math.random() * 0.8 + 0.2) * speed, Math.sin(a) * speed * u], i * 3);
      spLife[i] = 0.4 + Math.random() * 0.5;
    }
  };
  // Arcs: a few jagged variants per path, one shown at random each frame.
  const arcCore = new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 1, depthWrite: false, fog: false });
  const arcGlow = new THREE.MeshBasicMaterial({ color: 0x7fa2ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const ringNear = (p) => {
    const d = V(p.x - RING.x, 0, p.z - RING.z).normalize().multiplyScalar(1.5);
    return V(RING.x + d.x, RING.y, RING.z + d.z);
  };
  const [tw, te] = toroids;
  const paths = [
    [tw.clone().add(V(0.35, 0.12, 0.4)), ringNear(tw)],
    [te.clone().add(V(-0.35, 0.12, 0.4)), ringNear(te)],
    [LANCE_TIP, PLATE.clone().add(V(0, 0.06, 0))],
    [tw.clone().add(V(0.5, 0.15, 0)), te.clone().add(V(-0.5, 0.15, 0))],
    [V(jarX(0), JAR.y + JAR.h + 0.3, R.z), tw.clone().add(V(0.2, -0.1, 0.4))],
    [V(jarX(jarJobs.length - 1), JAR.y + JAR.h + 0.3, R.z), te.clone().add(V(-0.2, -0.1, 0.4))],
  ];
  const ar = rng(77);
  const arcs = paths.map(([a, b], pi) => {
    const vars = [];
    for (let v = 0; v < 4; v++) {
      const len = a.distanceTo(b);
      const n = Math.max(6, Math.round(len * 5));
      const dir = b.clone().sub(a).normalize();
      const s1 = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).normalize();
      const s2 = new THREE.Vector3().crossVectors(dir, s1).normalize();
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const amp = Math.sin(u * Math.PI) * Math.min(0.35, len * 0.09);
        const p = a.clone().lerp(b, u);
        if (pi === 3) p.y += Math.sin(u * Math.PI) * 0.9; // the long arc bows up
        if (i && i < n) p.addScaledVector(s1, (ar() - 0.5) * 2 * amp).addScaledVector(s2, (ar() - 0.5) * 2 * amp);
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 4, 0.018, 4, false), arcCore));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 2, 0.07, 5, false), arcGlow));
      g.visible = false;
      root.add(g);
      vars.push(g);
    }
    return { vars, a, b };
  });
  const strikeFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: 0xcfe0ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  strikeFlash.position.copy(PLATE).add(V(0, 0.5, 0));
  strikeFlash.scale.setScalar(4);
  root.add(strikeFlash);

  // ---- State ---------------------------------------------------------------------
  // dormant -> strike (4 s of arcs) -> waking -> alive. `meta` (dev) overrides progress.
  const st = { total: 0, shown: 0, mode: 'dormant', t: 0, wake: 0, meta: null, live: null, since: null, timeScale: 1 };
  const T_DROP = 0.45;
  const T_ARCS = 4.0;
  const T_WAKE = 2.2;
  const applyProgress = (p) => {
    st.total = p.total;
    for (const j of jars) {
      const q = p.jobs?.[j.id];
      j.target = q && q.count ? q.solved / q.count : 0;
    }
    const full = st.total >= 0.999;
    if (full && st.mode === 'dormant') {
      // Just joined into a finished lab: no strike, it is already awake.
      const now = performance.now();
      if (st.meta == null && st.since != null && now - st.since < 4000) enter('alive');
      else enter('strike');
    } else if (!full && st.mode !== 'dormant') enter('dormant');
  };
  function enter(mode) {
    st.mode = mode;
    st.t = 0;
    if (mode === 'alive') {
      st.wake = 1;
      swGroup.rotation.z = SW_SHUT;
      for (const j of jars) j.lvl = j.target;
    }
    if (mode === 'dormant') {
      st.wake = 0;
      swGroup.rotation.z = SW_OPEN;
    }
  }

    let clock = 0;
  const api = {
    root,
    overhead,
    // The camera stays out of the hanging ring and the toroids.
    camBoxes: [
      { minX: M.x + RING.x - 1.65, maxX: M.x + RING.x + 1.65, minZ: M.z - 1.65, maxZ: M.z + 1.65, minY: 3.6, h: ROOM.height },
      ...toroids.map((p) => ({ minX: M.x + p.x - 0.8, maxX: M.x + p.x + 0.8, minZ: M.z + p.z - 0.8, maxZ: M.z + p.z + 0.8, minY: 3.5, h: 4.2 })),
    ],
    setProgress(p) {
      if (st.since == null) st.since = performance.now();
      st.live = p;
      if (st.meta == null) applyProgress(p);
    },
    // Dev: force the charge to k (0..1); null goes back to the real progress.
    setMeta(k) {
      st.meta = k == null || Number.isNaN(Number(k)) ? null : Math.max(0, Math.min(1, Number(k)));
      if (st.meta == null) {
        if (st.live) applyProgress(st.live);
        return;
      }
      const jobs = {};
      for (const j of jars) jobs[j.id] = { solved: st.meta, count: 1 };
      applyProgress({ total: st.meta, jobs });
    },
    get mode() {
      return st.mode;
    },
    get strikeT() {
      return st.mode === 'strike' ? st.t : 0;
    },
    set timeScale(v) {
      st.timeScale = v;
    },
    update(dtReal) {
      const dt = dtReal * st.timeScale;
      clock += dt;
      const t = clock;
      st.t += dt;
      st.shown += (st.total - st.shown) * Math.min(1, dt * 1.5);
      // Jars fill toward their chore's progress.
      for (const j of jars) {
        j.lvl += (j.target - j.lvl) * Math.min(1, dt * 1.8);
        const L = j.lvl;
        j.column.visible = L > 0.004;
        j.column.scale.y = Math.max(0.001, L * (JAR.h - 0.06));
        const fl = 0.82 + 0.1 * Math.sin(t * 5.1 + j.ph) + 0.08 * Math.sin(t * 11.7 + j.ph * 2);
        j.colMat.color.copy(j.hot).multiplyScalar(0.8 + 0.25 * fl);
        j.halo.material.opacity = Math.min(0.5, L * 0.5 * fl);
        j.halo.position.y = JAR.y + 0.04 + L * (JAR.h - 0.06);
        j.halo.scale.setScalar(0.45 + L * 0.7);
      }
      const K = st.shown;
      let glow = K * K * 0.6;
      let lightK = LIGHT_BASE;
      let lightCol = BASE_COL;
      let arcOn = false;
      let jolt = 0;
      if (st.mode === 'strike') {
        const s = st.t;
        // The switch drops (it falls, then bounces in the jaws).
        const d = Math.min(1, s / T_DROP);
        swGroup.rotation.z = SW_OPEN + (SW_SHUT - SW_OPEN) * d * d - (d >= 1 ? Math.sin(Math.min(1, (s - T_DROP) / 0.25) * Math.PI) * 0.12 : 0);
        if (s >= T_DROP && s < T_DROP + T_ARCS) {
          arcOn = true;
          const u = (s - T_DROP) / T_ARCS;
          glow = 1;
          lightK = LIGHT_BASE + (Math.random() < 0.55 ? 40 + Math.random() * 60 : Math.random() * 10) * (1 - u * 0.3);
          lightCol = ARC_COL;
          jolt = Math.random() < 0.35 ? 1 : 0;
          strikeFlash.material.opacity = Math.random() < 0.4 ? 0.5 + Math.random() * 0.4 : 0.1;
          if (Math.random() < dt * 12) spark(PLATE, 3, 1.6);
          if (Math.random() < dt * 8) spark(toroids[Math.random() < 0.5 ? 0 : 1], 4, 1.2);
        } else strikeFlash.material.opacity = 0;
        if (s >= T_DROP + T_ARCS) enter('waking');
      } else if (st.mode === 'waking') {
        st.wake = Math.min(1, st.t / T_WAKE);
        swGroup.rotation.z = SW_SHUT;
        if (st.t >= T_WAKE) enter('alive');
        strikeFlash.material.opacity = 0;
        glow = 0.6 + 0.4 * (1 - st.wake);
      } else {
        strikeFlash.material.opacity = 0;
      }
      if (st.mode === 'alive') glow = 0.6;
      // Above half charge the toroids spit the odd spark.
      if (st.mode !== 'strike' && K > 0.5 && Math.random() < dt * (K - 0.5) * 3) {
        const p = toroids[Math.random() < 0.5 ? 0 : 1];
        const a = Math.random() * Math.PI * 2;
        spark(V(p.x + Math.cos(a) * 0.6, p.y + 0.1, p.z + Math.sin(a) * 0.6), 5, 1.1);
      }
      // A flicker on the toroids once they hold some charge.
      const gf = glow * (0.85 + 0.15 * Math.sin(t * 9.3) * Math.sin(t * 3.1));
      glowMat.opacity = Math.min(0.6, gf * 0.55);
      for (const g of toroidGlows) g.s.material.opacity = Math.min(0.9, gf * 0.7);
      // Arcs.
      for (const a of arcs) {
        const pick = arcOn && Math.random() < 0.7 ? Math.floor(Math.random() * a.vars.length) : -1;
        a.vars.forEach((v, i) => (v.visible = i === pick));
      }
      light.intensity = lightK;
      light.color.copy(lightCol);
      // The body jolts while the current runs.
      body.position.set(jolt ? (Math.random() - 0.5) * 0.02 : 0, jolt ? Math.random() * 0.025 : 0, 0);
      // Waking: eyes open amber, the right arm comes up, the chest starts to heave.
      const w = smoothStep(st.wake);
      eyes.visible = w > 0.01;
      eyeMat.opacity = w * (0.85 + 0.15 * Math.sin(t * 2.3));
      eyeGlow.material.opacity = w * 0.6;
      const tremor = w * (Math.sin(t * 13) * 0.012 + Math.sin(t * 7.7) * 0.01);
      shoulder.rotation.x = -0.44 * w + tremor + (jolt ? (Math.random() - 0.5) * 0.08 : 0);
      elbow.rotation.x = -1.55 * smoothStep(Math.max(0, st.wake * 1.4 - 0.4)) + tremor * 0.6;
      const breath = w * (0.5 + 0.5 * Math.sin(t * 1.6));
      chest.scale.y = 1 + 0.045 * breath;
      if (w > 0 || sheet.userData.heaved) {
        const p = sheetGeo.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, sheetBase[i] + sheetHeave[i] * 0.045 * breath * 2.2);
        p.needsUpdate = true;
        sheet.userData.heaved = w > 0;
      }
      // Sparks.
      for (let i = 0; i < SPARKS; i++) {
        if (spLife[i] <= 0) continue;
        spLife[i] -= dt;
        spVel[i * 3 + 1] -= 6 * dt;
        for (let c = 0; c < 3; c++) spPos[i * 3 + c] += spVel[i * 3 + c] * dt;
        if (spLife[i] <= 0) spPos[i * 3 + 1] = -50;
      }
      spGeo.attributes.position.needsUpdate = true;
      // Dials read the charge.
      for (const n of needles) n.rotation.x = 1.2 - 2.4 * Math.min(1, K + (arcOn ? Math.random() * 0.1 : 0));
    },
  };
  return api;
}

const smoothStep = (k) => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
};

function mergeAll(list) {
  const g = new THREE.BufferGeometry();
  let n = 0;
  for (const p of list) n += p.index ? p.index.count : p.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const p0 of list) {
    const p = p0.index ? p0.toNonIndexed() : p0;
    pos.set(p.attributes.position.array, o * 3);
    uv.set(p.attributes.uv.array, o * 2);
    nor.set(p.attributes.normal.array, o * 3);
    o += p.attributes.position.count;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

// Stitches round a limb: a dark seam with cross-ticks.
function stitchRing(k, at, axis, r) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), axis);
  k.add(new THREE.TorusGeometry(r * 1.0, 0.008, 4, 18).applyQuaternion(q).translate(at.x, at.y, at.z), STITCH);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const p = V(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(q).add(at);
    k.add(new THREE.BoxGeometry(0.008, 0.008, 0.045).applyQuaternion(q).translate(p.x, p.y, p.z), STITCH);
  }
}

// A big hand at the wrist, pointing along `dir`, palm facing -`up`.
function hand(k, wr, dir, up, limp, S = 1.3) {
  const side = new THREE.Vector3().crossVectors(up, dir).normalize();
  const nUp = new THREE.Vector3().crossVectors(dir, side).normalize();
  const basis = new THREE.Matrix4().makeBasis(side, nUp, dir).multiply(new THREE.Matrix4().makeScale(S, S, S));
  const put = (g, x, y, z) => g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z)).applyMatrix4(basis).translate(wr.x, wr.y, wr.z);
  k.add(put(new THREE.BoxGeometry(0.17, 0.075, 0.19), 0, 0, 0.1), SKIN);
  for (let i = 0; i < 4; i++) {
    const x = -0.06 + i * 0.04;
    const len = [0.1, 0.12, 0.115, 0.09][i];
    const curl = limp ? 0.5 : 0.2;
    const g = new THREE.BoxGeometry(0.036, 0.04, len).translate(0, 0, len / 2).applyMatrix4(new THREE.Matrix4().makeRotationX(curl));
    k.add(put(g, x, -0.005, 0.19), SKIN);
    k.add(put(new THREE.BoxGeometry(0.03, 0.01, 0.02).translate(0, 0, 0).applyMatrix4(new THREE.Matrix4().makeRotationX(curl)), x, 0.018, 0.19 + Math.cos(curl) * (len - 0.01)), SKIN_DARK);
  }
  const th = new THREE.BoxGeometry(0.04, 0.045, 0.1).translate(0, 0, 0.05).applyMatrix4(new THREE.Matrix4().makeRotationY(0.7));
  k.add(put(th, 0.08, -0.01, 0.06), SKIN);
}

// A chain of n links from a to b, sagging by `sag`.
function chain(k, a, b, n, sag) {
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const p = a.clone().lerp(b, u);
    p.y -= Math.sin(u * Math.PI) * sag;
    const dir = b.clone().sub(a).normalize();
    const g = new THREE.TorusGeometry(0.03, 0.009, 4, 10).scale(1, 1.6, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir));
    if (i % 2) g.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(dir, Math.PI / 2));
    k.add(g.translate(p.x, p.y, p.z), IRON_DARK);
  }
}

// Old stains on the sheet (the colour multiplies the sheet's own).
function stainTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  const r = rng(1931);
  for (let i = 0; i < 26; i++) {
    const x = r() * c.width;
    const y = r() * c.height;
    const rad = 14 + r() * 70;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    const rust = r() < 0.3;
    grd.addColorStop(0, rust ? 'rgba(110,40,30,0.45)' : 'rgba(150,120,60,0.35)');
    grd.addColorStop(0.7, rust ? 'rgba(110,40,30,0.18)' : 'rgba(150,120,60,0.12)');
    grd.addColorStop(1, 'rgba(150,120,60,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(x, y, rad, rad * (0.5 + r() * 0.5), r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // Fold creases.
  g.strokeStyle = 'rgba(80,70,50,0.18)';
  g.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((i * c.width) / 4 + (r() - 0.5) * 20, 0);
    g.lineTo((i * c.width) / 4 + (r() - 0.5) * 20, c.height);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
