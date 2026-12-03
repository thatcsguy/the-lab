// What the fuse boxes do to the room around them, for everyone:
//   - a caged wall lamp above each box: dim and sputtering while the box is
//     broken, a steady warm light once it is fixed, with an additive wash on
//     the wall and a pool of light on the floor (no real lights per box);
//   - a small pool of three real point lights that follow the fixed boxes
//     nearest the camera, so the closest ones really light their corner;
//   - a row of ten meter lamps across the top of every box: coarse progress
//     for anyone looking at it from across the room;
//   - chaotic boxes run a chunky conduit up the wall, along the ceiling and
//     into the feature they power (megaVat, serverTower, kiln, workLights).
//     Rings on the conduit chase power toward the feature once it is on, and
//     the feature itself powers up (scene.js setPower).
// Everything is instanced: about eight draw calls for all 44 boxes.
import * as THREE from 'three';
import { STATIONS, BUILT, ROOM, LAYOUT } from '/shared/lab-layout.js';
import { fuseDimsOf } from './props.js';
import { Kit, toonVC, outlineMaterial } from './geom.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WARM = new THREE.Color('#ffc477');
const DIM = new THREE.Color('#5a2a10');
const METER_OFF = new THREE.Color('#2a1a14');
const METER_ON = new THREE.Color('#ffb84d');
const METER_DONE = new THREE.Color('#7dff7a');
const FEATURE_COL = { megaVat: '#7cff6b', serverTower: '#4fa8ff', kiln: '#ff9a3c', workLights: '#fff1c9' };
const POOL = 3; // real lights shared by the fixed boxes nearest the camera

