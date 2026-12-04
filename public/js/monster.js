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
import { Kit, toonVC, outlineMaterial, gradientMap, beamMaterial } from './geom.js';
import { LAYOUT, ROOM } from '/shared/lab-layout.js';
import { MONSTER_PARTS } from '/shared/layout/mess.js';
import { rng } from '/shared/rng.js';
import { drawIcon } from './book-art.js';
import { buildBody, Y0 as BY0, chain } from './monster-body.js';

// Its own palette (the castle grade is off for all of it).
const STONE = '#4e4d4b';
const STONE_DARK = '#383735';
const OAK = '#4a3220';
const OAK_DARK = '#2e1f12';
const IRON = '#34373c';
const IRON_DARK = '#1d1f23';
const BRASS = '#a8843a';
const COPPER = '#a6643a';
const COPPER_DARK = '#6e3f24';
const CERAMIC = '#bdb5a0';
const CERAMIC_DARK = '#8f887a';
const RUBBER = '#191716';
const TIN = '#4e504e';
const SLATE = '#24262a';

// The slab top, and how much bigger than its model the body is drawn.
const S = 1.35;
const BX = 0.12; // the body sits a little east of the slab's middle
const TOP = 1.22;
const TOP_W = 5.3;
const TOP_D = 2.1;
const PART = Object.fromEntries(MONSTER_PARTS.map((p) => [p.id, p]));
const DAIS = { w: PART.slab.w, d: PART.slab.d };
// Body model space -> monster space.
const toRoot = (v) => new THREE.Vector3(BX + v.x * S, TOP + (v.y - BY0) * S, v.z * S);

