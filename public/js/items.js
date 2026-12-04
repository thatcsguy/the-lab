// Renders every piece of the Doctor's glassware (loose, carried or shelved)
// with instancing: per shape x neck count a glass body, its stoppers and an
// ink outline; per shape the liquid; per cabinet livery the catalogue label.
// About 55 draw calls for all of them.
//
// Loose and carried glassware is drawn LOOSE_MUL times its true size, with a
// brightness floor, so it reads from across a dark room; in a cabinet and in
// the cabinet close-up (which poses it through an override) it is true size.
//
// State per item, as the server sends it:
//   [0, x, y, z, ry, lie]   loose        [1, playerId]   carried
//   [2, cab, slot]          shelved
import * as THREE from 'three';
import { Kit, outlineMaterial, gradientMap, liftMaterial } from './geom.js';
import { BUILT } from '/shared/lab-layout.js';
import { SIZE_SCALE, COLORS, LIVERIES, paintLivery, A } from '/shared/filing/items.js';
import { slotLocal } from '/shared/filing/cabinet.js';

const UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
export const LOOSE_MUL = 1.8;
const WAX_DARK = new THREE.Color('#1e1612');

// Per shape: body radius (for lying down), neck base/top heights, label spot.
export const SHAPE = [
  { r: 0.085, neck0: 0.14, neck1: 0.215, label: [0, 0.075, 0.084], spread: 1 }, // round flask
  { r: 0.09, neck0: 0.14, neck1: 0.215, label: [0, 0.055, 0.07], spread: 1 }, // conical flask
  { r: 0.066, neck0: 0.165, neck1: 0.225, label: [0, 0.085, 0.067], spread: 0.95 }, // square bottle
  { r: 0.05, neck0: 0.225, neck1: 0.275, label: [0, 0.14, 0.043], spread: 0.62 }, // tall tube
];
const NECK_X = [[0], [-0.034, 0.034], [-0.048, 0, 0.048]];
const NECK_TILT = [[0], [0.08, -0.08], [0.13, 0, -0.13]]; // near upright: count and order still read

function neckTops(shape, necks) {
  const S = SHAPE[shape];
  const len = S.neck1 - S.neck0;
  return NECK_X[necks].map((x, k) => {
    const t = NECK_TILT[necks][k];
    return [x * S.spread - Math.sin(t) * len, S.neck0 + Math.cos(t) * len, t];
  });
}

function glassKit(shape, necks) {
  const k = new Kit({ grade: false }); // white, tinted per instance
  const G = '#9fae98'; // old green bottle glass
  if (shape === 0) {
    k.sphere(0.085, G, { y: 0.085 }, 16, 12);
    k.cyl(0.04, 0.04, 0.01, G, {}, 12);
  } else if (shape === 1) {
    k.cyl(0.032, 0.09, 0.15, G, {}, 16);
  } else if (shape === 2) {
    k.box(0.13, 0.15, 0.13, G, {});
    k.cyl(0.04, 0.065, 0.025, G, { y: 0.15 }, 4);
  } else {
    k.box(0.12, 0.03, 0.1, '#5a3e26', {}); // a little wooden foot
    k.cyl(0.042, 0.042, 0.2, G, { y: 0.03 }, 12);
    k.sphere(0.042, G, { y: 0.03 }, 12, 6);
  }
  const S = SHAPE[shape];
  const len = S.neck1 - S.neck0;
  NECK_X[necks].forEach((x, n) => {
    const t = NECK_TILT[necks][n];
    k.cyl(0.017, 0.02, len + 0.01, G, { x: x * S.spread, y: S.neck0 - 0.005, rz: t }, 10);
  });
  return k;
}

