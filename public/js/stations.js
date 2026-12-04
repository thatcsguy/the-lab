// Renders all puzzle stations with instancing: per puzzle type one InstancedMesh
// for the base, three mess layers, the clean layer (plus outlines), and one
// shared set of progress beacons, grime and clean-floor decals for every
// station. About 35 draw calls total, however many stations there are.
import * as THREE from 'three';
import { STATIONS, LAYOUT } from '/shared/lab-layout.js';
import { rng } from '/shared/rng.js';
import { PROP_BUILDERS, BEACON, propKey } from './props.js';
import { toonVC, outlineMaterial, distanceFade } from './geom.js';
import { disposeTree } from './puzzles/kit3d.js';
import { buildDecantRacks } from './decant-racks.js';

const MESS_HIDE_AT = [3, 6, 10]; // mess layer k disappears once step >= this
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const PIP_COUNT = 10;
const UP = new THREE.Vector3(0, 1, 0);

// Progress runs from a dull red through amber; a finished station keeps only a
// small, steady brass pilot (the lab gets more powered, not more sparkly).
const RED = new THREE.Color('#b0483a');
const AMBER = new THREE.Color('#e0a040');
const GREEN = new THREE.Color('#d8b070'); // the pilot (the name is kept for the callers' sake)
const PILOT_FAR = 10; // solved pilots further than this from the camera go dark
const UNTOUCHED = new THREE.Color('#7a3a3a'); // lamp of a station nobody has touched yet
const NEAR_HIDE = 4; // beacons this close to the camera are hidden (the prompt says it all)

export function stepColor(step, out = new THREE.Color()) {
  if (step >= 10) return out.copy(GREEN);
  const t = step / 9;
  return t < 0.6 ? out.copy(RED).lerp(AMBER, t / 0.6) : out.copy(AMBER).lerp(GREEN, (t - 0.6) * 0.8);
}

function canvasTexture(size, paint) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const glowTexture = () =>
  canvasTexture(64, (g) => {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  });

// Swept, damp stone under a solved station: a soft darker patch, no ring, no glints.
const cleanTexture = () =>
  canvasTexture(128, (g) => {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    // No rim: smooth all the way to zero.
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      grd.addColorStop(t, `rgba(255,255,255,${(0.85 * (1 - t * t) ** 2).toFixed(4)})`);
    }
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    // Broom strokes.
    g.globalCompositeOperation = 'destination-out';
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      const y = 14 + i * 5.6;
      g.beginPath();
      g.moveTo(10, y);
      g.quadraticCurveTo(64, y + 10 * Math.sin(i), 118, y + 3);
      g.stroke();
    }
  });

