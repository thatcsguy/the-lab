// What the fuse boxes do to the room around them, for everyone:
//   - a caged wall lamp above each box: dim and sputtering while the box is
//     broken, a steady warm light once it is fixed, with an additive wash on
//     the wall and a pool of light on the floor (no real lights per box);
//   - a small pool of three real point lights that follow the fixed boxes
//     nearest the camera, so the closest ones really light their corner;
//   - the lamps on every box's board show their real state to everyone (the
//     server sends a lit-lamp mask with its coarse station updates; the
//     stand-in prop only has dark ones), unless a live board is drawn there;
//   - chaotic boxes run a thick conduit, painted in the colour of the feature
//     they power (megaVat, serverTower, kiln, workLights), up the wall, along
//     the ceiling and into a junction box on that feature with a status lamp.
//     Unpowered, the rings on the conduit and the status lamp blink a dim red;
//     powered, the rings chase power toward the feature and the feature itself
//     powers up (scene.js setPower).
// Everything is instanced: about ten draw calls for all 44 boxes.
import * as THREE from 'three';
import { STATIONS, BUILT, ROOM, LAYOUT } from '/shared/lab-layout.js';
import { fuseDimsOf, fuseGrid, FUSE_N, FUSE_COL } from './props.js';
import { Kit, toonVC, outlineMaterial } from './geom.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WARM = new THREE.Color('#ffc477');
const DIM = new THREE.Color('#5a2a10');
const RING_OFF = new THREE.Color('#2a1a14');
const DEAD_RED = new THREE.Color('#a3201a');
const LAMP_LIT = new THREE.Color(FUSE_COL.lit);
// Glow and paint colour of each powered feature.
// Each feature keeps its hue on its conduit, but sickly and dim, not neon.
const FEATURE_COL = { megaVat: '#6f8a3a', serverTower: '#5f84b4', kiln: '#c47a3a', workLights: '#c9a453' };
const FEATURE_PAINT = { megaVat: '#4a5e36', serverTower: '#3d5470', kiln: '#7a4a2a', workLights: '#7a6634' };
// Where each conduit meets its feature: `drop` ones come down the side of the
// feature to a junction box at eye level, the others end overhead.
const ATTACH = {
  megaVat: { y: 1.45, off: 1.68, drop: true },
  serverTower: { y: 1.45, off: 1.12, drop: true, square: true },
  kiln: { y: 4.55, off: 0.5 },
  workLights: { y: null, off: 0 },
};
const POOL = 2; // real lights shared by the fixed boxes nearest the camera (2 keeps the lab at 18 lights)