function stopperKit(shape, necks) {
  const k = new Kit({ grade: false }); // white, tinted per instance
  // A short cork, dipped in sealing wax of the stopper's colour: a low seal
  // on top, a drip round the neck (the colour and the count carry it).
  for (const [x, y, t] of neckTops(shape, necks)) {
    const up = (d) => ({ x: x - Math.sin(t) * d, y: y + Math.cos(t) * d, rz: t });
    k.cyl(0.022, 0.019, 0.018, '#6e6256', { ...up(-0.008) }, 10);
    k.cyl(0.025, 0.024, 0.012, '#ffffff', { ...up(0.008) }, 12);
    k.sphere(0.012, '#e0d8cc', { ...up(0.021), sy: 0.35 }, 10, 6);
    k.torus(0.021, 0.006, '#d0c8bc', { ...up(-0.004), rx: Math.PI / 2, order: 'ZYX' }, Math.PI * 2, 12);
  }
  return k;
}

function liquidKit(shape) {
  const k = new Kit({ grade: false }); // white, tinted per instance
  const W = '#ffffff';
  if (shape === 0) k.sphere(0.077, W, { y: 0.075, sy: 0.72 }, 14, 10);
  else if (shape === 1) k.cyl(0.058, 0.084, 0.085, W, { y: 0.004 }, 14);
  else if (shape === 2) k.box(0.118, 0.095, 0.118, W, { y: 0.004 });
  else k.cyl(0.036, 0.036, 0.12, W, { y: 0.035 }, 10);
  return k;
}