// Muddy splotches around a dirty station.
const grimeTexture = () =>
  canvasTexture(128, (g) => {
    const r = rng(77);
    for (let i = 0; i < 18; i++) {
      const x = 20 + r() * 88;
      const y = 20 + r() * 88;
      const rad = 8 + r() * 26;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(255,255,255,0.85)');
      grd.addColorStop(0.7, 'rgba(255,255,255,0.5)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
    }
    // footprints / scuffs
    g.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.ellipse(30 + r() * 70, 30 + r() * 70, 5, 9, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });

// Wordless keycap shown over a station you can work on ("F"), or over one you
// could work on once your hands are free ("G": put down what you carry).
function keycapSprite(label = 'F') {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rr = (x, y, w, h, r) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  g.fillStyle = '#16211d';
  rr(6, 8, 52, 52, 12);
  g.fill();
  // Aged bone, not paper white: it reads, but is not the brightest thing in frame.
  g.fillStyle = '#b9ad8f';
  rr(8, 6, 48, 46, 10);
  g.fill();
  g.fillStyle = '#16211d';
  g.font = '900 30px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 32, 30);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, sizeAttenuation: false }));
  sp.scale.set(0.035, 0.035, 1);
  sp.renderOrder = 50;
  return sp;
}

// Which instanced layers are swapped out for the live station you work at.
const LIVE_HIDES = {
  decanting: { base: true, mess: [true, true, true], clean: true, glow: true, vials: true },
  patchpanel: { base: true, mess: [false, true, true], clean: true, glow: true },
  shards: { base: false, mess: [false, true, true], clean: true, glow: false },
  fusebox: { base: true, mess: [false, true, true], clean: true, glow: true },
};

export function buildStations(scene) {
  const zoneColor = Object.fromEntries(LAYOUT.jobs.map((z) => [z.id, new THREE.Color(z.color ?? "#ffffff")]));
  const byType = new Map(); // type -> { stations: [], layers }
  for (const s of STATIONS) {
    const key = propKey(s); // a puzzle type, or a variant of one (the big fuse boxes)
    if (!byType.has(key)) byType.set(key, { stations: [] });
    byType.get(key).stations.push(s);
  }

  const outlines = new Map(); // ink width -> material
  const outlineOf = (w) => outlines.get(w) ?? outlines.set(w, outlineMaterial(w)).get(w);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  // The racks' unlit liquids fade with distance, as on the live rack (geom.js).
  const liquidMat = distanceFade(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
  const slot = new Map(); // station idx -> { type, i }
  const straight = []; // idx -> Matrix4 when clean
  const crooked = []; // idx -> Matrix4 while dirty (knocked a few degrees askew)
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tmp = new THREE.Vector3();
  const scaleM = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);

  for (const [type, T] of byType) {
    const props = PROP_BUILDERS[type]();
    const n = T.stations.length;
    const outline = outlineOf(props.ink ?? 0.012);
    const mk = (geo, mat = toonVC, withOutline = true) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      if (!geo.attributes.position) return mesh; // an empty layer: nothing to draw
      scene.add(mesh);
      if (withOutline) {
        const ol = new THREE.InstancedMesh(geo, outline, n);
        ol.frustumCulled = false;
        ol.instanceMatrix = mesh.instanceMatrix; // share matrices
        scene.add(ol);
      }
      return mesh;
    };
    T.base = mk(props.base);
    // Mess A lies flat (no outline); a layer may be unlit (the racks' liquids).
    T.mess = props.mess.map((g, k) => (props.messUnlit?.[k] ? mk(g, liquidMat, false) : mk(g, toonVC, k !== 0)));
    T.clean = mk(props.clean);
    T.glow = props.glow ? mk(props.glow, glowMat, false) : null;
    T.stations.forEach((s, i) => {
      slot.set(s.idx, { type, i });
      const r = rng(s.seed);
      straight[s.idx] = new THREE.Matrix4().compose(tmp.set(s.x, 0, s.z), q.setFromAxisAngle(UP, s.ry), one);
      const tilt = (r() - 0.5) * 0.14; // about ±4°
      // Boxes bolted to a wall don't get knocked askew.
      if (s.mount === 'wall') crooked[s.idx] = straight[s.idx];
      else crooked[s.idx] = new THREE.Matrix4().compose(tmp.set(s.x + (r() - 0.5) * 0.06, 0, s.z + (r() - 0.5) * 0.06), q.setFromAxisAngle(UP, s.ry + tilt), one);
    });
  }

  // ---- Floor: grime while dirty, polished ring once clean ---------------------
  const N = STATIONS.length;
  const floorQuad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const grime = new THREE.InstancedMesh(
    floorQuad,
    new THREE.MeshBasicMaterial({ map: grimeTexture(), color: 0x4a3a22, transparent: true, opacity: 0.75, depthWrite: false }),
    N,
  );
  const shine = new THREE.InstancedMesh(
    floorQuad,
    new THREE.MeshBasicMaterial({ map: cleanTexture(), color: 0x0c0d10, transparent: true, opacity: 0.42, depthWrite: false }),
    N,
  );
  grime.renderOrder = shine.renderOrder = -1;
  const grimeAt = [];
  const shineAt = [];
  for (const s of STATIONS) {
    const r = rng(s.seed ^ 0x5bd1e995);
    // Centre the floor patch between the station and where you stand.
    const cx = (s.x + s.stand.x) / 2;
    const cz = (s.z + s.stand.z) / 2;
    const gs = 2.2 + r() * 0.8;
    grimeAt[s.idx] = new THREE.Matrix4().compose(tmp.set(cx + (r() - 0.5) * 0.4, 0.014, cz + (r() - 0.5) * 0.4), q.setFromAxisAngle(UP, r() * 6.28), new THREE.Vector3(gs, 1, gs * 0.8));
    // Wall-mounted boxes light their own patch of floor (fuse-areas.js): no polish ring.
    shineAt[s.idx] = s.mount === 'wall' ? ZERO : new THREE.Matrix4().compose(tmp.set(cx, 0.016, cz), q.identity(), new THREE.Vector3(3.1, 1, 3.1));
    shine.setColorAt(s.idx, new THREE.Color('#ffffff'));
  }
  scene.add(grime, shine);

  // ---- Beacons ---------------------------------------------------------------
  const poleMat = new THREE.MeshToonMaterial({ color: 0x2b2d31 });
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6).translate(0, 0.5, 0), poleMat, N);
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  const pips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.022, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff }), N * PIP_COUNT);
  const halos = new THREE.InstancedMesh(new THREE.TorusGeometry(0.42, 0.04, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  // A pulsing floor ring in the worker's colour, so busy stations show across the room.
  const rings = new THREE.InstancedMesh(
    new THREE.RingGeometry(1.0, 1.12, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }),
    N,
  );
  rings.renderOrder = -1;
  for (const m of [poles, lamps, pips, halos, rings, grime, shine]) {
    m.frustumCulled = false;
    scene.add(m);
  }

  const lampPos = new Float32Array(N * 3);
  const glowCol = new Float32Array(N * 3);
  const lampAt = [];
  const poleAt = [];
  const pipAt = [];
  const ringAt = [];
  for (const s of STATIONS) {
    const b = BEACON[propKey(s)] ?? BEACON[s.type];
    tmp.set(b.x, 0, b.z).applyAxisAngle(UP, s.ry);
    const x = s.x + tmp.x;
    const z = s.z + tmp.z;
    lampAt[s.idx] = new THREE.Vector3(x, b.top, z);
    poleAt[s.idx] = new THREE.Matrix4().compose(tmp.set(x, b.y0, z), q.identity(), new THREE.Vector3(1, b.top - b.y0, 1));
    poles.setMatrixAt(s.idx, poleAt[s.idx]);
    lamps.setMatrixAt(s.idx, m4.makeTranslation(x, b.top, z));
    lampPos.set([x, b.top, z], s.idx * 3);
    for (let k = 0; k < PIP_COUNT; k++) {
      const a = (k / PIP_COUNT) * Math.PI * 2;
      pipAt[s.idx * PIP_COUNT + k] = new THREE.Matrix4().makeTranslation(x + Math.cos(a) * 0.2, b.top - 0.17, z + Math.sin(a) * 0.2);
    }
    ringAt[s.idx] = new THREE.Vector3(s.stand.x, 0.03, s.stand.z);
    rings.setColorAt(s.idx, GREEN);
    halos.setColorAt(s.idx, GREEN);
    for (let k = 0; k < PIP_COUNT; k++) pips.setColorAt(s.idx * PIP_COUNT + k, GREEN);
    halos.setMatrixAt(s.idx, ZERO);
    rings.setMatrixAt(s.idx, ZERO);
  }
  // A soft additive glow per lamp, so progress reads across the whole lab.
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.BufferAttribute(lampPos, 3));
  glowGeo.setAttribute('color', new THREE.BufferAttribute(glowCol, 3));
  const glows = new THREE.Points(
    glowGeo,
    new THREE.PointsMaterial({ size: 0.8, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  glows.frustumCulled = false;
  scene.add(glows);

  // ---- Solve celebration (visible to everyone) --------------------------------
  const MAXP = 600;
  const partPos = new Float32Array(MAXP * 3);
  const partCol = new Float32Array(MAXP * 3);
  const partVel = new Float32Array(MAXP * 3);
  const partLife = new Float32Array(MAXP);
  const partGeo = new THREE.BufferGeometry();
  partGeo.setAttribute('position', new THREE.BufferAttribute(partPos, 3));
  partGeo.setAttribute('color', new THREE.BufferAttribute(partCol, 3));
  const parts = new THREE.Points(
    partGeo,
    new THREE.PointsMaterial({ size: 0.16, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  parts.frustumCulled = false;
  scene.add(parts);
  let nextPart = 0;
  const WHITE = new THREE.Color('#ffffff');

  // A soft sparkle in white and the job colour: this spot is clean now.
  function celebrate(idx) {
    const s = STATIONS[idx];
    if (s) celebrateAt(s.x, s.y, s.z, zoneColor[s.job]);
  }
  function celebrateAt(x, y, z, zc, n = 24, spread = 0.3) {
    for (let k = 0; k < n; k++) {
      const i = nextPart;
      nextPart = (nextPart + 1) % MAXP;
      const a = Math.random() * Math.PI * 2;
      const sp = 0.4 + Math.random() * 0.9;
      partPos.set([x + Math.cos(a) * spread, y + 0.2, z + Math.sin(a) * spread], i * 3);
      partVel.set([Math.cos(a) * sp * 0.5, 1.0 + Math.random() * 1.2, Math.sin(a) * sp * 0.5], i * 3);
      const c = k % 2 ? zc : WHITE;
      partCol.set([c.r, c.g, c.b], i * 3);
      partLife[i] = 0.9 + Math.random() * 0.4;
    }
  }

  // The racks' vials, and the solved racks' liquid as the server describes it.
  const racks = buildDecantRacks(scene);
  const looks = new Array(STATIONS.length).fill(null);

  // ---- State -----------------------------------------------------------------
  let active = -1; // the one station replaced by a live Group
  // Solved live boards left standing in place of the clean layer, so the
  // player sees the board they actually solved. Oldest first, capped.
  const kept = new Map(); // idx -> Group
  const KEEP_MAX = 3;
  function unkeep(idx) {
    const g = kept.get(idx);
    if (!g) return false;
    kept.delete(idx);
    g.parent?.remove(g);
    disposeTree(g);
    return true;
  }
  const steps = new Array(N).fill(0);
  const occ = new Array(N).fill(0);
  const occColor = new Array(N).fill(null);
  const cues = { F: keycapSprite('F'), G: keycapSprite('G') };
  for (const c of Object.values(cues)) {
    c.visible = false;
    scene.add(c);
  }
  const pops = new Map(); // idx -> start time
  const col = new THREE.Color();
  const near = new Array(N).fill(false); // beacon hidden because the camera is right on it
  const far = new Array(N).fill(false); // a solved pilot too far off to show
  const dirty = new Set();
  let needFlush = false;

  function setStation(idx, step, occupant, occColorIn) {
    const sl = slot.get(idx);
    if (!sl) return;
    const T = byType.get(sl.type);
    if (step < 10 && kept.has(idx)) unkeep(idx);
    steps[idx] = step;
    occ[idx] = occupant;
    occColor[idx] = occColorIn;
    const solved = step >= 10;
    const m = solved ? straight[idx] : crooked[idx];
    const live = idx === active || kept.has(idx) ? LIVE_HIDES[STATIONS[idx].type] : null;
    T.base.setMatrixAt(sl.i, live?.base ? ZERO : m);
    T.glow?.setMatrixAt(sl.i, live?.glow ? ZERO : m);
    T.mess.forEach((ms, k) => ms.setMatrixAt(sl.i, step >= MESS_HIDE_AT[k] || live?.mess[k] ? ZERO : m));
    T.clean.setMatrixAt(sl.i, solved && !live?.clean ? m : ZERO);
    if (STATIONS[idx].type === 'decanting') racks.set(idx, live?.vials ? null : m, solved ? looks[idx] : null);
    // Grime shrinks as the work progresses rather than popping off.
    const g = 1 - step / 10;
    grime.setMatrixAt(idx, g <= 0 ? ZERO : m4.copy(grimeAt[idx]).multiply(scaleM.makeScale(g, 1, g)));
    shine.setMatrixAt(idx, solved ? shineAt[idx] : ZERO);
    if (occupant) {
      const c = new THREE.Color(occColorIn ?? '#bfe6ff');
      halos.setColorAt(idx, c);
      rings.setColorAt(idx, c);
    } else {
      halos.setMatrixAt(idx, ZERO);
      rings.setMatrixAt(idx, ZERO);
    }
    beacon(idx);
    dirty.add(T);
    needFlush = true;
  }

  // Lamp, pole, pips and glow for one station, from its step and whether the
  // camera is right on top of it.
  function beacon(idx) {
    const step = steps[idx];
    const solved = step >= 10;
    const hide = near[idx] || (solved && far[idx]);
    // Nobody has touched it yet: no beacon at all. The mess says "dirty"; a
    // lamp means someone has been working here.
    const off = hide || step === 0;
    if (step === 0) col.copy(UNTOUCHED);
    else stepColor(step, col);
    lamps.setColorAt(idx, col);
    lamps.setMatrixAt(idx, off ? ZERO : m4.compose(lampAt[idx], q.identity(), tmp.setScalar(solved ? 0.7 : 1)));
    poles.setMatrixAt(idx, off ? ZERO : poleAt[idx]);
    // Untouched stations don't glow at all; started ones glow faintly; clean ones shine.
    const k = hide || step === 0 ? 0 : solved ? 0.22 : 0.22 + step * 0.03;
    glowCol.set([col.r * k, col.g * k, col.b * k], idx * 3);
    for (let p = 0; p < PIP_COUNT; p++) {
      const i = idx * PIP_COUNT + p;
      const lit = p < step && !hide && !solved;
      pips.setMatrixAt(i, lit ? pipAt[i] : ZERO);
      if (lit) pips.setColorAt(i, col);
    }
  }

  function flush() {
    for (const T of dirty) for (const ms of [T.base, ...T.mess, T.clean, T.glow].filter(Boolean)) ms.instanceMatrix.needsUpdate = true;
    dirty.clear();
    racks.flush();
    for (const m of [lamps, pips, halos, rings, shine]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    for (const m of [halos, rings, lamps, poles, pips, grime, shine]) m.instanceMatrix.needsUpdate = true;
    glowGeo.attributes.color.needsUpdate = true;
  }

  for (const s of STATIONS) setStation(s.idx, 0, 0);
  flush();

  let lastT = 0;
  const listeners = [];
  let primed = false; // the first full update (welcome) is not news
  return {
    setStation(idx, step, occupant, occColor) {
      const was = steps[idx];
      setStation(idx, step, occupant, occColor);
      if (step >= 10 && was < 10) pops.set(idx, performance.now());
      for (const fn of listeners) fn(idx, step, was, primed);
    },
    // fn(idx, step, previousStep, live): called on every station update.
    // `live` is false for the initial state from the welcome message.
    onStep(fn) {
      listeners.push(fn);
    },
    primed() {
      primed = true;
    },
    celebrate,
    celebrateAt,
    // Swap one station's instanced layers out for a live Group (-1 for none).
    setActive(idx) {
      const prev = active;
      active = idx;
      if (idx >= 0) unkeep(idx);
      for (const i of [prev, idx]) if (i >= 0) setStation(i, steps[i], occ[i], occColor[i]);
      flush();
    },
    // Leave a solved live Group standing at the station's straight pose.
    keep(idx, group) {
      unkeep(idx);
      straight[idx].decompose(group.position, group.quaternion, group.scale);
      group.updateMatrixWorld(true);
      if (!group.parent) scene.add(group);
      kept.set(idx, group);
      const touched = [idx];
      while (kept.size > KEEP_MAX) {
        const oldest = kept.keys().next().value;
        unkeep(oldest);
        touched.push(oldest);
      }
      for (const i of touched) setStation(i, steps[i], occ[i], occColor[i]);
      flush();
    },
    // Is this station drawn by a live Group (being worked, or a kept solved board)?
    isLive(idx) {
      return idx === active || kept.has(idx);
    },
    matrixOf(idx) {
      return steps[idx] >= 10 ? straight[idx] : crooked[idx];
    },
    // Where the station stands once it is clean.
    straightOf(idx) {
      return straight[idx];
    },
    // A station's public look (a solved decanting rack's colour per vial).
    setLook(idx, look) {
      if (STATIONS[idx]?.type !== 'decanting') return;
      looks[idx] = Array.isArray(look) ? look : null;
      setStation(idx, steps[idx], occ[idx], occColor[idx]);
      flush();
    },
    // The F (or G) keycap over a usable station or button (null hides it).
    setCue(pos, key = 'F') {
      for (const [k, c] of Object.entries(cues)) {
        c.visible = !!pos && k === key;
        if (c.visible) c.position.copy(pos);
      }
    },
    steps,
    occ,
    lampAt,
    update(t, camPos, keepIdx = -1) {
      const dt = Math.min(0.1, t - lastT);
      lastT = t;
      if (camPos) {
        for (let idx = 0; idx < N; idx++) {
          const L = lampAt[idx];
          const isNear = idx !== keepIdx && Math.abs(L.x - camPos.x) < NEAR_HIDE && Math.abs(L.z - camPos.z) < NEAR_HIDE && L.distanceTo(camPos) < NEAR_HIDE;
          const isFar = !isNear && Math.abs(L.x - camPos.x) + Math.abs(L.z - camPos.z) > PILOT_FAR * 1.2 && L.distanceTo(camPos) > PILOT_FAR;
          if (isNear !== near[idx] || isFar !== far[idx]) {
            near[idx] = isNear;
            far[idx] = isFar;
            beacon(idx);
            needFlush = true;
          }
        }
      }
      // Occupied halos spin and bob; freshly solved lamps pop.
      for (let idx = 0; idx < N; idx++) {
        if (!occ[idx]) continue;
        const L = lampAt[idx];
        const s = 1 + Math.sin(t * 5) * 0.08;
        m4.compose(tmp.set(L.x, L.y + 0.22 + Math.sin(t * 3) * 0.04, L.z), q.setFromAxisAngle(UP, t * 2), new THREE.Vector3(s, 1, s));
        halos.setMatrixAt(idx, m4);
        const R = ringAt[idx];
        const rs = 1 + (Math.sin(t * 3.2) * 0.5 + 0.5) * 0.25;
        rings.setMatrixAt(idx, m4.compose(R, q.identity(), tmp.set(rs, 1, rs)));
        needFlush = true;
      }
      const now = performance.now();
      for (const [idx, t0] of pops) {
        if (near[idx] || far[idx]) {
          pops.delete(idx);
          continue;
        }
        const k = (now - t0) / 700;
        const s = k >= 1 ? 0.7 : 0.7 + Math.sin(k * Math.PI) * 0.8;
        lamps.setMatrixAt(idx, m4.compose(lampAt[idx], q.identity(), tmp.setScalar(s)));
        if (k >= 1) pops.delete(idx);
        needFlush = true;
      }
      // Particles.
      let live = false;
      for (let i = 0; i < MAXP; i++) {
        if (partLife[i] <= 0) continue;
        live = true;
        partLife[i] -= dt;
        partVel[i * 3 + 1] -= 2.5 * dt;
        partPos[i * 3] += partVel[i * 3] * dt;
        partPos[i * 3 + 1] = Math.max(0.02, partPos[i * 3 + 1] + partVel[i * 3 + 1] * dt);
        partPos[i * 3 + 2] += partVel[i * 3 + 2] * dt;
        if (partLife[i] <= 0) partPos[i * 3 + 1] = -10;
      }
      if (live) partGeo.attributes.position.needsUpdate = true;
      if (needFlush) {
        flush();
        needFlush = false;
      }
    },
  };
}
