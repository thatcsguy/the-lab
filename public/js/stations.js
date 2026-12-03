// Renders all puzzle stations with instancing: per puzzle type one InstancedMesh
// for the base, three mess layers, the clean layer (plus outlines), and one
// shared set of progress beacons for every station. About 30 draw calls total.
import * as THREE from 'three';
import { STATIONS } from '/shared/lab-layout.js';
import { PROP_BUILDERS, BEACON } from './props.js';
import { toonVC, outlineMaterial } from './geom.js';

const MESS_HIDE_AT = [3, 6, 10]; // mess layer k disappears once step >= this
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const PIP_COUNT = 10;

const RED = new THREE.Color('#ff4d4d');
const AMBER = new THREE.Color('#ffc93c');
const GREEN = new THREE.Color('#5be37a');
const PIP_OFF = new THREE.Color('#26302c');

export function stepColor(step, out = new THREE.Color()) {
  if (step >= 10) return out.copy(GREEN);
  const t = step / 9;
  return t < 0.5 ? out.copy(RED).lerp(AMBER, t * 2) : out.copy(AMBER).lerp(GREEN, (t - 0.5) * 1.2);
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function buildStations(scene) {
  const byType = new Map(); // type -> { stations: [], layers }
  for (const s of STATIONS) {
    if (!byType.has(s.type)) byType.set(s.type, { stations: [] });
    byType.get(s.type).stations.push(s);
  }

  const outline = outlineMaterial(0.012);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  const slot = new Map(); // station idx -> { type, i }
  const matrices = []; // idx -> base Matrix4
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  for (const [type, T] of byType) {
    const props = PROP_BUILDERS[type]();
    const n = T.stations.length;
    const mk = (geo, mat = toonVC, withOutline = true) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      scene.add(mesh);
      let ol = null;
      if (withOutline) {
        ol = new THREE.InstancedMesh(geo, outline, n);
        ol.frustumCulled = false;
        ol.instanceMatrix = mesh.instanceMatrix; // share matrices
        scene.add(ol);
      }
      return mesh;
    };
    T.base = mk(props.base);
    T.mess = props.mess.map((g, k) => mk(g, toonVC, k !== 0));
    T.clean = mk(props.clean);
    T.glow = props.glow ? mk(props.glow, glowMat, false) : null;
    T.stations.forEach((s, i) => {
      slot.set(s.idx, { type, i });
      q.setFromAxisAngle(up, s.ry);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, 1, 1));
      matrices[s.idx] = m;
      T.base.setMatrixAt(i, m);
      T.glow?.setMatrixAt(i, m);
      for (const ms of T.mess) ms.setMatrixAt(i, m);
      T.clean.setMatrixAt(i, ZERO);
    });
  }

  // ---- Beacons ---------------------------------------------------------------
  const N = STATIONS.length;
  const poleMat = new THREE.MeshToonMaterial({ color: 0x4a5560 });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6).translate(0, 0.5, 0), poleMat, N);
  const lampGeo = new THREE.SphereGeometry(0.11, 14, 10);
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const capGeo = new THREE.CylinderGeometry(0.07, 0.12, 0.06, 12);
  const caps = new THREE.InstancedMesh(capGeo, poleMat, N);
  const pips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.045, 0.045, 0.045), new THREE.MeshBasicMaterial({ color: 0xffffff }), N * PIP_COUNT);
  const halos = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.2, 0.025, 6, 24).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xbfe6ff }),
    N,
  );
  for (const m of [poles, lamps, caps, pips, halos]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  const lampPos = new Float32Array(N * 3);
  const glowCol = new Float32Array(N * 3);
  const tmp = new THREE.Vector3();
  const lampAt = [];
  for (const s of STATIONS) {
    const b = BEACON[s.type];
    tmp.set(b.x, 0, b.z).applyAxisAngle(up, s.ry);
    const x = s.x + tmp.x;
    const z = s.z + tmp.z;
    lampAt[s.idx] = new THREE.Vector3(x, b.top, z);
    poles.setMatrixAt(s.idx, m4.compose(new THREE.Vector3(x, b.y0, z), q.identity(), new THREE.Vector3(1, b.top - b.y0, 1)));
    caps.setMatrixAt(s.idx, m4.makeTranslation(x, b.top + 0.1, z));
    lamps.setMatrixAt(s.idx, m4.makeTranslation(x, b.top, z));
    lampPos.set([x, b.top, z], s.idx * 3);
    for (let k = 0; k < PIP_COUNT; k++) {
      const a = (k / PIP_COUNT) * Math.PI * 2;
      pips.setMatrixAt(s.idx * PIP_COUNT + k, m4.makeTranslation(x + Math.cos(a) * 0.14, b.top - 0.2, z + Math.sin(a) * 0.14));
    }
    halos.setMatrixAt(s.idx, ZERO);
  }
  // A soft additive glow per lamp, so progress reads across the whole lab.
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(lampPos, 3));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3));
  const glows = new THREE.Points(
    glowGeo,
    new THREE.PointsMaterial({
      size: 0.9,
      map: glowTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    }),
  );
  glows.frustumCulled = false;
  scene.add(glows);

  const steps = new Array(N).fill(0);
  const occ = new Array(N).fill(0);
  const pops = new Map(); // idx -> start time
  const col = new THREE.Color();

  function setStation(idx, step, occupant) {
    const sl = slot.get(idx);
    if (!sl) return;
    const T = byType.get(sl.type);
    steps[idx] = step;
    occ[idx] = occupant;
    const m = matrices[idx];
    T.mess.forEach((ms, k) => ms.setMatrixAt(sl.i, step >= MESS_HIDE_AT[k] ? ZERO : m));
    T.clean.setMatrixAt(sl.i, step >= 10 ? m : ZERO);
    stepColor(step, col);
    lamps.setColorAt(idx, col);
    glowCol.set([col.r, col.g, col.b], idx * 3);
    for (let k = 0; k < PIP_COUNT; k++) pips.setColorAt(idx * PIP_COUNT + k, k < step ? col : PIP_OFF);
    halos.setMatrixAt(idx, occupant ? m4.makeTranslation(lampAt[idx].x, lampAt[idx].y + 0.25, lampAt[idx].z) : ZERO);
    dirty.add(T);
  }

  const dirty = new Set();
  function flush() {
    for (const T of dirty) {
      for (const ms of [T.base, ...T.mess, T.clean]) ms.instanceMatrix.needsUpdate = true;
    }
    dirty.clear();
    lamps.instanceColor && (lamps.instanceColor.needsUpdate = true);
    pips.instanceColor && (pips.instanceColor.needsUpdate = true);
    halos.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    glowGeo.attributes.color.needsUpdate = true;
  }

  for (const s of STATIONS) setStation(s.idx, 0, 0);
  flush();
  let needFlush = false;

  return {
    setStation(idx, step, occupant) {
      const was = steps[idx];
      setStation(idx, step, occupant);
      needFlush = true;
      if (step >= 10 && was < 10) pops.set(idx, performance.now());
    },
    steps,
    occ,
    lampAt,
    update(t) {
      // Occupied halos spin and bob; freshly solved lamps pop.
      for (let idx = 0; idx < N; idx++) {
        if (!occ[idx]) continue;
        const L = lampAt[idx];
        const s = 1 + Math.sin(t * 5) * 0.12;
        m4.compose(tmp.set(L.x, L.y + 0.25 + Math.sin(t * 3) * 0.03, L.z), q.setFromAxisAngle(up, t * 2), new THREE.Vector3(s, 1, s));
        halos.setMatrixAt(idx, m4);
        needFlush = true;
      }
      const now = performance.now();
      for (const [idx, t0] of pops) {
        const k = (now - t0) / 600;
        const L = lampAt[idx];
        const s = k >= 1 ? 1 : 1 + Math.sin(k * Math.PI) * 1.6;
        lamps.setMatrixAt(idx, m4.compose(L, q.identity(), tmp.set(s, s, s)));
        if (k >= 1) pops.delete(idx);
        needFlush = true;
      }
      if (needFlush) {
        flush();
        needFlush = false;
      }
    },
  };
}