function liveryTexture(livery) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  paintLivery(c.getContext('2d'), livery, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// The local transform of a cabinet (yaw about y at x, z).
export function cabMatrix(cab, out = new THREE.Matrix4()) {
  return out.compose(new THREE.Vector3(cab.x, 0, cab.z), new THREE.Quaternion().setFromAxisAngle(UP, cab.ry), new THREE.Vector3(1, 1, 1));
}

export function buildItems(scene, filing, { anchorOf }) {
  const N = filing.items.length;
  const attrs = filing.items;
  const glassMat = liftMaterial(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, transparent: true, opacity: 0.42, depthWrite: false }));
  const solidMat = liftMaterial(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap }));
  // Per item 0..1: how much of the brightness floor it gets (shared by every layer).
  const lift = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  const outline = outlineMaterial(0.008);
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });

  const combos = new Map(); // `${shape}-${necks}` -> { glass, stop }
  const liquids = [];
  const labels = [];
  const add = (mesh) => {
    mesh.frustumCulled = false;
    mesh.geometry.setAttribute('aLift', lift);
    for (let i = 0; i < N; i++) mesh.setMatrixAt(i, ZERO);
    scene.add(mesh);
    return mesh;
  };
  for (let s = 0; s < 4; s++) {
    liquids[s] = add(new THREE.InstancedMesh(liquidKit(s).build(), solidMat, N));
    liquids[s].renderOrder = 0;
    for (let n = 0; n < 3; n++) {
      const g = glassKit(s, n).build();
      const glass = add(new THREE.InstancedMesh(g, glassMat, N));
      glass.renderOrder = 2;
      // Depth-only copy drawn after the liquid, so the ink outline only shows
      // round the silhouette and not through the glass.
      const pre = add(new THREE.InstancedMesh(g, depthOnly, N));
      pre.instanceMatrix = glass.instanceMatrix;
      pre.renderOrder = 1;
      const ol = add(new THREE.InstancedMesh(g, outline, N));
      ol.instanceMatrix = glass.instanceMatrix;
      ol.renderOrder = 2;
      const stop = add(new THREE.InstancedMesh(stopperKit(s, n).build(), solidMat, N));
      combos.set(`${s}-${n}`, { glass, ol, stop });
    }
  }
  const labelGeo = new THREE.PlaneGeometry(0.075, 0.062);
  for (let l = 0; l < LIVERIES.length; l++) {
    labels[l] = add(new THREE.InstancedMesh(labelGeo, liftMaterial(new THREE.MeshToonMaterial({ map: liveryTexture(l), gradientMap, side: THREE.DoubleSide })), N));
  }
  const col = new THREE.Color();
  attrs.forEach((a, i) => {
    const c = combos.get(`${a[A.shape]}-${a[A.necks]}`);
    // Sealing wax: the stopper's colour, dulled and darkened (still six apart).
    c.stop.setColorAt(i, col.set(COLORS[a[A.stopper]]).lerp(WAX_DARK, 0.3));
    liquids[a[A.shape]].setColorAt(i, col.set(COLORS[a[A.liquid]]));
  });
  // Fill the unused colour slots so every instanceColor buffer exists.
  for (const c of combos.values()) if (!c.stop.instanceColor) c.stop.setColorAt(0, col.set('#ffffff'));
  for (const m of liquids) if (!m.instanceColor) m.setColorAt(0, col.set('#ffffff'));

  // ---- Focus glow under the item you'd pick up ------------------------------------
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,245,200,0.9)');
    grd.addColorStop(0.5, 'rgba(255,230,150,0.35)');
    grd.addColorStop(1, 'rgba(255,230,150,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const focusMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, color: 0xd09050, opacity: 0.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); // warm, never white
  focusMesh.visible = false;
  focusMesh.renderOrder = 1;
  scene.add(focusMesh);
  let focus = -1;

  // ---- Per-item transforms ---------------------------------------------------------
  const items = attrs.map((a, i) => ({
    i,
    a,
    st: null,
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scale: SIZE_SCALE[a[A.size]], // true size
    mul: 1, // drawn size over true size, easing toward mulOf(it)
    anim: null, // { t0, dur, p0, q0, arc, spin, m0 }
    override: null, // { pos, quat } while previewed in a cabinet view
    live: true,
  }));
  const tp = new THREE.Vector3();
  const tq = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const lm = new THREE.Matrix4();
  const sv = new THREE.Vector3();
  const cabM = BUILT.cabinets.map((c) => cabMatrix(c));
  const cabQ = BUILT.cabinets.map((c) => new THREE.Quaternion().setFromAxisAngle(UP, c.ry));

  // Loose and carried glassware is drawn big; shelved and previewed true size.
  const mulOf = (it) => (!it.override && (it.st?.[0] === 0 || it.st?.[0] === 1) ? LOOSE_MUL : 1);

  // Where the state says item i should be (world), into tp / tq. False = hidden.
  function target(it) {
    const st = it.st;
    if (it.override) {
      tp.copy(it.override.pos);
      tq.copy(it.override.quat);
      return true;
    }
    if (st[0] === 0) {
      tq.setFromAxisAngle(UP, st[4]);
      tp.set(st[1], st[2], st[3]);
      if (st[5]) {
        tq.multiply(q2.setFromAxisAngle(Z_AXIS, Math.PI / 2));
        tp.y += SHAPE[it.a[A.shape]].r * it.scale * LOOSE_MUL;
      }
      return true;
    }
    if (st[0] === 1) {
      const anchor = anchorOf(st[1]);
      if (!anchor) return false;
      anchor.updateWorldMatrix(true, false);
      anchor.matrixWorld.decompose(tp, tq, sv);
      // Hold it low, by the middle, a little out from the chest so it clears the face.
      tp.y -= 0.12 * it.scale * LOOSE_MUL + 0.16;
      tp.add(sv.set(0, 0, -0.1).applyQuaternion(tq));
      return true;
    }
    const c = BUILT.cabinets[st[1]];
    const g = filing.cabs[st[1]].grid;
    const L = slotLocal(g, c, st[2]);
    tp.set(L.x, L.y, L.z).applyMatrix4(cabM[st[1]]);
    tq.copy(cabQ[st[1]]);
    return true;
  }

  function write(it, visible) {
    const i = it.i;
    const a = it.a;
    const c = combos.get(`${a[A.shape]}-${a[A.necks]}`);
    if (!visible) {
      for (const m of [c.glass, c.stop, liquids[a[A.shape]], labels[a[A.livery]]]) m.setMatrixAt(i, ZERO);
    } else {
      m4.compose(it.pos, it.quat, sv.setScalar(it.scale * it.mul));
      c.glass.setMatrixAt(i, m4);
      c.stop.setMatrixAt(i, m4);
      liquids[a[A.shape]].setMatrixAt(i, m4);
      const L = SHAPE[a[A.shape]].label;
      lm.makeRotationX(-0.08).setPosition(L[0], L[1], L[2]);
      labels[a[A.livery]].setMatrixAt(i, m4.multiply(lm));
    }
    for (const m of [c.glass, c.stop, liquids[a[A.shape]], labels[a[A.livery]]]) m.instanceMatrix.needsUpdate = true;
    const l = (it.mul - 1) / (LOOSE_MUL - 1);
    if (lift.array[i] !== l) {
      lift.array[i] = l;
      lift.needsUpdate = true;
    }
  }

  let clock = 0;
  function settle(it) {
    it.mul = mulOf(it);
    const vis = target(it);
    it.pos.copy(tp);
    it.quat.copy(tq);
    write(it, vis);
  }

  return {
    items,
    // Apply a server state. `how` = 'snap' | 'glide' | 'spit' (from: optional start pose).
    setState(i, st, how = 'glide', from = null) {
      const it = items[i];
      const first = !it.st;
      it.st = st;
      if (st[0] !== 1) it.override = null;
      if (first || how === 'snap') {
        it.anim = null;
        settle(it);
        return;
      }
      const p0 = from?.pos ?? it.pos.clone();
      const q0 = from?.quat ?? it.quat.clone();
      it.anim = { t0: clock, dur: how === 'spit' ? 0.75 : 0.32, p0: p0.clone(), q0: q0.clone(), arc: how === 'spit' ? 0.9 : 0.12, spin: how === 'spit', m0: it.mul };
    },
    // Preview pose while a cabinet view shows where it would go (null = back to state).
    setOverride(i, pos, quat) {
      const it = items[i];
      if (!it) return;
      const had = it.override;
      it.override = pos ? { pos: pos.clone(), quat: quat.clone() } : null;
      if (pos || had) it.anim = { t0: clock, dur: 0.22, p0: it.pos.clone(), q0: it.quat.clone(), arc: 0.03, m0: it.mul };
    },
    slotPose(c, s) {
      const cab = BUILT.cabinets[c];
      const L = slotLocal(filing.cabs[c].grid, cab, s);
      return { pos: new THREE.Vector3(L.x, L.y, L.z).applyMatrix4(cabM[c]), quat: cabQ[c].clone() };
    },
    poseOf(i) {
      return { pos: items[i].pos.clone(), quat: items[i].quat.clone() };
    },
    // Nearest loose item within reach, preferring what's in front of you.
    nearestLoose(x, z, yaw, reach) {
      let best = -1;
      let bs = Infinity;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      for (const it of items) {
        const st = it.st;
        if (!st || st[0] !== 0) continue;
        const dx = st[1] - x;
        const dz = st[3] - z;
        const d = Math.hypot(dx, dz);
        if (d > reach) continue;
        const ahead = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
        const score = d - ahead * 0.5;
        if (score < bs) [bs, best] = [score, it.i];
      }
      return best;
    },
    setFocus(i) {
      focus = i;
      focusMesh.visible = i >= 0;
    },
    update(dt) {
      clock += dt;
      for (const it of items) {
        if (!it.st) continue;
        const held = it.st[0] === 1 && !it.override;
        if (!it.anim && !held) continue;
        const vis = target(it);
        if (it.anim) {
          const A0 = it.anim;
          const k = Math.min(1, (clock - A0.t0) / A0.dur);
          const e = k * k * (3 - 2 * k);
          it.pos.copy(A0.p0).lerp(tp, e);
          it.pos.y += Math.sin(Math.PI * k) * A0.arc;
          it.quat.copy(A0.q0).slerp(tq, e);
          if (A0.spin && k < 1) it.quat.multiply(q2.setFromAxisAngle(Z_AXIS, k * Math.PI * 3));
          it.mul = A0.m0 + (mulOf(it) - A0.m0) * e;
          if (k >= 1) it.anim = null;
        } else {
          it.pos.copy(tp);
          it.quat.copy(tq);
          it.mul = mulOf(it);
        }
        write(it, vis);
      }
      if (focus >= 0) {
        const it = items[focus];
        focusMesh.position.set(it.pos.x, 0.02 + (it.st?.[2] ?? 0), it.pos.z);
        const s = 1 + Math.sin(clock * 4) * 0.08;
        focusMesh.scale.set(s, 1, s);
      }
    },
  };
}