// Smooth falloffs sampled into gradient stops: both reach zero with zero
// slope, so a pool or a wash never shows a rim where it ends.
const curve = (f, n = 24) => Array.from({ length: n + 1 }, (_, i) => [i / n, Math.max(0, Math.min(1, f(i / n)))]);
const SOFT = curve((t) => (1 - t * t) ** 3);
const LONG = curve((t) => Math.exp(-4.5 * t * t) * (1 - t * t) ** 2);
function radial(cx, cy, r, size = 128, stops = SOFT) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(cx * size, cy * size, 0, cx * size, cy * size, r * size);
  for (const [at, a] of stops) grd.addColorStop(at, `rgba(255,255,255,${a})`);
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
  if (!N) return { update() {}, setLook() {} };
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
    let half = 2.2;
    const wall = walls.find((f) => Math.abs(W.x - f.x) <= f.w / 2 + 0.06 && Math.abs(W.z - f.z) <= f.d / 2 + 0.06);
    if (wall) {
      top = wall.h - 0.02;
      const ext = Math.abs(tx) > 0.5 ? [wall.x - wall.w / 2, wall.x + wall.w / 2, s.x] : [wall.z - wall.d / 2, wall.z + wall.d / 2, s.z];
      half = Math.min(half, ext[2] - ext[0], ext[1] - ext[2]);
    }
    const bottom = 0.6;
    top = Math.min(top, D.lampY + 1.4);
    const wash = new THREE.Matrix4().compose(at(0, (top + bottom) / 2, D.wallZ + 0.012), q.setFromAxisAngle(UP, s.ry), new THREE.Vector3(half * 2, top - bottom, 1));
    const pool = new THREE.Matrix4().compose(at(0, 0.022, D.d / 2 + 1.2), q.setFromAxisAngle(UP, s.ry), new THREE.Vector3(big ? 5.2 : 4.2, 1, big ? 4.2 : 3.4));
    const bulb = at(...D.bulb);
    const lightAt = at(0, D.lampY - 0.15, D.d / 2 + 0.45);
    // The pale baffle walls take an additive wash far brighter than the dark
    // outer walls: scale it down there so it never burns out to white.
    const washK = wall ? 0.42 : 1;
    // The board's lamps, lit for everyone once the box is fixed.
    const G = fuseGrid(big, FUSE_N[s.tier] ?? 4);
    const lamps = [];
    for (let k = 0; k < G.n * G.n; k++) {
      const L = G.lamp(k);
      lamps.push(at(L.x, L.y, G.boardZ + 0.009));
    }
    return { s, big, D, M, wash, pool, bulb, lightAt, washK, lamps, lampR: G.pitch * 0.15, seed: ((s.idx * 0.6180339) % 1) * 10, on: 0, t0: null, solved: false, look: 0, shown: -1 };
  });

  // ---- Instanced layers -------------------------------------------------------
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const washTex = radial(0.5, 0.44, 0.4); // fades out well inside every edge of the quad
  const poolTex = radial(0.5, 0.5, 0.5, 128, LONG); // a long soft falloff, no visible rim
  const washes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), additive(washTex), N);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), additive(poolTex), N);
  pools.renderOrder = washes.renderOrder = -1;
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
    bulbs.setColorAt(i, DIM);
    washes.setColorAt(i, col.setRGB(0, 0, 0));
    pools.setColorAt(i, col.setRGB(0, 0, 0));
  });
  // Board lamps of fixed boxes: a dome each and a little glow.
  const lampBase = [];
  let lampCount = 0;
  for (const b of box) {
    lampBase.push(lampCount);
    lampCount += b.lamps.length;
  }
  const domes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: LAMP_LIT }), lampCount);
  const lampGlowPos = new Float32Array(lampCount * 3).fill(-100);
  const lampGlowGeo = new THREE.BufferGeometry();
  lampGlowGeo.setAttribute('position', new THREE.BufferAttribute(lampGlowPos, 3));
  const lampGlows = new THREE.Points(lampGlowGeo, new THREE.PointsMaterial({ size: 0.075, map: radial(0.5, 0.5, 0.5, 64), color: 0xc98a3a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  for (let k = 0; k < lampCount; k++) domes.setMatrixAt(k, ZERO);
  const boxQ = box.map((b) => new THREE.Quaternion().setFromAxisAngle(UP, b.s.ry));
  // mask: which of box i's lamps burn (bit k = lamp k).
  function showLamps(i, mask) {
    const b = box[i];
    b.shown = mask;
    b.lamps.forEach((P, k) => {
      const at = lampBase[i] + k;
      const on = (mask >> k) & 1;
      domes.setMatrixAt(at, on ? m4.compose(P, boxQ[i], tmp.set(b.lampR, b.lampR, b.lampR * 0.8)) : ZERO);
      if (on) lampGlowPos.set([P.x, P.y, P.z], at * 3);
      else lampGlowPos.set([0, -100, 0], at * 3);
    });
    domes.instanceMatrix.needsUpdate = true;
    lampGlowGeo.attributes.position.needsUpdate = true;
  }
  for (const m of [bulbs, washes, pools, glows, domes, lampGlows]) {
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
  const status = []; // one lamp per conduit, on its junction box
  {
    const kit = new Kit();
    const Hc = ROOM.height - 0.3;
    const R = 0.14;
    const seg = (a, b, r, color) => {
      const len = a.distanceTo(b);
      const g = new THREE.CylinderGeometry(r, r, len, 12);
      const dir = tmp.subVectors(b, a).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      kit.add(g, color);
    };
    for (const b of box) {
      if (!b.s.powers) continue;
      const kind = b.s.powers;
      const F = LAYOUT.landmarks[kind];
      const A = ATTACH[kind];
      const D = b.D;
      const paint = FEATURE_PAINT[kind] ?? '#6d7a86';
      // The box wears its feature's colour on its top and left side.
      kit.at({ x: b.s.x, z: b.s.z, ry: b.s.ry }, (k) => {
        k.box(D.w + 0.02, 0.012, D.d, paint, { y: D.y0 + D.h });
        k.box(0.012, D.h * 0.8, D.d, paint, { x: -D.w / 2 - 0.006, y: D.y0 + D.h * 0.1 });
      });
      const start = new THREE.Vector3(-D.w * 0.28, D.y0 + D.h, D.wallZ + R + 0.02).applyMatrix4(b.M);
      const rise = new THREE.Vector3(start.x, Hc, start.z);
      let ex = F.x;
      let ez = F.z;
      let ox = 0;
      let oz = 0;
      if (kind === 'workLights') {
        // the near end of the light bank's truss
        ex = Math.max(F.x - F.w / 2, Math.min(F.x + F.w / 2, start.x));
        ez = Math.max(F.z - F.d / 4, Math.min(F.z + F.d / 4, start.z));
      } else {
        let dx = start.x - F.x;
        let dz = start.z - F.z;
        if (A.square) {
          // straight out of the face nearest the box
          if (Math.abs(dx) > Math.abs(dz)) dz = 0;
          else dx = 0;
        } else if (kind === 'megaVat') {
          // keep clear of the ladder on the vat's +x side
          let a = Math.atan2(dz, dx);
          if (Math.abs(a) < 0.45) a = a < 0 ? -0.45 : 0.45;
          dx = Math.cos(a);
          dz = Math.sin(a);
        }
        const l = Math.hypot(dx, dz) || 1;
        ox = dx / l;
        oz = dz / l;
        ex += ox * A.off;
        ez += oz * A.off;
      }
      const corner = new THREE.Vector3(ex, Hc, start.z);
      const over = new THREE.Vector3(ex, Hc, ez);
      const endY = A.y ?? ROOM.height - 0.8;
      const end = new THREE.Vector3(ex, endY, ez);
      const path = [start, rise, corner, over, end].filter((p, k, arr) => k === 0 || p.distanceTo(arr[k - 1]) > 0.05);
      for (let k = 1; k < path.length; k++) {
        seg(path[k - 1], path[k], R, paint);
        kit.sphere(R * 1.2, '#3b4552', { x: path[k].x, y: path[k].y, z: path[k].z }, 12, 8);
      }
      // Hangers every few metres along the ceiling run.
      for (let k = 2; k < path.length - 1; k++) {
        const a = path[k - 1];
        const c = path[k];
        const n = Math.floor(a.distanceTo(c) / 3);
        for (let j = 1; j <= n; j++) {
          const p = a.clone().lerp(c, j / (n + 1));
          kit.box(0.04, ROOM.height - p.y, 0.04, '#3b4552', { x: p.x, y: p.y, z: p.z });
        }
      }
      // Junction box where it meets the feature, with a status lamp facing out
      // (or down, overhead).
      const jb = A.drop ? { w: 0.42, h: 0.42, d: 0.3 } : { w: 0.36, h: 0.3, d: 0.36 };
      const ry = Math.atan2(ox, oz);
      kit.at({ x: end.x, z: end.z, ry }, (k) => {
        k.box(jb.w, jb.h, jb.d, '#6e5a34', { y: end.y - jb.h / 2 });
        k.box(jb.w + 0.02, 0.05, jb.d + 0.02, paint, { y: end.y - jb.h / 2 - 0.02 });
      });
      const lampAt = A.drop ? new THREE.Vector3(end.x + ox * (jb.d / 2 + 0.03), end.y - 0.02, end.z + oz * (jb.d / 2 + 0.03)) : new THREE.Vector3(end.x, end.y - jb.h / 2 - 0.08, end.z);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(A.drop ? 0.09 : 0.12, 14, 10), new THREE.MeshBasicMaterial({ color: DEAD_RED.clone() }));
      lamp.position.copy(lampAt);
      scene.add(lamp);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial(0.5, 0.5, 0.5, 64), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.copy(lampAt);
      halo.scale.setScalar(0.7);
      scene.add(halo);
      const c = { b, path, color: new THREE.Color(FEATURE_COL[kind] ?? '#ffc477'), kind };
      conduits.push(c);
      status.push({ c, lamp, halo });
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
      for (let u = 0.3; u < len - 0.2; u += 0.5) {
        ringList.push({ c, s: s + u, pos: a.clone().addScaledVector(dir, u), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir) });
      }
      s += len;
    }
  }
  const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.16, 0.035, 6, 18), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, ringList.length));
  ringList.forEach((r, i) => {
    rings.setMatrixAt(i, m4.compose(r.pos, r.q, one));
    rings.setColorAt(i, RING_OFF);
  });
  rings.frustumCulled = false;
  if (ringList.length) scene.add(rings);

  // ---- State -------------------------------------------------------------------------
  let clock = 0;
  stations.onStep((idx, step, was, live) => {
    const i = slot.get(idx);
    if (i === undefined) return;
    const b = box[i];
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
    // The lit-lamp mask of a box (from the server's coarse station updates).
    setLook(idx, mask) {
      const i = slot.get(idx);
      if (i !== undefined) box[i].look = mask | 0;
    },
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
          // Capped well short of white: a warm wash, not a floodlit wall.
          const w = k * (b.big ? 0.25 : 0.19) * b.washK;
          washes.setColorAt(i, col.setRGB(1 * w, 0.72 * w, 0.42 * w));
          const p = k * (b.big ? 0.27 : 0.2);
          pools.setColorAt(i, col.setRGB(1 * p, 0.76 * p, 0.48 * p));
          glowCol.set([k * 0.9, k * 0.62, k * 0.32], i * 3);
        } else {
          // Broken: a dim bulb that stutters now and then.
          k = Math.max(0, sputter(t, b.seed));
          col.copy(DIM).multiplyScalar(0.5 + k).lerp(WARM, Math.max(0, k - 0.5) * 0.6);
          bulbs.setColorAt(i, col);
          const w = Math.max(0, k - 0.3) * 0.12 * b.washK;
          washes.setColorAt(i, col.setRGB(w, w * 0.6, w * 0.3));
          pools.setColorAt(i, col.setRGB(0, 0, 0));
          glowCol.set([k * 0.35, k * 0.16, k * 0.05], i * 3);
        }
      }
      // Board lamps, as the server last said they are (all of them once the
      // box is fixed), unless a live board is drawn there.
      for (let i = 0; i < N; i++) {
        const b = box[i];
        const want = stations.isLive(b.s.idx) ? 0 : b.solved ? (1 << b.lamps.length) - 1 : b.look;
        if (want !== b.shown) showLamps(i, want);
      }
      bulbs.instanceColor.needsUpdate = true;
      washes.instanceColor.needsUpdate = true;
      pools.instanceColor.needsUpdate = true;
      glowGeo.attributes.color.needsUpdate = true;

      // Conduit rings: a slow dim red blink while dead, or power chasing
      // toward the feature. The status lamp on the junction box agrees.
      const blink = Math.max(0, Math.sin(t * 3.4)) ** 2;
      if (ringList.length) {
        ringList.forEach((r, i) => {
          const L = lab.powerOf(r.c.kind);
          const f = ((((r.s - t * 3.2) % 1.8) + 1.8) % 1.8) / 1.8;
          const chase = f < 0.3 ? 0.5 : 0.18; // dull: a third of the old neon
          col.copy(RING_OFF).lerp(DEAD_RED, blink * 0.55 * (1 - L)).lerp(r.c.color, L * chase);
          rings.setColorAt(i, col);
        });
        rings.instanceColor.needsUpdate = true;
      }
      for (const S of status) {
        const L = lab.powerOf(S.c.kind);
        S.lamp.material.color.copy(RING_OFF).lerp(DEAD_RED, 0.25 + 0.75 * blink).lerp(S.c.color, L);
        S.halo.material.color.copy(DEAD_RED).multiplyScalar(0.7 * blink * (1 - L)).lerp(S.c.color, L);
        S.halo.scale.setScalar(0.6 + 0.5 * L);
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
        // Fading out a light whose box is wanted again: keep it instead.
        for (const L of lights) if (L.i >= 0) L.leaving = !want.includes(L.i);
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
        // gentler in front of the pale baffles, which burn out to white
        const target = L.leaving ? 0 : b.on * (b.big ? 5.4 : 3.6) * (b.washK < 1 ? 0.5 : 1);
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
