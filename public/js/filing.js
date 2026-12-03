// The Doctor's filing cabinets: carcass, shelves and dividers built to each
// cabinet's grid, a crest on top wearing its catalogue livery, painted hints
// on the simplest ones, a dusty mess layer that goes when it's full, and a
// lamp that fills from red to green.
import * as THREE from 'three';
import { Kit, toonVC, outlineMaterial, gradientMap } from './geom.js';
import { BUILT } from '/shared/lab-layout.js';
import { COLORS, SIZE_SCALE, paintLivery } from '/shared/filing/items.js';
import { inner, rowHeight, slotLocal, slotCount, SHELF_T } from '/shared/filing/cabinet.js';
import { rng } from '/shared/rng.js';
import { stepColor } from './stations.js';
import { cabMatrix } from './items.js';

const WOOD = '#6b4a2e';
const WOOD_LIGHT = '#8a6440';
const WOOD_DARK = '#4a3220';
const BRASS = '#d6a94a';
const CHALK = '#e8e2cf';

function crestTexture(livery) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  paintLivery(c.getContext('2d'), livery, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Chalk silhouettes for a shape (drawn flat on the back panel, facing +z).
function chalkShape(k, shape, scale, x, y, z) {
  const s = scale;
  if (shape === 0) {
    k.cyl(0.085 * s, 0.085 * s, 0.005, CHALK, { x, y: y + 0.085 * s, z, rx: Math.PI / 2, center: true }, 16);
    k.box(0.035 * s, 0.08 * s, 0.005, CHALK, { x, y: y + 0.15 * s, z });
  } else if (shape === 1) {
    k.shard([[-0.09 * s, 0], [0.09 * s, 0], [0.032 * s, -0.15 * s], [-0.032 * s, -0.15 * s]], 0.005, CHALK, { x, y: y, z: z, rx: -Math.PI / 2 });
    k.box(0.035 * s, 0.07 * s, 0.005, CHALK, { x, y: y + 0.15 * s, z });
  } else if (shape === 2) {
    k.box(0.13 * s, 0.16 * s, 0.005, CHALK, { x, y, z });
    k.box(0.035 * s, 0.06 * s, 0.005, CHALK, { x, y: y + 0.16 * s, z });
  } else {
    k.box(0.084 * s, 0.25 * s, 0.005, CHALK, { x, y: y + 0.02 * s, z });
  }
}

function buildBody(k, cab, gen) {
  const { w, d, h } = cab;
  const g = gen.grid;
  const I = inner(cab);
  const rh = rowHeight(g, cab);
  const front = d / 2;
  // Carcass.
  k.box(w, h, 0.04, WOOD_DARK, { z: -d / 2 + 0.02 });
  for (const s of [-1, 1]) k.box(0.06, h, d, WOOD, { x: s * (w / 2 - 0.03) });
  k.box(w, I.y0, d, WOOD, {});
  k.box(w + 0.04, 0.05, d + 0.04, WOOD_DARK, { y: 0 });
  k.box(w + 0.06, 0.06, d + 0.06, WOOD_LIGHT, { y: h - 0.06 });
  // Pediment and the crest's mount.
  const ped = gen.tier === 'D' ? 0.34 : 0.22;
  k.box(w, ped, 0.06, WOOD, { y: h, z: front - 0.03 });
  k.box(w + 0.08, 0.04, 0.1, WOOD_LIGHT, { y: h + ped, z: front - 0.03 });
  if (gen.tier === 'D') {
    k.box(0.1, ped + 0.25, 0.08, WOOD_LIGHT, { x: -w / 2 + 0.05, y: h, z: front - 0.03 });
    k.box(0.1, ped + 0.25, 0.08, WOOD_LIGHT, { x: w / 2 - 0.05, y: h, z: front - 0.03 });
    k.sphere(0.07, BRASS, { x: -w / 2 + 0.05, y: h + ped + 0.32, z: front - 0.03 });
    k.sphere(0.07, BRASS, { x: w / 2 - 0.05, y: h + ped + 0.32, z: front - 0.03 });
  }
  // Shelves: one per row, thicker and lipped where rows are the compartments.
  const lip = g.kind === 'row' || g.kind === 'cell';
  for (let r = 0; r <= g.PR; r++) {
    const y = I.y1 - r * rh;
    if (r === g.PR) continue;
    k.box(I.x1 - I.x0, SHELF_T, d - 0.06, r === 0 ? WOOD : WOOD_LIGHT, { y: y - rh, z: 0.01 });
    if (lip) k.box(I.x1 - I.x0, 0.05, 0.03, WOOD_LIGHT, { y: y - rh, z: front - 0.015 });
  }
  k.box(I.x1 - I.x0, 0.04, d, WOOD_LIGHT, { y: I.y1 });
  // Vertical dividers.
  if (g.kind === 'col') {
    const sw = (I.x1 - I.x0) / g.PC;
    for (let c = 1; c < g.PC; c++) k.box(0.05, I.y1 - I.y0, d + 0.04, WOOD_DARK, { x: I.x0 + c * sw, y: I.y0, z: 0.02 });
  } else if (g.kind === 'cell') {
    const cw = (I.x1 - I.x0) / g.C;
    for (let c = 1; c < g.C; c++) k.box(0.04, I.y1 - I.y0, d - 0.04, WOOD_DARK, { x: I.x0 + c * cw, y: I.y0 });
  }
  // Brass label holders on every compartment (blank: the doctor never wrote them).
  // Tier A hints.
  if (gen.hint) {
    const { attr, vals } = gen.hint;
    vals.forEach((v, r) => {
      const yb = I.y1 - (r + 1) * rh + SHELF_T;
      if (attr === 'stopper') {
        for (const fx of [-0.33, 0, 0.33]) k.cyl(0.03, 0.03, 0.012, COLORS[v], { x: fx * w, y: yb - 0.008, z: front + 0.004, rx: Math.PI / 2, center: true }, 14);
      } else if (attr === 'necks') {
        for (let n = 0; n <= v; n++) k.sphere(0.022, BRASS, { x: (n - v / 2) * 0.07, y: yb - 0.01, z: front + 0.01 });
      } else if (attr === 'size') {
        for (const fx of [-0.3, 0.3]) chalkShape(k, 0, SIZE_SCALE[v], fx * w, yb + 0.02, -d / 2 + 0.045);
      } else if (attr === 'shape') {
        for (const fx of [-0.3, 0.3]) chalkShape(k, v, 1, fx * w, yb + 0.02, -d / 2 + 0.045);
      }
    });
  }
  // Drawers below the plinth: a couple of handles.
  for (const s of [-0.25, 0.25]) k.box(0.12, 0.025, 0.03, BRASS, { x: s * w, y: I.y0 * 0.5, z: front + 0.01 });
}

function buildMess(k, cab, r) {
  const { w, d, h } = cab;
  const front = d / 2;
  // Papers stacked on top and spilling.
  for (let i = 0; i < 4; i++) k.box(0.3, 0.05 + r() * 0.08, 0.22, i % 2 ? '#f4efe2' : '#e8e2cf', { x: (r() - 0.5) * (w - 0.5), y: h, z: (r() - 0.5) * 0.15, ry: (r() - 0.5) * 0.8 });
  for (let i = 0; i < 7; i++) k.box(0.21, 0.004, 0.29, '#f4efe2', { x: (r() - 0.5) * (w + 0.8), y: 0.004 + i * 0.001, z: front + 0.3 + r() * 0.7, ry: r() * 3 });
  // Cobwebs in the top corners: a fan of fine threads with a couple of cross strands.
  const thread = (x0, y0, x1, y1) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    k.box(len, 0.006, 0.006, '#e9eee9', { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: front + 0.005, rz: Math.atan2(y1 - y0, x1 - x0), center: true });
  };
  for (const s of [-1, 1]) {
    if (r() < 0.35) continue;
    const cx = s * (w / 2 - 0.06);
    const cy = h - 0.06;
    const L = 0.18 + r() * 0.1;
    for (const a of [0, 0.4, 0.8, 1.2, Math.PI / 2]) thread(cx, cy, cx - s * Math.cos(a) * L, cy - Math.sin(a) * L);
    for (const f of [0.45, 0.8]) {
      for (let j = 0; j < 4; j++) {
        const a0 = [0, 0.4, 0.8, 1.2, Math.PI / 2][j];
        const a1 = [0, 0.4, 0.8, 1.2, Math.PI / 2][j + 1];
        thread(cx - s * Math.cos(a0) * L * f, cy - Math.sin(a0) * L * f, cx - s * Math.cos(a1) * L * f, cy - Math.sin(a1) * L * f);
      }
    }
  }
  // A dust sheet thrown over the top, hanging down one end.
  k.box(w * 0.5, 0.03, d + 0.1, '#b9b4a2', { x: -w * 0.2, y: h + 0.02, z: 0, rz: 0.03 });
  k.box(0.03, h * 0.35, d + 0.1, '#b9b4a2', { x: -w / 2 - 0.03, y: h * 0.66, z: 0, rz: -0.05 });
  // A box of junk dumped in front.
  k.box(0.45, 0.3, 0.35, '#a77b45', { x: w * 0.3, y: 0.0, z: front + 0.35, ry: 0.4 });
}