// Which pictogram (book-art.js) stands for which chore on the jar plates.
export const JOB_ICON = { dec: 'drop', pat: 'coil', shd: 'crystal', fus: 'lightning', fil: 'stamp', lib: 'feather' };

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

  // ---- The body ------------------------------------------------------------------
  // Built in its own model space (monster-body.js) and scaled up onto the slab.
  const bodyRoot = new THREE.Group();
  bodyRoot.position.set(BX, TOP - BY0 * S, 0);
  bodyRoot.scale.setScalar(S);
  root.add(bodyRoot);
  const B = buildBody({ poolTexture, EDGE: TOP_D / 2 / S });
  bodyRoot.add(B.body);
  const { body, torso, chest, headPivot, shoulder, elbow, sheet, sheetGeo, sheetBase, sheetHeave } = B;
  const PLATE = toRoot(B.PLATE);
  const BOLTS = B.BOLTS.map(toRoot);
  const HEAD_ROLL = headPivot.rotation.x;
  const RING = V(PLATE.x, 4.45, 0);
  const LANCE_TIP = V(PLATE.x, PLATE.y + 0.8, 0);
  const SKY = { x: RING.x + 0.4, z: 0, w: 3.2, d: 2.2, y: ROOM.height - 0.02 };

  // ---- Dais and slab -----------------------------------------------------------
  // Two worn steps of a stone dais, a plinth, an oak top with iron bands.
  const mk = new Kit({ grade: false });
  {
    mk.box(DAIS.w, 0.15, DAIS.d, STONE_DARK, { y: 0 });
    mk.box(DAIS.w - 0.04, 0.012, DAIS.d - 0.04, '#2c2b2a', { y: 0.15 });
    mk.box(DAIS.w - 0.6, 0.15, DAIS.d - 0.6, STONE, { y: 0.15 });
    // Slab joints on the treads.
    for (let k = -5; k <= 5; k++) mk.box(0.025, 0.006, DAIS.d - 0.02, '#26252a', { x: k * 0.6, y: 0.15 });
    for (let k = -4; k <= 4; k++) mk.box(0.025, 0.006, DAIS.d - 0.62, '#26252a', { x: k * 0.65 + 0.3, y: 0.3 });
    const PL = { w: 5.0, d: 1.95 };
    mk.box(PL.w, 0.74, PL.d, STONE, { y: 0.3 });
    for (const s of [-1, 1]) for (const px of [-1.65, 0, 1.65]) mk.box(1.35, 0.44, 0.02, STONE_DARK, { x: px, y: 0.44, z: s * (PL.d / 2 + 0.005) });
    for (const s of [-1, 1]) mk.box(0.02, 0.44, 1.5, STONE_DARK, { x: s * (PL.w / 2 + 0.005), y: 0.44 });
    mk.box(PL.w + 0.1, 0.06, PL.d + 0.06, STONE_DARK, { y: 1.04 });
    mk.box(TOP_W, 0.12, TOP_D, OAK, { y: TOP - 0.12 });
    for (let k = 0; k < 10; k++) mk.box(TOP_W - 0.02, 0.004, 0.012, OAK_DARK, { y: TOP - 0.002, z: -TOP_D / 2 + 0.1 + k * 0.21 });
    for (const bx of [-2.3, -0.8, 0.8, 2.3]) mk.box(0.08, 0.14, TOP_D + 0.04, IRON_DARK, { x: bx, y: TOP - 0.13 });
    // Corner posts with rings, eye-bolts along the edges for the chains.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const x = sx * (TOP_W / 2 - 0.1);
        const z = sz * (TOP_D / 2 - 0.08);
        mk.cyl(0.06, 0.07, 0.36, IRON, { x, y: TOP, z }, 10);
        mk.sphere(0.08, IRON, { x, y: TOP + 0.37, z }, 10, 8);
        mk.torus(0.09, 0.018, IRON_DARK, { x: x - sx * 0.08, y: TOP + 0.24, z, ry: Math.PI / 2 }, Math.PI * 2, 12);
      }
    }
    for (const [mx, sz] of [[0.3, -1], [-0.72, 1]]) {
      const p = toRoot(V(mx, BY0, sz * 0.8));
      mk.box(0.14, 0.06, 0.06, IRON, { x: p.x, y: TOP - 0.08, z: sz * (TOP_D / 2 + 0.02) });
      mk.torus(0.06, 0.015, IRON_DARK, { x: p.x, y: TOP - 0.13, z: sz * (TOP_D / 2 + 0.05), ry: Math.PI / 2 }, Math.PI * 2, 10);
    }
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
    const hw = DAIS.w / 2;
    const hd = DAIS.d / 2;
    c([[pw.x + 0.45, 0.3, pw.z + 0.2], [pw.x + 0.7, fy, pw.z + 0.35], [R.x - 1.4, fy, R.z + 0.55], [R.x - 1.75, 0.4, R.z + 0.1], [R.x - 1.7, 0.85, R.z]]);
    c([[pe.x - 0.45, 0.3, pe.z + 0.2], [pe.x - 0.7, fy, pe.z + 0.35], [R.x + 1.4, fy, R.z + 0.55], [R.x + 1.75, 0.4, R.z + 0.1], [R.x + 1.7, 0.85, R.z]]);
    c([[pe.x + 0.2, 0.25, pe.z + 0.5], [pe.x + 0.35, fy, pe.z + 1.3], [Cn.x - 0.2, fy, Cn.z - 1.5], [Cn.x - 0.35, fy, Cn.z - 0.6]]);
    c([[Cn.x - 0.36, fy, Cn.z - 0.2], [Cn.x - 1.0, fy, Cn.z - 0.15], [hw - 0.6, fy, hd + 0.3], [hw - 1.6, fy, hd + 0.12], [hw - 1.8, 0.12, hd - 0.02]], 0.04);
    c([[pw.x + 0.1, 0.3, pw.z + 0.6], [pw.x + 0.15, fy, pw.z + 1.5], [-hw - 0.35, fy, 0.7], [-hw - 0.1, fy, 0.35], [-hw + 0.02, 0.12, 0.3]], 0.04);
    // Sagging leads from the toroids up to the ring.
    c([[pw.x + 0.5, 3.7, pw.z + 0.3], [pw.x + 0.9, 3.2, pw.z + 1.2], [RING.x - 0.6, RING.y - 0.6, -1.3], [RING.x - 0.55, RING.y - 0.06, -1.42]], 0.035);
    c([[pe.x - 0.5, 3.7, pe.z + 0.3], [pe.x - 0.9, 3.15, pe.z + 1.2], [RING.x + 0.9, RING.y - 0.5, -1.3], [RING.x + 0.75, RING.y - 0.06, -1.3]], 0.035);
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

  // ---- Jars: glass, and a glowing charge column in the chore's colour ------------
  const glassMat = new THREE.MeshToonMaterial({ color: '#7f948a', gradientMap, transparent: true, opacity: 0.22, depthWrite: false });
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xcfd8d0, transparent: true, opacity: 0.35, depthWrite: false });
  const streakMat = new THREE.MeshBasicMaterial({ color: 0xe8efe8, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const jars = jarJobs.map((id, i) => {
    const x = jarX(i);
    const job = LAYOUT.jobs.find((j) => j.id === id);
    const col = new THREE.Color(job.color);
    const hsl = col.getHSL({});
    const hot = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.2), Math.min(0.6, hsl.l * 1.1));
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r, JAR.r, JAR.h, 18, 1, true).translate(0, JAR.h / 2, 0), glassMat);
    glass.position.set(x, JAR.y, R.z);
    glass.renderOrder = 3;
    root.add(glass);
    // A highlight down one side and a bright rim, so the glass is there at all.
    const streak = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r + 0.003, JAR.r + 0.003, JAR.h * 0.86, 6, 1, true, 0.5, 0.32).translate(0, JAR.h * 0.5, 0), streakMat);
    streak.position.set(x, JAR.y, R.z);
    streak.renderOrder = 4;
    root.add(streak);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(JAR.r, 0.006, 4, 24).rotateX(Math.PI / 2), rimMat);
    rim.position.set(x, JAR.y + JAR.h - 0.01, R.z);
    root.add(rim);
    // The charge: a slightly see-through glowing column with a brighter meniscus.
    const colMat = new THREE.MeshBasicMaterial({ color: hot, transparent: true, opacity: 0.55, depthWrite: false });
    // It fills the jar wall to wall and rises out of the tin foil at the foot,
    // so it reads as liquid standing in the jar, not a floating puck.
    const column = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r * 0.95, JAR.r * 0.95, 1, 18).translate(0, 0.5, 0), colMat);
    column.position.set(x, JAR.y + 0.02, R.z);
    column.scale.y = 0.001;
    column.visible = false;
    column.renderOrder = 2;
    root.add(column);
    // A brighter core of glow running up the middle of the charge.
    const core = new THREE.Mesh(new THREE.CylinderGeometry(JAR.r * 0.38, JAR.r * 0.38, 1, 12).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: hot.clone().lerp(new THREE.Color(0xffffff), 0.35), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    core.renderOrder = 3;
    column.add(core);
    const menMat = new THREE.MeshBasicMaterial({ color: hot.clone().lerp(new THREE.Color(0xffffff), 0.45), transparent: true, opacity: 0.9, depthWrite: false });
    const meniscus = new THREE.Mesh(new THREE.CircleGeometry(JAR.r * 0.95, 18).rotateX(-Math.PI / 2), menMat);
    meniscus.position.set(x, JAR.y + 0.15, R.z);
    meniscus.visible = false;
    meniscus.renderOrder = 2;
    root.add(meniscus);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.set(x, JAR.y + 0.3, R.z);
    halo.scale.setScalar(0.9);
    root.add(halo);
    // Coloured light spilling on the rack top round the jar.
    const spill = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.62).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTexture(), color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    spill.position.set(x, 0.905, R.z);
    root.add(spill);
    return { id, column, colMat, meniscus, menMat, hot, halo, spill, lvl: 0, target: 0, ph: i * 1.3 };
  });

  // ---- Overhead: the ring, the lance, the skylight -------------------------------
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
      chain(k, p.clone().setY(RING.y + 0.05), V(p.x * 0.9 + RING.x * 0.1, ROOM.height - 0.05, p.z * 0.9), 12, 0.07);
    }
    k.cyl(0.14, 0.18, 0.22, IRON, { x: RING.x, y: RING.y - 0.12, z: RING.z }, 14);
    // The skylight: a lead-glazed hatch in the ceiling between two beams.
    k.box(SKY.w + 0.3, 0.04, 0.15, OAK_DARK, { x: SKY.x, y: SKY.y - 0.04, z: SKY.z - SKY.d / 2 });
    k.box(SKY.w + 0.3, 0.04, 0.15, OAK_DARK, { x: SKY.x, y: SKY.y - 0.04, z: SKY.z + SKY.d / 2 });
    k.box(0.15, 0.04, SKY.d, OAK_DARK, { x: SKY.x - SKY.w / 2, y: SKY.y - 0.04, z: SKY.z });
    k.box(0.15, 0.04, SKY.d, OAK_DARK, { x: SKY.x + SKY.w / 2, y: SKY.y - 0.04, z: SKY.z });
    for (let i = 1; i < 6; i++) k.box(0.025, 0.02, SKY.d, '#1a1a1c', { x: SKY.x - SKY.w / 2 + (i * SKY.w) / 6, y: SKY.y - 0.03, z: SKY.z });
    for (let i = 1; i < 4; i++) k.box(SKY.w, 0.02, 0.025, '#1a1a1c', { x: SKY.x, y: SKY.y - 0.03, z: SKY.z - SKY.d / 2 + (i * SKY.d) / 4 });
    const m = addKit(k);
    overhead.push(m, root.children[root.children.length - 1]);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(SKY.w, SKY.d).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4c5f86, fog: false }));
    glass.position.set(SKY.x, SKY.y, SKY.z);
    root.add(glass);
    overhead.push(glass);
    // Moonlight falling through it onto the slab.
    // A soft round column that has faded out by 2.2 m, so it never cuts through
    // the body: the floor pools and the point light carry it down to the slab.
    const H = SKY.y - 2.2;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.85, H, 32, 1, true).scale(1, 1, 0.72).translate(0, -H / 2, 0),
      beamMaterial({ color: 0x8fa8d8, opacity: 0.16, edge: 1.4, fall: 0.9 }),
    );
    shaft.position.set(SKY.x, SKY.y - 0.02, SKY.z);
    shaft.renderOrder = 2;
    root.add(shaft);
    overhead.push(shaft);
  }
  // The lance: hangs from the ring over the chest plate; hoisted once it wakes.
  const lance = new THREE.Group();
  root.add(lance);
  {
    const k = new Kit({ grade: false });
    for (let i = 0; i < 4; i++) k.cyl(0.11 - i * 0.012, 0.12 - i * 0.012, 0.05, CERAMIC, { x: RING.x, y: RING.y - 0.32 - i * 0.12, z: RING.z }, 12);
    k.add(rod(V(RING.x, RING.y - 0.12, RING.z), LANCE_TIP, 0.04, 0.012, 10), COPPER);
    k.sphere(0.04, BRASS, { x: LANCE_TIP.x, y: LANCE_TIP.y, z: LANCE_TIP.z }, 10, 8);
    addKit(k, lance);
    overhead.push(...lance.children);
  }
  // Electrode leads from the neck bolts up to the ring (torn out when it sits up).
  const leads = new THREE.Group();
  root.add(leads);
  {
    const k = new Kit({ grade: false });
    const [bn, bs] = BOLTS;
    // Each leaves its bolt sideways and back toward the feet and dips over the
    // slab edge. The north one climbs straight to the ring; the south one runs
    // under the slab and climbs beside it, so nothing hangs in front of him
    // from the side you walk up on.
    const T = TOP;
    k.tube([[bn.x, bn.y, bn.z], [bn.x + 0.12, bn.y - 0.02, bn.z - 0.2], [bn.x + 0.45, bn.y - 0.12, -1.02], [bn.x + 0.75, 2.1, -1.25], [RING.x + 0.25, 3.4, -1.35], [RING.x + 0.15, RING.y - 0.06, -1.45]], 0.024, RUBBER, {}, 32);
    k.tube([[bs.x, bs.y, bs.z], [bs.x + 0.12, bs.y - 0.02, bs.z + 0.2], [bs.x + 0.3, bs.y - 0.1, 1.03], [bs.x + 0.34, T - 0.12, 1.1], [bs.x + 0.38, T - 0.45, 0.95], [bs.x + 0.4, T - 0.5, 0], [bs.x + 0.42, T - 0.45, -0.95], [bs.x + 0.4, T - 0.12, -1.12], [bs.x + 0.4, 2.1, -1.3], [RING.x - 0.2, 3.4, -1.38], [RING.x - 0.3, RING.y - 0.06, -1.46]], 0.024, RUBBER, {}, 48);
    addKit(k, leads);
  }
  // Pools of cold light on the floor and the dais round the slab.
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0x5f78b0, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.scale.set(11, 1, 7.5);
  pool.position.set(0, 0.03, 0);
  pool.renderOrder = -1;
  root.add(pool);
  const pool2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pool.material);
  pool2.scale.set(7.5, 1, 4.2);
  pool2.position.set(0, 0.31, 0);
  root.add(pool2);

  // The one real light: cold, from the skylight, strobing during the strike.
  const BASE_COL = new THREE.Color(0x8fa8f0);
  const ARC_COL = new THREE.Color(0xe4ecff);
  const light = new THREE.PointLight(0x8fa8f0, 0, 12, 1.2);
  light.position.set(-0.4, 4.6, 0);
  root.add(light);
  const LIGHT_BASE = 16;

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
  // Arcs: a few jagged variants per path, one shown at random each frame. The
  // two from the toroids to the neck bolts are thick and branch.
  const arcCore = new THREE.MeshBasicMaterial({ color: 0xeef3ff, transparent: true, opacity: 1, depthWrite: false, fog: false });
  const arcGlow = new THREE.MeshBasicMaterial({ color: 0x6f92ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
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
    [tw.clone().add(V(0.4, -0.1, 0.45)), BOLTS[0].clone().add(V(0, 0.08, -0.05)), 1],
    [te.clone().add(V(-0.45, -0.1, 0.45)), BOLTS[1].clone().add(V(0, 0.08, 0.05)), 1],
  ];
  const ar = rng(77);
  const jag = (a, b, amp0, bow = 0) => {
    const len = a.distanceTo(b);
    const n = Math.max(6, Math.round(len * 5));
    const dir = b.clone().sub(a).normalize();
    const s1 = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).normalize();
    const s2 = new THREE.Vector3().crossVectors(dir, s1).normalize();
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const amp = Math.sin(u * Math.PI) * Math.min(amp0, len * 0.09);
      const p = a.clone().lerp(b, u);
      p.y += Math.sin(u * Math.PI) * bow;
      if (i && i < n) p.addScaledVector(s1, (ar() - 0.5) * 2 * amp).addScaledVector(s2, (ar() - 0.5) * 2 * amp);
      pts.push(p);
    }
    return { curve: new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), n };
  };
  const arcs = paths.map(([a, b, thick], pi) => {
    const vars = [];
    for (let v = 0; v < 4; v++) {
      const { curve, n } = jag(a, b, 0.35, pi === 3 ? 0.9 : thick ? 0.5 : 0);
      const g = new THREE.Group();
      const rc = thick ? 0.03 : 0.018;
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 4, rc, 4, false), arcCore));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 2, rc * 4.5, 5, false), arcGlow));
      if (thick) {
        // Two or three forks off the main bolt.
        for (let f = 0; f < 3; f++) {
          const u = 0.25 + ar() * 0.55;
          const p = curve.getPoint(u);
          const q = p.clone().add(V((ar() - 0.5) * 1.4, -0.3 - ar() * 0.6, (ar() - 0.5) * 1.4));
          const br = jag(p, q, 0.15);
          g.add(new THREE.Mesh(new THREE.TubeGeometry(br.curve, br.n * 3, 0.012, 4, false), arcCore));
          g.add(new THREE.Mesh(new THREE.TubeGeometry(br.curve, br.n * 2, 0.05, 5, false), arcGlow));
        }
      }
      g.visible = false;
      root.add(g);
      vars.push(g);
    }
    return { vars, a, b, idle: pi < 4 };
  });
  const strikeFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: 0x9fb8ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  strikeFlash.position.copy(PLATE).add(V(0, 0.6, 0));
  strikeFlash.scale.setScalar(2.4);
  root.add(strikeFlash);

  // ---- State ---------------------------------------------------------------------
  // dormant -> strike (4 s of arcs) -> waking -> alive. `meta` (dev) overrides progress.
  const st = { total: 0, shown: 0, mode: 'dormant', t: 0, wake: 0, meta: null, live: null, since: null, timeScale: 1, snapped: false, roll: HEAD_ROLL, watch: null, dim: 1 };
  const T_DROP = 0.45;
  const T_ARCS = 4.0;
  const T_WAKE = 2.6;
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
      st.snapped = true;
      swGroup.rotation.z = SW_SHUT;
      for (const j of jars) j.lvl = j.target;
    }
    if (mode === 'dormant') {
      st.wake = 0;
      st.snapped = false;
      swGroup.rotation.z = SW_OPEN;
    }
  }
  const STRAP_AT = toRoot(V(-0.5, BY0 + 0.42, 0));
  const tmpV = new THREE.Vector3();
  let clock = 0;
  const api = {
    root,
    overhead,
    // The camera stays out of the hanging ring and the toroids.
    camBoxes: [
      { minX: M.x + RING.x - 1.65, maxX: M.x + RING.x + 1.65, minZ: M.z - 1.65, maxZ: M.z + 1.65, minY: RING.y - 0.6, h: ROOM.height },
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
    // Once awake it turns its head toward whoever is nearest (world x, z).
    watch(x, z) {
      st.watch = x == null ? null : { x, z };
    },
    get mode() {
      return st.mode;
    },
    get strikeT() {
      return st.mode === 'strike' ? st.t : 0;
    },
    // How bright the hall's candles may burn (the strike browns them out).
    get hallDim() {
      return st.dim;
    },
    // A camera square on to the face, `d` out from it: { pos, look, up } in world space.
    faceView(d = 1.7) {
      B.head.updateWorldMatrix(true, false);
      const m = B.head.matrixWorld;
      const c = V(0, 0.04, 0).applyMatrix4(m);
      const n = V(0, 1, 0).transformDirection(m);
      const up = V(-1, 0, 0).transformDirection(m);
      return { pos: c.clone().addScaledVector(n, d).toArray(), look: c.toArray(), up: up.toArray() };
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
        const top = JAR.y + 0.15 + L * (JAR.h - 0.2);
        j.column.visible = j.meniscus.visible = L > 0.004;
        j.column.scale.y = Math.max(0.001, top - (JAR.y + 0.02));
        j.meniscus.position.y = top + 0.002;
        const fl = 0.82 + 0.1 * Math.sin(t * 5.1 + j.ph) + 0.08 * Math.sin(t * 11.7 + j.ph * 2);
        j.colMat.color.copy(j.hot).multiplyScalar(0.75 + 0.3 * fl);
        j.halo.material.opacity = Math.min(0.55, L * 0.55 * fl);
        j.halo.position.y = top - 0.05;
        j.halo.scale.setScalar(0.5 + L * 0.7);
        j.spill.material.opacity = Math.min(0.5, L * 0.5 * fl);
      }
      const K = st.shown;
      let glow = K * K * 0.6;
      let lightK = LIGHT_BASE;
      let lightCol = BASE_COL;
      let arcOn = false;
      let jolt = 0;
      let dim = 1;
      if (st.mode === 'strike') {
        const s = st.t;
        // The switch drops (it falls, then bounces in the jaws).
        const d = Math.min(1, s / T_DROP);
        swGroup.rotation.z = SW_OPEN + (SW_SHUT - SW_OPEN) * d * d - (d >= 1 ? Math.sin(Math.min(1, (s - T_DROP) / 0.25) * Math.PI) * 0.12 : 0);
        if (s >= T_DROP && s < T_DROP + T_ARCS) {
          arcOn = true;
          const u = (s - T_DROP) / T_ARCS;
          glow = 1;
          dim = 0.2;
          lightK = LIGHT_BASE + (Math.random() < 0.55 ? 30 + Math.random() * 40 : Math.random() * 8) * (1 - u * 0.3);
          lightCol = ARC_COL;
          jolt = Math.random() < 0.35 ? 1 : 0;
          strikeFlash.material.opacity = Math.random() < 0.4 ? 0.18 + Math.random() * 0.14 : 0.05;
          if (Math.random() < dt * 12) spark(PLATE, 3, 1.6);
          if (Math.random() < dt * 8) spark(toroids[Math.random() < 0.5 ? 0 : 1], 4, 1.2);
          if (Math.random() < dt * 6) spark(BOLTS[Math.random() < 0.5 ? 0 : 1], 3, 1.2);
        } else strikeFlash.material.opacity = 0;
        if (s >= T_DROP + T_ARCS) enter('waking');
      } else if (st.mode === 'waking') {
        st.wake = Math.min(1, st.t / T_WAKE);
        swGroup.rotation.z = SW_SHUT;
        if (st.t >= T_WAKE) enter('alive');
        strikeFlash.material.opacity = 0;
        glow = 0.6 + 0.4 * (1 - st.wake);
        dim = 0.2 + 0.5 * st.wake;
      } else {
        strikeFlash.material.opacity = 0;
      }
      if (st.mode === 'alive') {
        glow = 0.6;
        dim = 0.7;
      }
      st.dim += (dim - st.dim) * Math.min(1, dt * 6);
      // Above half charge the toroids spit the odd spark; once alive they keep crackling.
      if (st.mode !== 'strike' && K > 0.5 && Math.random() < dt * (K - 0.5) * 3) {
        const p = toroids[Math.random() < 0.5 ? 0 : 1];
        const a = Math.random() * Math.PI * 2;
        spark(V(p.x + Math.cos(a) * 0.6, p.y + 0.1, p.z + Math.sin(a) * 0.6), 5, 1.1);
      }
      const crackle = st.mode === 'alive' && Math.random() < 0.08;
      // Even uncharged, the machine is never quite dead: a faint cold glow on
      // the toroids, and now and then a blue flicker and a spark, so it draws
      // the eye from across the hall.
      st.flick = Math.max(0, (st.flick ?? 0) - dt);
      if (st.mode !== 'strike' && st.flick <= 0 && Math.random() < dt * 0.7) {
        st.flick = 0.12 + Math.random() * 0.25;
        const p = toroids[Math.random() < 0.5 ? 0 : 1];
        const a = Math.random() * Math.PI * 2;
        spark(V(p.x + Math.cos(a) * 0.6, p.y + 0.1, p.z + Math.sin(a) * 0.6), 3, 0.9);
      }
      glow = Math.max(glow, 0.14 + (st.flick > 0 ? 0.3 * Math.random() : 0));
      // A flicker on the toroids once they hold some charge.
      const gf = glow * (0.85 + 0.15 * Math.sin(t * 9.3) * Math.sin(t * 3.1));
      glowMat.opacity = Math.min(0.6, gf * 0.55);
      for (const g of toroidGlows) g.s.material.opacity = Math.min(0.9, gf * 0.7);
      // Arcs.
      for (const a of arcs) {
        const on = arcOn || (crackle && a.idle && Math.random() < 0.5);
        const pick = on && Math.random() < 0.7 ? Math.floor(Math.random() * a.vars.length) : -1;
        a.vars.forEach((v, i) => (v.visible = i === pick));
      }
      light.intensity = lightK * (crackle ? 1.6 : 1);
      light.color.copy(lightCol);
      // The body jolts while the current runs.
      body.position.set(jolt ? (Math.random() - 0.5) * 0.02 : 0, jolt ? Math.random() * 0.025 : 0, 0);
      // Waking: the eyes open, the chest strap and the chain snap, it sits up,
      // the right fist comes up, it looks round for whoever is nearest.
      const w = smoothStep(st.wake);
      const sit = smoothStep((st.wake - 0.3) / 0.55);
      if (sit > 0.01 && !st.snapped) {
        st.snapped = true;
        spark(STRAP_AT, 10, 1.8);
        spark(STRAP_AT.clone().add(V(0.6, -0.2, -0.9)), 6, 1.4);
      }
      B.chestStrap.visible = B.chainMesh.visible = leads.visible = !st.snapped;
      B.torn.visible = B.stub.visible = st.snapped;
      torso.rotation.z = -0.36 * sit + (jolt ? (Math.random() - 0.5) * 0.02 : 0);
      lance.position.y = 1.0 * sit;
      B.shut.visible = w < 0.35;
      B.open.visible = w >= 0.35;
      B.glowMat.opacity = w * 0.3 * (0.85 + 0.15 * Math.sin(t * 2.3));
      // Head: lolls south while it sleeps; awake, it turns to the watcher.
      let roll = HEAD_ROLL;
      if (w > 0 && st.watch) {
        const hx = M.x + PLATE.x - 0.8;
        const dz = st.watch.z - M.z;
        roll = Math.max(-0.95, Math.min(0.95, Math.atan2(dz, Math.max(1.2, Math.abs(st.watch.x - hx) * 0.6 + 1))));
        roll = HEAD_ROLL + (roll - HEAD_ROLL) * w;
      }
      st.roll += (roll - st.roll) * Math.min(1, dt * 2.5);
      const tremor = w * (Math.sin(t * 13) * 0.012 + Math.sin(t * 7.7) * 0.01);
      headPivot.rotation.x = st.roll + tremor * 0.5;
      headPivot.rotation.z = -0.32 * sit;
      shoulder.rotation.x = -0.44 * w + tremor + (jolt ? (Math.random() - 0.5) * 0.08 : 0);
      elbow.rotation.x = -1.55 * smoothStep(Math.max(0, st.wake * 1.4 - 0.4)) + tremor * 0.6;
      const fist = w > 0.5;
      B.fistHand.visible = B.fistHand.userData.ol.visible = fist;
      B.limpHand.visible = B.limpHand.userData.ol.visible = !fist;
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
      tmpV.set(0, 0, 0);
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