function radial(cx, cy, r, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(cx * size, cy * size, 0, cx * size, cy * size, r * size);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const additive = (map) => new THREE.MeshBasicMaterial({ map, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

// Cheap deterministic flicker: mostly dim, with stuttering bursts.
function sputter(t, seed) {
  const a = Math.sin(t * 13.1 + seed * 7.3) + Math.sin(t * 5.7 + seed * 2.1) + Math.sin(t * 29.3 + seed);
  const burst = Math.sin(t * 0.9 + seed * 3.3) > 0.82 ? 1 : 0;
  return 0.25 + 0.12 * a + burst * (a > 0.4 ? 0.6 : 0);
}

export function buildFuseAreas({ scene, stations, lab }) {
  const list = STATIONS.filter((s) => s.mount === 'wall');
  const N = list.length;
  if (!N) return { update() {} };
  const slot = new Map(list.map((s, i) => [s.idx, i]));
  const UP = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const tmp = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const walls = BUILT.furniture.filter((f) => f.type === 'wall');

  // Per box: world matrix, bulb position, wash/pool matrices.
  const box = list.map((s) => {
    const big = s.tier === 'chaotic';
    const D = fuseDimsOf(big);
    const M = new THREE.Matrix4().compose(tmp.set(s.x, 0, s.z), q.setFromAxisAngle(UP, s.ry), one);
    const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);
    // How much wall is there for the light to wash over?
    const W = at(0, 1, D.wallZ - 0.02);
    const tx = Math.cos(s.ry);
    const tz = -Math.sin(s.ry);
    let top = ROOM.height - 0.3;
    let half = 1.8;
    const wall = walls.find((f) => Math.abs(W.x - f.x) <= f.w / 2 + 0.06 && Math.abs(W.z - f.z) <= f.d / 2 + 0.06);
    if (wall) {
      top = wall.h - 0.02;
      const ext = Math.abs(tx) > 0.5 ? [wall.x - wall.w / 2, wall.x + wall.w / 2, s.x] : [wall.z - wall.d / 2, wall.z + wall.d / 2, s.z];
      half = Math.min(half, ext[2] - ext[0], ext[1] - ext[2]);
    }
    const bottom = 0.6;
    top = Math.min(top, D.lampY + 1.1);
    const wash = new THREE.Matrix4().compose(at(0, (top + bottom) / 2, D.wallZ + 0.012), q.setFromAxisAngle(UP, s.ry), new THREE.Vector3(half * 2, top - bottom, 1));
    const pool = new THREE.Matrix4().compose(at(0, 0.022, D.d / 2 + 1.0), q.setFromAxisAngle(UP, s.ry), new THREE.Vector3(big ? 4 : 3.2, 1, big ? 3.2 : 2.6));
    const bulb = at(...D.bulb);
    const lightAt = at(0, D.lampY - 0.15, D.d / 2 + 0.45);
    const meters = [];
    const pitch = big ? 0.06 : 0.04;
    const my = D.y0 + D.h - (big ? 0.12 : 0.1) + (big ? 0.0425 : 0.035);
    for (let k = 0; k < 10; k++) meters.push(at((k - 4.5) * pitch, my, D.boardZ + 0.012));
    return { s, big, D, M, wash, pool, bulb, lightAt, meters, seed: (s.idx * 0.6180339) % 1 * 10, on: 0, t0: null, solved: false, step: 0 };
  });

  // ---- Instanced layers -------------------------------------------------------
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const washTex = radial(0.5, 0.42, 0.42); // fades out before every edge of the quad
  const poolTex = radial(0.5, 0.5, 0.5);
  const washes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), additive(washTex), N);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(poolTex), N);
  pools.renderOrder = washes.renderOrder = -1;
  const meters = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), N * 10);
  const glowPos = new Float32Array(N * 3);
  const glowCol = new Float32Array(N * 3);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3));
  const glows = new THREE.Points(glowGeo, new THREE.PointsMaterial({ size: 0.9, map: radial(0.5, 0.5, 0.5, 64), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const col = new THREE.Color();
  box.forEach((b, i) => {
    bulbs.setMatrixAt(i, m4.compose(b.bulb, q.identity(), tmp.setScalar(b.big ? 1.35 : 1)));
    washes.setMatrixAt(i, b.wash);
    pools.setMatrixAt(i, b.pool);
    glowPos.set([b.bulb.x, b.bulb.y, b.bulb.z], i * 3);
    b.meters.forEach((p, k) => meters.setMatrixAt(i * 10 + k, m4.compose(p, q.identity(), tmp.setScalar(b.big ? 0.016 : 0.011))));
    for (let k = 0; k < 10; k++) meters.setColorAt(i * 10 + k, METER_OFF);
    bulbs.setColorAt(i, DIM);
    washes.setColorAt(i, col.setRGB(0, 0, 0));
    pools.setColorAt(i, col.setRGB(0, 0, 0));
  });
  for (const m of [bulbs, washes, pools, meters, glows]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  // ---- The real light pool ------------------------------------------------------
  const lights = [];
  for (let k = 0; k < POOL; k++) {
    const l = new THREE.PointLight(0xffc27a, 0, 7.5, 1.6);
    l.position.set(0, -10, 0);
    scene.add(l);
    lights.push({ l, i: -1, k: 0 });
  }

  // ---- Conduits from the chaotic boxes to what they power ----------------------------
  const conduits = [];
  {
    const kit = new Kit();
    const Hc = ROOM.height - 0.3;
    const seg = (a, b, r, color) => {
      const len = a.distanceTo(b);
      const g = new THREE.CylinderGeometry(r, r, len, 10);
      const dir = tmp.subVectors(b, a).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      kit.add(g, color);
    };
    const ATTACH = {
      megaVat: { y: 2.75, off: 1.0 },
      serverTower: { y: 3.95, off: 0.55 },
      kiln: { y: 4.6, off: 0.42 },
      workLights: { y: ROOM.height - 0.8, off: 0 },
    };
    for (const b of box) {
      if (!b.s.powers) continue;
      const F = LAYOUT.landmarks[b.s.powers];
      const A = ATTACH[b.s.powers];
      const D = b.D;
      const start = new THREE.Vector3(-D.w * 0.28, D.y0 + D.h, D.wallZ + 0.08).applyMatrix4(b.M);
      const rise = new THREE.Vector3(start.x, Hc, start.z);
      let ex = F.x;
      let ez = F.z;
      if (b.s.powers === 'workLights') {
        // the near end of the light bank's truss
        ex = Math.max(F.x - F.w / 2, Math.min(F.x + F.w / 2, start.x));
        ez = Math.max(F.z - F.d / 4, Math.min(F.z + F.d / 4, start.z));
      } else {
        const dx = start.x - F.x;
        const dz = start.z - F.z;
        const l = Math.hypot(dx, dz) || 1;
        ex += (dx / l) * A.off;
        ez += (dz / l) * A.off;
      }
      const corner = new THREE.Vector3(ex, Hc, start.z);
      const over = new THREE.Vector3(ex, Hc, ez);
      const end = new THREE.Vector3(ex, A.y, ez);
      const path = [start, rise, corner, over, end].filter((p, k, arr) => k === 0 || p.distanceTo(arr[k - 1]) > 0.05);
      const R = 0.07;
      for (let k = 1; k < path.length; k++) {
        seg(path[k - 1], path[k], R, '#6d7a86');
        kit.sphere(R * 1.25, '#4b5b70', { x: path[k].x, y: path[k].y, z: path[k].z }, 10, 8);
      }
      // Hangers every few metres along the ceiling run.
      for (let k = 2; k < path.length - 1; k++) {
        const a = path[k - 1];
        const c = path[k];
        const n = Math.floor(a.distanceTo(c) / 3);
        for (let j = 1; j <= n; j++) {
          const p = a.clone().lerp(c, j / (n + 1));
          kit.box(0.03, ROOM.height - p.y, 0.03, '#3b4552', { x: p.x, y: p.y, z: p.z });
        }
      }
      // Junction box where it meets the feature.
      kit.box(0.26, 0.22, 0.26, '#ffc61a', { x: end.x, y: end.y - 0.11, z: end.z });
      conduits.push({ b, path, color: new THREE.Color(FEATURE_COL[b.s.powers] ?? '#ffc477'), kind: b.s.powers });
    }
    if (conduits.length) {
      const geo = kit.build();
      scene.add(new THREE.Mesh(geo, toonVC));
      scene.add(new THREE.Mesh(geo, outlineMaterial(0.012)));
    }
  }
  // Glowing rings along each conduit.
  const ringList = [];
  for (const c of conduits) {
    let s = 0;
    for (let k = 1; k < c.path.length; k++) {
      const a = c.path[k - 1];
      const b = c.path[k];
      const len = a.distanceTo(b);
      const dir = tmp.subVectors(b, a).normalize().clone();
      for (let u = 0.25; u < len - 0.15; u += 0.45) {
        ringList.push({ c, s: s + u, pos: a.clone().addScaledVector(dir, u), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir) });
      }
      s += len;
    }
  }
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.085, 0.022, 6, 16), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, ringList.length));
  ringList.forEach((r, i) => {
    rings.setMatrixAt(i, m4.compose(r.pos, r.q, one));
    rings.setColorAt(i, METER_OFF);
  });
  rings.frustumCulled = false;
  if (ringList.length) scene.add(rings);

  // ---- State -------------------------------------------------------------------------
  let clock = 0;
  function setMeter(i, step) {
    const b = box[i];
    b.step = step;
    for (let k = 0; k < 10; k++) meters.setColorAt(i * 10 + k, step >= 10 ? METER_DONE : k < step ? METER_ON : METER_OFF);
    meters.instanceColor.needsUpdate = true;
  }

  stations.onStep((idx, step, was, live) => {
    const i = slot.get(idx);
    if (i === undefined) return;
    const b = box[i];
    if (step !== b.step) setMeter(i, step);
    const solved = step >= 10;
    if (solved !== b.solved) {
      b.solved = solved;
      b.t0 = live && solved ? clock : null;
      if (!live || !solved) b.on = solved ? 1 : 0;
      if (b.s.powers) lab.setPower(b.s.powers, solved, !live);
    }
  });

  const camPos = new THREE.Vector3();
  let lastPick = -1;
  return {
    update(dt, camera) {
      clock += dt;
      const t = clock;
      for (let i = 0; i < N; i++) {
        const b = box[i];
        let k;
        if (b.solved) {
          if (b.t0 != null) {
            // Just fixed: the lamp sputters, catches, then the light spreads.
            const since = t - b.t0;
            if (since < 0.9) b.on = Math.random() < 0.2 + since ? 0.5 + Math.random() * 0.5 : 0.05;
            else b.on = Math.min(1, 0.6 + (since - 0.9) * 0.8);
            if (b.on >= 1 && since > 1.4) b.t0 = null;
          }
          k = b.on;
          col.copy(DIM).lerp(WARM, Math.min(1, k * 1.2));
          bulbs.setColorAt(i, col);
          const w = k * (b.big ? 0.42 : 0.32);
          washes.setColorAt(i, col.setRGB(1 * w, 0.72 * w, 0.42 * w));
          const p = k * (b.big ? 0.4 : 0.3);
          pools.setColorAt(i, col.setRGB(1 * p, 0.76 * p, 0.48 * p));
          glowCol.set([k * 0.9, k * 0.62, k * 0.32], i * 3);
        } else {
          // Broken: a dim bulb that stutters now and then.
          k = Math.max(0, sputter(t, b.seed));
          col.copy(DIM).multiplyScalar(0.5 + k).lerp(WARM, Math.max(0, k - 0.5) * 0.6);
          bulbs.setColorAt(i, col);
          const w = Math.max(0, k - 0.3) * 0.12;
          washes.setColorAt(i, col.setRGB(w, w * 0.6, w * 0.3));
          pools.setColorAt(i, col.setRGB(0, 0, 0));
          glowCol.set([k * 0.35, k * 0.16, k * 0.05], i * 3);
        }
      }
      bulbs.instanceColor.needsUpdate = true;
      washes.instanceColor.needsUpdate = true;
      pools.instanceColor.needsUpdate = true;
      glowGeo.attributes.color.needsUpdate = true;

      // Conduit rings: dark, or power chasing toward the feature.
      if (ringList.length) {
        ringList.forEach((r, i) => {
          const L = lab.powerOf(r.c.kind);
          const f = ((r.s - t * 3.2) % 1.8 + 1.8) % 1.8 / 1.8;
          const chase = f < 0.3 ? 1 : 0.35;
          col.copy(METER_OFF).lerp(r.c.color, L * chase);
          rings.setColorAt(i, col);
        });
        rings.instanceColor.needsUpdate = true;
      }

      // Real lights for the fixed boxes nearest the camera (re-picked 4x a second).
      if (camera && Math.floor(t * 4) !== lastPick) {
        lastPick = Math.floor(t * 4);
        camPos.copy(camera.position);
        const want = box
          .map((b, i) => [i, b.solved ? b.lightAt.distanceTo(camPos) : Infinity])
          .filter(([, d]) => d < 22)
          .sort((a, b) => a[1] - b[1])
          .slice(0, POOL)
          .map(([i]) => i);
        for (const L of lights) if (L.i >= 0 && !want.includes(L.i)) L.leaving = true;
        for (const i of want) {
          if (lights.some((L) => L.i === i)) continue;
          const free = lights.find((L) => L.i < 0);
          if (free) {
            free.i = i;
            free.leaving = false;
            free.l.position.copy(box[i].lightAt);
          }
        }
      }
      for (const L of lights) {
        if (L.i < 0) continue;
        const b = box[L.i];
        const target = L.leaving ? 0 : b.on * (b.big ? 9 : 6);
        L.k += (target - L.k) * Math.min(1, dt * 4);
        L.l.intensity = L.k;
        if (L.leaving && L.k < 0.05) {
          L.i = -1;
          L.k = 0;
          L.l.intensity = 0;
        }
      }
    },
  };
}
