// The Reading Room: the Doctor's bookcases (one per field, a brass plaque on
// each), the village library's stray shelf, two staging trolleys, reading
// tables with green lamps, a plank floor and a painted sign over each door.
// Each shelf row has a little lamp that lights when its series is complete;
// a finished bookcase loses its cobwebs and its plaque shines.
import * as THREE from 'three';
import { Kit, toonVC, outlineMaterial, gradientMap, softGradientMap } from './geom.js';
import { BUILT, LAYOUT } from '/shared/lab-layout.js';
import { CASE_DIMS, CROWN, innerOf, rowY, rowPitch, bookendX, SHELF_T } from '/shared/library/shelf.js';
const CROWN_H = (kind) => CROWN[kind];
import { rng } from '/shared/rng.js';
import { paintPlaque, SERIF } from './book-art.js';
import { CASE_SLOTS, caseMatrix } from './books.js';

const WALNUT = '#4f3421';
const WALNUT_LIGHT = '#6e4a2e';
const WALNUT_DARK = '#33221a';
const BRASS = '#d6a94a';
const GREEN = '#2f6b4a';

function canvasTex(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Little things the Doctor left at the end of a shelf.
const ORNAMENTS = [
  (k, x, y, z) => {
    // A skull.
    k.sphere(0.06, '#efe6cf', { x, y: y + 0.07, z, sy: 0.9 }, 12, 10);
    k.box(0.07, 0.035, 0.06, '#efe6cf', { x, y, z: z + 0.015 });
    k.sphere(0.014, '#1c1a1a', { x: x - 0.022, y: y + 0.07, z: z + 0.05 });
    k.sphere(0.014, '#1c1a1a', { x: x + 0.022, y: y + 0.07, z: z + 0.05 });
  },
  (k, x, y, z, r) => {
    // A specimen jar.
    k.cyl(0.05, 0.05, 0.16, '#cfe8e0', { x, y, z }, 12);
    k.sphere(0.035, ['#8fbf5a', '#d0607a', '#c9a24a'][r.int(3)], { x, y: y + 0.07, z }, 10, 8);
    k.cyl(0.054, 0.054, 0.025, '#3a3a3a', { x, y: y + 0.16, z }, 12);
  },
  (k, x, y, z) => {
    // A candle stub in a holder.
    k.cyl(0.05, 0.06, 0.015, BRASS, { x, y, z }, 12);
    k.cyl(0.02, 0.02, 0.09, '#efe6cf', { x, y: y + 0.015, z }, 8);
    k.cyl(0.006, 0.004, 0.02, '#ffcf6b', { x, y: y + 0.105, z }, 6);
  },
  (k, x, y, z) => {
    // A small globe.
    k.cyl(0.03, 0.045, 0.02, WALNUT_DARK, { x, y, z }, 10);
    k.cyl(0.006, 0.006, 0.05, BRASS, { x, y: y + 0.02, z }, 6);
    k.sphere(0.055, '#3f7fa8', { x, y: y + 0.1, z }, 14, 10);
    k.sphere(0.03, '#6fa05a', { x: x + 0.02, y: y + 0.12, z: z + 0.03 }, 8, 6);
  },
  (k, x, y, z) => {
    // An hourglass.
    k.box(0.08, 0.012, 0.08, WALNUT_LIGHT, { x, y, z });
    k.box(0.08, 0.012, 0.08, WALNUT_LIGHT, { x, y: y + 0.13, z });
    k.cyl(0.004, 0.035, 0.06, '#e8f4f8', { x, y: y + 0.012, z }, 10);
    k.cyl(0.035, 0.004, 0.06, '#e8f4f8', { x, y: y + 0.07, z }, 10);
    k.cyl(0.005, 0.03, 0.03, '#d9b36a', { x, y: y + 0.012, z }, 10);
  },
  (k, x, y, z) => {
    // A potted plant with teeth.
    k.cyl(0.05, 0.04, 0.07, '#b5653a', { x, y, z }, 10);
    k.sphere(0.045, '#4f8a3a', { x, y: y + 0.11, z, sy: 0.7 }, 10, 8);
    for (const s of [-1, 1]) k.box(0.05, 0.012, 0.03, '#f4f0e0', { x: x + s * 0.004, y: y + 0.12, z: z + 0.035, rz: s * 0.2 });
  },
];

function buildCase(k, cab, r) {
  const D = CASE_DIMS[cab.kind];
  const I = innerOf(cab.kind);
  const { w, d, h } = D;
  const front = d / 2;
  // Carcass: back, sides, plinth, top.
  k.box(w, h, 0.03, '#5c4330', { z: -d / 2 + 0.015 });
  for (const s of [-1, 1]) k.box(0.05, h, d, WALNUT, { x: s * (w / 2 - 0.025) });
  k.box(w, I.y0, d, WALNUT, {});
  k.box(w + 0.03, 0.04, d + 0.03, WALNUT_DARK, {});
  k.box(w, h - I.y1, d, WALNUT, { y: I.y1 });
  // Cornice.
  k.box(w + 0.08, 0.05, d + 0.06, WALNUT_LIGHT, { y: h - 0.05, z: 0.01 });
  k.box(w + 0.04, 0.03, d + 0.03, WALNUT_DARK, { y: h - 0.08, z: 0.01 });
  // Shelves.
  for (let r0 = 0; r0 < D.rows; r0++) {
    const y = rowY(cab.kind, r0) - SHELF_T;
    k.box(I.x1 - I.x0, SHELF_T, d - 0.04, WALNUT_LIGHT, { y, z: 0.01 });
    k.box(I.x1 - I.x0, 0.035, 0.02, WALNUT, { y: y - 0.01, z: front - 0.01 }); // shelf lip
  }
  // Pilasters with brass caps.
  for (const s of [-1, 1]) {
    k.box(0.06, h - 0.1, 0.03, WALNUT_LIGHT, { x: s * (w / 2 - 0.03), y: 0.05, z: front + 0.005 });
    k.sphere(0.022, BRASS, { x: s * (w / 2 - 0.03), y: h - 0.02, z: front + 0.02 });
  }
  if (cab.kind !== 'field' && cab.kind !== 'overdue') return;
  // Brass bookends after each series, and odds and ends beyond them.
  const slots = CASE_SLOTS[cab.idx];
  for (let r0 = 0; r0 < D.rows; r0++) {
    const ex = bookendX(slots, r0);
    if (!Number.isFinite(ex)) continue;
    const y = rowY(cab.kind, r0);
    const pitch = rowPitch(cab.kind);
    k.box(0.006, Math.min(0.15, pitch * 0.4), d * 0.4, '#a8782c', { x: ex, y, z: 0.0 });
    k.box(0.06, 0.005, d * 0.4, '#a8782c', { x: ex + 0.03, y, z: 0.0 });
    const room = I.x1 - ex;
    if (room > 0.14 && r() < 0.8) ORNAMENTS[r.int(ORNAMENTS.length)](k, ex + Math.min(room / 2, 0.11 + r() * (room - 0.2)), y, 0.02, r);
    // A couple of lying books on wider gaps (decoration only, not the Doctor's).
    if (room > 0.4 && r() < 0.5) {
      const x = I.x1 - 0.13;
      for (let i = 0; i < 2 + r.int(2); i++) k.box(0.2, 0.035, 0.15, ['#6e3a2a', '#2a3e5a', '#4a5a3a', '#7a6a4a'][r.int(4)], { x, y: y + i * 0.036, z: 0.02, ry: (r() - 0.5) * 0.4 });
    }
  }
}

function buildTrolley(k, cab) {
  const { w, d, h } = CASE_DIMS.trolley;
  const I = innerOf('trolley');
  // A wooden book trolley: two tiers, tilted lips, iron frame, castors.
  for (let r0 = 0; r0 < 2; r0++) {
    const y = rowY('trolley', r0) - SHELF_T;
    k.box(w - 0.06, SHELF_T, d - 0.06, WALNUT_LIGHT, { y });
    k.box(w - 0.06, 0.05, 0.02, WALNUT, { y, z: d / 2 - 0.04 });
  }
  k.box(w - 0.06, 0.02, d - 0.06, WALNUT, { y: I.y0 - 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box(0.03, h - 0.1, 0.03, '#2c2a33', { x: sx * (w / 2 - 0.04), y: 0.08, z: sz * (d / 2 - 0.04) });
    k.cyl(0.04, 0.04, 0.03, '#1c1a1a', { x: sx * (w / 2 - 0.04), y: 0.04, z: sz * (d / 2 - 0.04), rx: Math.PI / 2, center: true }, 10);
  }
  k.box(0.03, 0.03, d - 0.02, BRASS, { x: -w / 2 - 0.02, y: h - 0.05 });
  k.box(w, 0.02, 0.02, '#2c2a33', { y: h - 0.03, z: -d / 2 + 0.03 });
  void cab;
}

function buildTable(k, t) {
  const h = 0.78;
  k.box(t.w, 0.05, t.d, WALNUT_LIGHT, { x: t.x, y: h - 0.05, z: t.z });
  k.box(t.w - 0.1, 0.012, t.d - 0.1, GREEN, { x: t.x, y: h, z: t.z }); // leather top
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.07, h - 0.05, 0.07, WALNUT, { x: t.x + sx * (t.w / 2 - 0.08), z: t.z + sz * (t.d / 2 - 0.08) });
  // Chairs, pushed back at odd angles.
  const r = rng(Math.round(t.x * 31 + t.z * 7));
  for (const sz of [-1, 1]) {
    const cx = t.x + (r() - 0.5) * 0.8;
    const cz = t.z + sz * (t.d / 2 + 0.45);
    k.at({ x: cx, z: cz, ry: (sz > 0 ? Math.PI : 0) + (r() - 0.5) * 0.6 }, (kk) => {
      kk.box(0.46, 0.05, 0.44, WALNUT_LIGHT, { y: 0.44 });
      kk.box(0.4, 0.04, 0.38, '#7a2a2a', { y: 0.49 });
      for (const ax of [-1, 1]) for (const az of [-1, 1]) kk.box(0.04, 0.44, 0.04, WALNUT, { x: ax * 0.19, z: az * 0.18 });
      kk.box(0.46, 0.45, 0.04, WALNUT, { y: 0.49, z: -0.2 });
    });
  }
}

export function buildLibrary(scene) {
  const pools = [];
  let finaleOn = false;
  // A warm light over the shelf wall that comes up when the library is done.
  const fill = new THREE.PointLight('#ffcf8a', 0, 16, 1.2);
  scene.add(fill);
  const LIB = LAYOUT.library;
  const rect = LIB.rect;
  const kit = new Kit();
  const out = [];
  const r = rng(2024);

  // Plank floor over the lab tiles.
  {
    const w = rect.maxX - rect.minX - 0.3;
    const d = rect.maxZ - rect.minZ - 0.3;
    const tex = canvasTex(1024, 512, (g, W, H) => {
      g.fillStyle = '#6b4a30';
      g.fillRect(0, 0, W, H);
      const rr = rng(77);
      const rows = 20;
      for (let j = 0; j < rows; j++) {
        let x = -rr() * 200;
        while (x < W) {
          const len = 140 + rr() * 220;
          const v = 0.82 + rr() * 0.3;
          g.fillStyle = `rgb(${Math.round(120 * v)},${Math.round(84 * v)},${Math.round(54 * v)})`;
          g.fillRect(x + 1, (j * H) / rows + 1, len - 2, H / rows - 2);
          for (let q = 0; q < 6; q++) {
            g.fillStyle = `rgba(40,24,12,${0.08 + rr() * 0.1})`;
            g.fillRect(x + rr() * len, (j * H) / rows + 2 + rr() * (H / rows - 4), 20 + rr() * 60, 1);
          }
          x += len;
        }
      }
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(w / 8, d / 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: tex, gradientMap }));
    floor.position.set((rect.minX + rect.maxX) / 2, 0.006, (rect.minZ + rect.maxZ) / 2);
    scene.add(floor);
    // A long rug down the aisle.
    const rug = canvasTex(512, 128, (g, W, H) => {
      // Oxblood, ochre and ink blue, worn thin down the middle.
      g.fillStyle = '#4a1d1b';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#7a5a26';
      g.lineWidth = 6;
      g.strokeRect(10, 10, W - 20, H - 20);
      g.strokeStyle = '#1f2c3e';
      g.lineWidth = 4;
      g.strokeRect(22, 22, W - 44, H - 44);
      for (let i = 0; i < 9; i++) {
        g.fillStyle = i % 2 ? '#7a5a26' : '#1f2c3e';
        g.beginPath();
        const cx = 50 + i * ((W - 100) / 8);
        g.moveTo(cx, H / 2 - 16);
        g.lineTo(cx + 14, H / 2);
        g.lineTo(cx, H / 2 + 16);
        g.lineTo(cx - 14, H / 2);
        g.fill();
      }
      const wear = g.createLinearGradient(0, 0, 0, H);
      wear.addColorStop(0, 'rgba(20,14,10,0.25)');
      wear.addColorStop(0.5, 'rgba(120,100,80,0.12)');
      wear.addColorStop(1, 'rgba(20,14,10,0.25)');
      g.fillStyle = wear;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 700; i++) {
        const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        const y = (Math.sin(i * 78.233) * 12345.678) % 1;
        g.fillStyle = i % 3 ? 'rgba(10,8,6,0.18)' : 'rgba(150,130,100,0.1)';
        g.fillRect(Math.abs(x) * W, Math.abs(y) * H, 2, 1);
      }
    });
    const rugMesh = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.4).rotateX(-Math.PI / 2), new THREE.MeshToonMaterial({ map: rug, gradientMap }));
    rugMesh.position.set(37.6, 0.012, 23.9);
    scene.add(rugMesh);
  }

  const plaqueGeo = new THREE.PlaneGeometry(1, 1);
  const glowTex = canvasTex(64, 64, (g) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,214,140,0.85)');
    grd.addColorStop(0.5, 'rgba(255,190,100,0.3)');
    grd.addColorStop(1, 'rgba(255,190,100,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  });

  for (const cab of BUILT.bookcases) {
    const M = caseMatrix(cab.idx);
    const q = new THREE.Quaternion().setFromRotationMatrix(M);
    const D = CASE_DIMS[cab.kind];
    if (cab.kind === 'trolley') {
      kit.at({ x: cab.x, z: cab.z, ry: cab.ry }, (k) => buildTrolley(k, cab));
      out.push({ cab, rows: [] });
      continue;
    }
    kit.at({ x: cab.x, z: cab.z, ry: cab.ry }, (k) => buildCase(k, cab, r));
    // The plaque on the crown.
    const pw = Math.min(0.92, D.w - 0.14);
    const ph = Math.min(pw * 0.3, CROWN_H(cab.kind) - 0.05);
    // Transparent round the rounded brass corners; a touch dimmer than the books.
    const plaqueMat = new THREE.MeshToonMaterial({ gradientMap: softGradientMap, color: '#7c7972', alphaTest: 0.5, map: canvasTex(520, 156, (g, W, H) => paintPlaque(g, cab.field, W, H)) });
    const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaque.scale.set(pw, ph, 1);
    plaque.position.set(0, (D.h + innerOf(cab.kind).y1) / 2 - 0.01, D.d / 2 + 0.006).applyMatrix4(M);
    plaque.quaternion.copy(q);
    scene.add(plaque);
    // A lamp per row: a little brass shade under the shelf above, and the warm wash it throws.
    const rows = [];
    for (let r0 = 0; r0 < D.rows; r0++) {
      const top = rowY(cab.kind, r0) + rowPitch(cab.kind) - SHELF_T - 0.012;
      const bulbMat = new THREE.MeshBasicMaterial({ color: '#4a3a22' });
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 0.03), bulbMat);
      bulb.position.set(0, top - 0.004, D.d / 2 - 0.02).applyMatrix4(M);
      bulb.quaternion.copy(q);
      scene.add(bulb);
      const wash = new THREE.Mesh(plaqueGeo, new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      wash.scale.set(D.w * 1.1, rowPitch(cab.kind) * 1.4, 1);
      wash.position.set(0, top - rowPitch(cab.kind) * 0.45, -D.d / 2 + 0.035).applyMatrix4(M);
      wash.quaternion.copy(q);
      wash.renderOrder = 2;
      scene.add(wash);
      rows.push({ bulbMat, wash, on: false, k: 0 });
    }
    // Cobwebs and dust until the case is done.
    const mk = new Kit();
    const thread = (x0, y0, x1, y1) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      mk.box(len, 0.004, 0.004, '#e9eee9', { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: -D.d / 2 + 0.04, rz: Math.atan2(y1 - y0, x1 - x0), center: true });
    };
    // Webs only in the right-hand corners: rows start on the left, so a tall
    // volume I would poke through a web there.
    for (const s of [1]) {
      if (r() < 0.15) continue;
      const cx = s * (D.w / 2 - 0.06);
      const cy = innerOf(cab.kind).y1 - 0.01;
      const L = 0.09 + r() * 0.04;
      const A = [0, 0.4, 0.8, 1.2, Math.PI / 2];
      for (const a of A) thread(cx, cy, cx - s * Math.cos(a) * L, cy - Math.sin(a) * L);
      for (const f of [0.5, 0.85]) for (let j = 0; j < 4; j++) thread(cx - s * Math.cos(A[j]) * L * f, cy - Math.sin(A[j]) * L * f, cx - s * Math.cos(A[j + 1]) * L * f, cy - Math.sin(A[j + 1]) * L * f);
    }
    mk.box(D.w * 0.6, 0.02, D.d * 0.8, '#b9b4a2', { x: (r() - 0.5) * 0.2, y: D.h, z: 0, ry: (r() - 0.5) * 0.2 }); // a dust sheet on top
    const mg = mk.build();
    const mess = new THREE.Group();
    mess.add(new THREE.Mesh(mg, toonVC), new THREE.Mesh(mg, outlineMaterial(0.006)));
    mess.applyMatrix4(M);
    scene.add(mess);
    out.push({ cab, rows, plaque, plaqueMat, pw, ph, mess, done: false, shine: 0 });
  }

  for (const t of LIB.tables) {
    buildTable(kit, t);
    // A green banker's lamp.
    kit.box(0.14, 0.02, 0.1, BRASS, { x: t.x - t.w / 2 + 0.35, y: 0.79, z: t.z - 0.2 });
    kit.cyl(0.01, 0.01, 0.3, BRASS, { x: t.x - t.w / 2 + 0.35, y: 0.8, z: t.z - 0.2 }, 6);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 0.09, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#3fa56a', side: THREE.DoubleSide }));
    shade.position.set(t.x - t.w / 2 + 0.35, 1.12, t.z - 0.2);
    scene.add(shade);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }));
    pool.position.set(t.x - t.w / 2 + 0.4, 0.795, t.z - 0.1);
    scene.add(pool);
    pools.push(pool);
  }

  // A rolling ladder against the shelf wall, an armchair, a standing globe, a fern that bites.
  {
    const sw = LIB.shelfWall;
    const lx = sw.x0 + sw.pitch * 11 + 1.05;
    kit.at({ x: lx, z: sw.z - 0.45, ry: 0 }, (k) => {
      for (const s of [-1, 1]) k.box(0.05, 2.5, 0.05, WALNUT_LIGHT, { x: s * 0.22, z: 0, rx: -0.2 });
      for (let i = 0; i < 7; i++) k.box(0.44, 0.03, 0.05, WALNUT, { y: 0.2 + i * 0.33, z: -0.05 - i * 0.066 });
    });
    kit.at({ x: 27.0, z: 24.6, ry: 0.9 }, (k) => {
      k.box(0.9, 0.42, 0.85, '#7a2a2a', {});
      k.box(0.9, 0.7, 0.2, '#6a2222', { y: 0.42, z: -0.33 });
      for (const s of [-1, 1]) k.box(0.16, 0.25, 0.85, '#6a2222', { x: s * 0.37, y: 0.42 });
    });
    kit.at({ x: 44.6, z: 18.4, ry: 0 }, (k) => {
      k.cyl(0.04, 0.2, 0.08, WALNUT_DARK, {}, 12);
      k.cyl(0.02, 0.02, 0.75, WALNUT, { y: 0.08 }, 8);
      k.sphere(0.28, '#3f7fa8', { y: 1.1 }, 18, 14);
      k.torus(0.31, 0.012, BRASS, { y: 1.1, rx: 0.3 }, Math.PI * 2, 24);
    });
    kit.at({ x: 25.6, z: 18.3, ry: 0 }, (k) => {
      k.cyl(0.2, 0.16, 0.38, '#b5653a', {}, 12);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        k.box(0.06, 0.5, 0.02, '#3f7a3a', { x: Math.cos(a) * 0.1, y: 0.35, z: Math.sin(a) * 0.1, ry: -a, rz: 0.5 * Math.cos(a), rx: 0.5 * Math.sin(a) });
      }
      k.sphere(0.12, '#5a9a3a', { y: 0.75, sy: 0.7 }, 12, 8);
      for (const s of [-1, 1]) k.box(0.12, 0.02, 0.04, '#f4f0e0', { y: 0.76, z: 0.1, x: s * 0.005, rz: s * 0.25 });
    });
  }

  for (const cab of BUILT.bookcases) if (cab.kind === 'overdue') {
    // The village library's returns slip, pinned beside its shelf.
    const M = caseMatrix(cab.idx);
    const slip = new THREE.Mesh(plaqueGeo, new THREE.MeshToonMaterial({
      gradientMap,
      map: canvasTex(256, 360, (g, W, H) => {
        g.fillStyle = '#f2e8c8';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#5b2a7a';
        g.textAlign = 'center';
        g.font = `700 22px ${SERIF}`;
        g.fillText('LITTLE WENDING', W / 2, 36);
        g.fillText('PUBLIC LIBRARY', W / 2, 62);
        g.font = `italic 400 18px ${SERIF}`;
        g.fillText('Date due', W / 2, 96);
        g.strokeStyle = '#8a7a6a';
        g.lineWidth = 1;
        for (let i = 0; i < 8; i++) {
          g.beginPath();
          g.moveTo(20, 120 + i * 28);
          g.lineTo(W - 20, 120 + i * 28);
          g.stroke();
        }
        g.fillStyle = '#c0303a';
        g.font = `700 20px ${SERIF}`;
        ['3 MAR', '17 MAR', '2 APR', 'OVERDUE', 'OVERDUE!!', 'PLEASE'].forEach((t, i) => {
          g.save();
          g.translate(W / 2 + (i % 2 ? 12 : -10), 114 + i * 28);
          g.rotate((i % 3) * 0.06 - 0.05);
          g.fillText(t, 0, 0);
          g.restore();
        });
      }),
    }));
    slip.scale.set(0.2, 0.28, 1);
    slip.position.set(CASE_DIMS.overdue.w / 2 + 0.2, 1.35, -CASE_DIMS.overdue.d / 2 + 0.01).applyMatrix4(M);
    slip.quaternion.setFromRotationMatrix(M);
    scene.add(slip);
  }

  // A painted board over each doorway.
  const sign = canvasTex(768, 160, (g, W, H) => {
    g.fillStyle = '#2a1d14';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#d6a94a';
    g.lineWidth = 6;
    g.strokeRect(10, 10, W - 20, H - 20);
    g.fillStyle = '#efd9a0';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `italic 700 62px ${SERIF}`;
    g.fillText('The Reading Room', W / 2, H / 2 + 4);
  });
  const signMat = new THREE.MeshToonMaterial({ gradientMap, map: sign });
  for (const w of LIB.walls) {
    for (const door of w.doors ?? []) {
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(plaqueGeo, signMat);
        m.scale.set(2.0, 0.42, 1);
        const off = side * (LAYOUT.wallThickness / 2 + 0.02);
        if (w.x === undefined) {
          m.position.set(door, LAYOUT.wallHeight - 0.32, w.z + off);
          m.rotation.y = side > 0 ? 0 : Math.PI;
        } else {
          m.position.set(w.x + off, LAYOUT.wallHeight - 0.32, door);
          m.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        scene.add(m);
        // The lintel the sign hangs from.
        // Dark stone, capped like the walls either side of it.
        if (w.x === undefined) {
          kit.box(w.doorWidth, 0.3, LAYOUT.wallThickness, '#3e3e42', { x: door, y: LAYOUT.wallHeight - 0.3, z: w.z });
          kit.box(w.doorWidth, 0.14, LAYOUT.wallThickness + 0.12, '#2a2a2d', { x: door, y: LAYOUT.wallHeight, z: w.z });
        } else {
          kit.box(LAYOUT.wallThickness, 0.3, w.doorWidth, '#3e3e42', { x: w.x, y: LAYOUT.wallHeight - 0.3, z: door });
          kit.box(LAYOUT.wallThickness + 0.12, 0.14, w.doorWidth, '#2a2a2d', { x: w.x, y: LAYOUT.wallHeight, z: door });
        }
      }
    }
  }

  const geo = kit.build();
  scene.add(new THREE.Mesh(geo, toonVC));
  scene.add(new THREE.Mesh(geo, outlineMaterial(0.01)));

  return {
    list: out,
    // A series row is complete (every volume home) or not.
    setRow(c, row, on) {
      const R = out[c]?.rows?.[row];
      if (!R || R.on === on) return;
      R.on = on;
      R.bulbMat.color.set(on ? '#ffe2a0' : '#4a3a22');
    },
    setDone(c, done) {
      const o = out[c];
      if (!o?.mess) return;
      o.done = done;
      o.mess.visible = !done;
      o.plaqueMat.emissive?.set(done ? '#6a4c1a' : '#000000');
    },
    // Every case done: the whole wall glows, plaques shining one after another.
    finale(on) {
      finaleOn = on;
      const sw = LIB.shelfWall;
      fill.position.set(sw.x0 + 6 * sw.pitch, 2.6, sw.z - 2.6);
      out.forEach((o, i) => {
        if (o.plaque && on) o.shine = 1.6 + i * 0.18;
        o.pulse = on ? -i * 0.18 : 99; // a wave of light runs along the wall
      });
      for (const p of pools) p.material.opacity = on ? 0.95 : 0.55;
    },
    shine(c) {
      if (out[c]) out[c].shine = 1.6;
    },
    update(dt) {
      fill.intensity += ((finaleOn ? 2.2 : 0) - fill.intensity) * Math.min(1, dt * 0.8);
      // (Never toggle a light's visibility: that recompiles every lit shader.)
      for (const o of out) {
        let boost = 0;
        if (o.pulse !== undefined && o.pulse < 1.4) {
          o.pulse += dt;
          if (o.pulse > 0) boost = Math.sin((Math.PI * Math.min(o.pulse, 1.2)) / 1.2);
        }
        for (const R of o.rows) {
          R.k += ((R.on ? 1 : 0) - R.k) * Math.min(1, dt * 3);
          R.wash.material.opacity = R.k * ((finaleOn ? 1 : 0.75) + boost * 0.9);
          R.wash.visible = R.k > 0.01;
        }
        if (o.shine > 0) {
          o.shine -= dt;
          const s = o.shine > 1.6 ? 1 : 1 + Math.max(0, Math.sin(o.shine * 6)) * 0.08 * Math.min(1, o.shine);
          o.plaque.scale.set(o.pw * s, o.ph * s, 1);
        }
      }
    },
  };
}