export function buildCabinets(scene, filing) {
  const body = new Kit();
  const out = [];
  const crestGeo = new THREE.PlaneGeometry(0.4, 0.4);
  BUILT.cabinets.forEach((cab, c) => {
    const gen = filing.cabs[c];
    body.at({ x: cab.x, z: cab.z, ry: cab.ry }, (k) => buildBody(k, cab, gen));
    const M = cabMatrix(cab);
    // Mess layer, per cabinet.
    const mk = new Kit();
    buildMess(mk, cab, rng(c * 977 + 5));
    const mg = mk.build();
    const mess = new THREE.Group();
    mess.add(new THREE.Mesh(mg, toonVC), new THREE.Mesh(mg, outlineMaterial(0.01)));
    mess.applyMatrix4(M);
    scene.add(mess);
    // Crest.
    const ped = gen.tier === 'D' ? 0.34 : 0.22;
    const crest = new THREE.Mesh(crestGeo, new THREE.MeshBasicMaterial({ map: crestTexture(gen.livery) }));
    const cs = gen.tier === 'D' ? 1.25 : 1;
    crest.scale.setScalar(cs);
    crest.position.set(0, cab.h + 0.04 + 0.2 * cs, cab.d / 2 + 0.05); // proud of the moulding
    crest.position.applyMatrix4(M);
    crest.quaternion.setFromRotationMatrix(M);
    // Hang the crest a little proud of the pediment and slightly tilted, like a sign.
    scene.add(crest);
    // Lamp on top.
    const lampMat = new THREE.MeshBasicMaterial({ color: 0x7a3a3a });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), lampMat);
    lamp.position.set(cab.w / 2 - 0.15, cab.h + 0.1, 0).applyMatrix4(M);
    scene.add(lamp);
    out.push({ cab, gen, mess, lamp, lampMat, blink: 0, done: false });
  });
  const geo = body.build();
  scene.add(new THREE.Mesh(geo, toonVC));
  scene.add(new THREE.Mesh(geo, outlineMaterial(0.012)));

  const col = new THREE.Color();
  return {
    list: out,
    // fill: shelved count / slot count for cabinet c.
    set(c, filled, total) {
      const o = out[c];
      const done = filled >= total;
      o.done = done;
      o.mess.visible = !done;
      const step = done ? 10 : Math.floor((filled / total) * 10);
      stepColor(step, col);
      o.lampMat.color.copy(col);
      o.lampMat.userData.base = col.clone();
      o.lamp.scale.setScalar(done ? 1.5 : 1);
    },
    blink(c) {
      out[c].blink = 0.9;
    },
    update(dt) {
      for (const o of out) {
        if (o.blink <= 0) continue;
        o.blink -= dt;
        const on = Math.floor(o.blink * 8) % 2 === 0;
        o.lamp.scale.setScalar(on ? 1.6 : 1);
        if (on) o.lampMat.color.set('#ff3030');
        if (!on || o.blink <= 0) {
          o.lampMat.color.copy(o.lampMat.userData.base ?? col.set('#7a3a3a'));
          o.lamp.scale.setScalar(o.done ? 1.5 : 1);
        }
      }
    },
    slotCount: (c) => slotCount(out[c].gen.grid),
    slotLocal: (c, s) => slotLocal(out[c].gen.grid, out[c].cab, s),
  };
}
