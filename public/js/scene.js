// Builds the lab room from the generated layout (shared/layout/*). Static
// furniture, walls and clutter are merged into a handful of vertex-coloured
// meshes; puzzle stations are rendered separately by stations.js.
import * as THREE from 'three';
import { ROOM, FURNITURE, BUILT, LAYOUT } from '/shared/lab-layout.js';
import { Kit, toonVC, outlineMaterial, gradientMap } from './geom.js';
import { PALETTE } from '/shared/puzzles/palette.js';
import { rng, hashString } from '/shared/rng.js';

const C = PALETTE.map((p) => p.hex);
const DIRTY = { bg: new THREE.Color('#0d1311'), hemi: 1.25 };
const CLEAN = { bg: new THREE.Color('#1d3036'), hemi: 1.9 };

export function buildLab() {
  const scene = new THREE.Scene();
  scene.background = DIRTY.bg.clone();
  scene.fog = new THREE.Fog(DIRTY.bg.clone(), 26, 90);

  const shell = []; // meshes the camera should not pass through (floor, ceiling, outer walls)
  const animated = [];
  const W = ROOM.maxX - ROOM.minX;
  const D = ROOM.maxZ - ROOM.minZ;
  const cx = (ROOM.minX + ROOM.maxX) / 2;
  const cz = (ROOM.minZ + ROOM.maxZ) / 2;
  const hub = LAYOUT.hub.rect;

  // ---- Lighting -------------------------------------------------------------
  // Plain work lights in a grid (no colour-coded wings any more), plus a warm
  // lamp over the break room.
  const hemi = new THREE.HemisphereLight(0xdff5ea, 0x2c3a33, DIRTY.hemi);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff4e0, 0.9);
  key.position.set(10, 20, 14);
  scene.add(key);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      const x = ROOM.minX + W * (0.14 + i * 0.24);
      const z = ROOM.minZ + D * (j ? 0.68 : 0.27);
      if (j && x > hub.minX - 4 && x < hub.maxX + 4) continue;
      const l = new THREE.PointLight(i % 2 ? 0xfff0d8 : 0xe6fff2, 30, 26, 1.4);
      l.position.set(x, ROOM.height - 0.8, z);
      scene.add(l);
    }
  }
  const nook = new THREE.PointLight(0xffe2b0, 28, 20, 1.4);
  nook.position.set((hub.minX + hub.maxX) / 2, ROOM.height - 1, (hub.minZ + hub.maxZ) / 2);
  scene.add(nook);

  // ---- Floor ------------------------------------------------------------------
  const floorTex = tileTexture();
  floorTex.repeat.set(W / 2, D / 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshToonMaterial({ color: '#7c8a84', map: floorTex, gradientMap }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  scene.add(floor);
  shell.push(floor);
  {
    const tex = floorTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set((hub.maxX - hub.minX) / 2, (hub.maxZ - hub.minZ) / 2);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(hub.maxX - hub.minX, hub.maxZ - hub.minZ), new THREE.MeshToonMaterial({ color: LAYOUT.hub.floor, map: tex, gradientMap }));
    f.rotation.x = -Math.PI / 2;
    f.position.set((hub.minX + hub.maxX) / 2, 0.003, (hub.minZ + hub.maxZ) / 2);
    scene.add(f);
  }

  // ---- Ceiling and outer walls -----------------------------------------------
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshToonMaterial({ color: 0x27302c, gradientMap }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(cx, ROOM.height, cz);
  scene.add(ceiling);
  shell.push(ceiling);

  const wallMat = new THREE.MeshToonMaterial({ color: 0x5d6e66, gradientMap });
  for (const [len, x, z, ry] of [
    [W, cx, ROOM.minZ, 0],
    [W, cx, ROOM.maxZ, Math.PI],
    [D, ROOM.minX, cz, Math.PI / 2],
    [D, ROOM.maxX, cz, -Math.PI / 2],
  ]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, ROOM.height), wallMat);
    wall.position.set(x, ROOM.height / 2, z);
    wall.rotation.y = ry;
    scene.add(wall);
    shell.push(wall);
  }

  // ---- Power: the big features that a chaotic fuse box switches on ------------------
  // Each feature reads its level (0..1) from here every frame. Switching on
  // sputters for a moment before it catches.
  const power = new Map();
  animated.push((t, dt) => {
    for (const P of power.values()) {
      P.time = t;
      if (P.target > P.level || (P.target === 1 && P.level < 1)) {
        const since = t - (P.t0 ?? t);
        if (P.t0 == null) P.t0 = t;
        if (since < 1.3) P.level = Math.random() < 0.25 + since * 0.5 ? 0.35 + Math.random() * 0.6 : 0.05;
        else P.level = Math.min(1, P.level + dt * 1.2);
        // It catches: one big flash (only when it happens in front of you).
        if (P.level >= 1) P.flash = 1;
      } else if (P.target < P.level) P.level = Math.max(0, P.level - dt * 1.5);
      if (P.flash > 0) P.flash = Math.max(0, P.flash - dt / 0.8);
    }
  });

  // ---- Static furniture, merged -------------------------------------------------
  const kit = new Kit();
  // Wainscot and a stripe all the way round.
  for (const [x, zz, w, d] of [
    [cx, ROOM.minZ + 0.05, W, 0.1],
    [cx, ROOM.maxZ - 0.05, W, 0.1],
    [ROOM.minX + 0.05, cz, 0.1, D],
    [ROOM.maxX - 0.05, cz, 0.1, D],
  ]) {
    kit.box(w, 1.1, d, '#46544d', { x, z: zz });
    kit.box(w + 0.02, 0.16, d + 0.02, '#8fb3a5', { x, y: 1.1, z: zz });
  }

  for (const f of FURNITURE) {
    if (f.render === false) continue;
    const b = FURN[f.type];
    if (!b) continue;
    if (f.ry && !SCENE_FURN.has(f.type)) kit.at({ x: f.x, z: f.z, ry: f.ry }, (k) => b(k, { ...f, x: 0, z: 0, ry: 0, local: true }, animated, scene, power));
    else b(kit, f, animated, scene, power);
  }
  for (const d of BUILT.decor) DECOR[d.kind]?.(kit, d, animated, scene, power);
  for (const c of BUILT.clutter) kit.at({ x: c.x, z: c.z, ry: c.ry }, (k) => JUNK[c.kind]?.(k, c, rng(c.seed)));

  const staticGeo = kit.build();
  scene.add(new THREE.Mesh(staticGeo, toonVC));
  scene.add(new THREE.Mesh(staticGeo, outlineMaterial(0.014)));

  // Loose litter: instanced per kind, each piece vanishing once the stations
  // around it are clean enough.
  const litter = buildLitter(scene);

  // Ceiling light panels (unlit).
  const panelGeo = new THREE.BoxGeometry(3, 0.06, 0.5);
  const panelPos = [];
  for (let x = ROOM.minX + 5; x < ROOM.maxX - 2; x += 7) for (let z = ROOM.minZ + 4; z < ROOM.maxZ - 2; z += 6) panelPos.push([x, z]);
  const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), panelPos.length);
  const m4 = new THREE.Matrix4();
  const PANEL_ON = new THREE.Color(0xeafff4);
  const PANEL_DEAD = new THREE.Color('#3c4441');
  const pc = new THREE.Color();
  const WHITE = new THREE.Color(1, 1, 1);
  panelPos.forEach(([x, z], i) => {
    panels.setMatrixAt(i, m4.makeTranslation(x, ROOM.height - 0.04, z));
    panels.setColorAt(i, PANEL_ON);
  });
  scene.add(panels);
  // The ceiling panels over a big feature are on its circuit: dead until its
  // fuse box is fixed, then they come on with it (and flash as it catches).
  const panelLinks = [];
  for (const P of power.values()) {
    if (P.x == null) continue;
    panelPos.forEach(([x, z], i) => {
      if (Math.hypot(x - P.x, z - P.z) < (P.reach ?? 7)) panelLinks.push({ i, P });
    });
  }
  animated.push(() => {
    if (!panelLinks.length) return;
    for (const { i, P } of panelLinks) {
      pc.copy(PANEL_DEAD).lerp(PANEL_ON, P.level);
      if (P.flash > 0) pc.lerp(WHITE, P.flash);
      panels.setColorAt(i, pc);
    }
    panels.instanceColor.needsUpdate = true;
  });

  // ---- Signs ---------------------------------------------------------------------
  const board = scoreboard(scene);
  wallArt(scene);

  // Alarm lamp on the ceiling of the hub, toggled by the shared world state.
  const alarm = alarmLamp(LAYOUT.spawn.x, LAYOUT.spawn.z - 4);
  scene.add(alarm.group);

  return {
    scene,
    shell,
    setAlarm: alarm.set,
    setOverview(on) {
      ceiling.visible = !on;
      panels.visible = !on;
      scene.fog.far = on ? 1000 : 90;
      scene.fog.near = on ? 900 : 26;
    },
    // progress: { total: 0..1, jobs: { [jobId]: { solved, count } }, crew }
    setProgress(p) {
      const k = p.total;
      scene.background.copy(DIRTY.bg).lerp(CLEAN.bg, k);
      scene.fog.color.copy(scene.background);
      hemi.intensity = DIRTY.hemi + (CLEAN.hemi - DIRTY.hemi) * k;
      board.set(p);
    },
    // steps: every station's 0..10; changed: station indices that moved (or null for all)
    setLocal(steps, changed) {
      litter.refresh(steps, changed);
    },
    // Switch a big feature (megaVat, serverTower, kiln, workLights) on or off.
    setPower(kind, on, instant = false) {
      const P = power.get(kind);
      if (!P) return;
      const target = on ? 1 : 0;
      if (P.target === target) return;
      P.target = target;
      P.t0 = null;
      if (instant) P.level = target;
    },
    powerOf: (kind) => power.get(kind)?.level ?? 0,
    update(t, dt) {
      alarm.update(dt);
      for (const fn of animated) fn(t, dt);
    },
  };
}

// Builders that add their own scene meshes; they are never rotated.
const SCENE_FURN = new Set(['kiln', 'coil', 'tank']);

// ---- Furniture builders (add to the static kit) -----------------------------

const WOOD = '#9a6a3f';
const WOOD_DARK = '#6e4a2b';
const STEEL_DARK = '#3b4552';

const FURN = {
  // A plain lab bench: steel frame, pale cabinet doors, black top, a shelf of junk under it.
  bench(k, f) {
    const r = rng(hashString(f.id ?? 'bench'));
    k.box(f.w - 0.06, 0.06, f.d, '#232a2f', { x: f.x, y: f.h - 0.06, z: f.z });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.06, f.h - 0.06, 0.06, '#9aa5b1', { x: f.x + sx * (f.w / 2 - 0.08), z: f.z + sz * (f.d / 2 - 0.08) });
    k.box(f.w - 0.2, 0.04, f.d - 0.15, '#6d7a86', { x: f.x, y: 0.18, z: f.z });
    k.box(f.w - 0.1, 0.7, 0.04, '#dfe6e1', { x: f.x, y: 0.12, z: f.z - f.d / 2 + 0.06 });
    // Stuff shoved under the bench.
    for (let i = 0; i < Math.round(f.w * 1.5); i++) {
      const x = f.x - f.w / 2 + 0.3 + r() * (f.w - 0.6);
      if (r() < 0.5) k.box(0.3 + r() * 0.2, 0.18 + r() * 0.2, 0.3, r() < 0.5 ? '#a77b45' : '#c9b48a', { x, y: 0.22, z: f.z + (r() - 0.5) * 0.2, ry: (r() - 0.5) * 0.6 });
      else k.cyl(0.07, 0.07, 0.24, C[r.int(8)], { x, y: 0.22, z: f.z + (r() - 0.5) * 0.3 }, 8);
    }
  },
  // A rolling steel cart, its own little workstation.
  cart(k, f) {
    k.box(f.w, 0.05, f.d, '#b8c2cc', { x: f.x, y: f.h - 0.05, z: f.z });
    k.box(f.w - 0.04, 0.04, f.d - 0.04, '#9aa5b1', { x: f.x, y: 0.28, z: f.z });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.box(0.04, f.h - 0.12, 0.04, '#8d99a6', { x: f.x + sx * (f.w / 2 - 0.04), y: 0.1, z: f.z + sz * (f.d / 2 - 0.04) });
      k.cyl(0.05, 0.05, 0.04, '#2c2a33', { x: f.x + sx * (f.w / 2 - 0.04), y: 0.05, z: f.z + sz * (f.d / 2 - 0.04), rx: Math.PI / 2, center: true }, 10);
    }
    k.box(0.04, 0.04, f.d - 0.1, '#3b4552', { x: f.x - f.w / 2 - 0.08, y: f.h + 0.05, z: f.z });
    k.box(0.38, 0.2, 0.32, '#c9b48a', { x: f.x + 0.3, y: 0.32, z: f.z, ry: 0.3 });
  },
  // Two shelving units back to back, overloaded.
  shelfRun(k, f) {
    const r = rng(hashString(f.id ?? 'shelfrun'));
    const L = f.w;
    for (const s of [-1, 1]) k.box(0.06, f.h, f.d, WOOD, { x: f.x + s * (L / 2 - 0.03), z: f.z });
    k.box(L, f.h, 0.04, WOOD_DARK, { x: f.x, z: f.z });
    for (let i = 0; i < 4; i++) {
      const y = 0.12 + i * 0.68;
      k.box(L, 0.05, f.d, WOOD, { x: f.x, y, z: f.z });
      for (const side of [-1, 1]) {
        for (let j = 0; j < 7; j++) {
          if (r() < 0.25) continue;
          const x = f.x - L / 2 + 0.25 + j * ((L - 0.5) / 6) + (r() - 0.5) * 0.1;
          const z = f.z + side * f.d * 0.25;
          const t = r();
          if (t < 0.4) k.cyl(0.08, 0.09, 0.18 + r() * 0.2, C[r.int(8)], { x, y: y + 0.05, z }, 10);
          else if (t < 0.7) k.box(0.22, 0.16 + r() * 0.2, 0.25, r() < 0.5 ? '#a77b45' : '#d9c08f', { x, y: y + 0.05, z, ry: (r() - 0.5) * 0.5 });
          else k.box(0.06, 0.26, 0.2, ['#3f7fbf', '#a8443a', '#3fb07a', '#ffd23f'][r.int(4)], { x, y: y + 0.05, z, rz: (r() - 0.5) * 0.5 });
        }
      }
    }
    // Something fell off.
    k.box(0.3, 0.2, 0.3, '#a77b45', { x: f.x + L / 2 + 0.3, z: f.z + f.d / 2 + 0.2, ry: 0.7, rz: 0.4 });
  },
  wall(k, f) {
    k.box(f.w, f.h, f.d, '#b2bfb8', { x: f.x, z: f.z }); // not too pale: fuse boxes hang on these
    k.box(f.w + 0.1, 0.12, f.d + 0.1, '#2c3a34', { x: f.x, y: f.h, z: f.z });
    k.box(f.w + 0.02, 0.35, f.d + 0.02, '#56655e', { x: f.x, z: f.z });
    k.box(f.w + 0.03, 0.1, f.d + 0.03, '#8fb3a5', { x: f.x, y: 1.55, z: f.z });
    k.box(f.w + 0.03, 0.04, f.d + 0.03, '#8fb3a5', { x: f.x, y: 1.75, z: f.z });
  },
  lockers(k, f) {
    const n = Math.round(f.w / 0.5);
    for (let i = 0; i < n; i++) {
      const x = f.x - f.w / 2 + 0.25 + i * 0.5;
      k.box(0.48, f.h, f.d, i % 2 ? '#3f7fbf' : '#4a8fd0', { x, z: f.z });
      k.box(0.3, 0.04, 0.02, '#1d2733', { x, y: f.h - 0.3, z: f.z - f.d / 2 });
      k.box(0.3, 0.04, 0.02, '#1d2733', { x, y: f.h - 0.36, z: f.z - f.d / 2 });
      k.box(0.03, 0.12, 0.03, '#c8d0d6', { x: x + 0.17, y: f.h * 0.5, z: f.z - f.d / 2 });
    }
    k.box(f.w * 0.5, 0.35, 0.45, '#ffd23f', { x: f.x - 0.6, y: f.h, z: f.z, ry: 0.1 }); // a box someone left on top
  },
  waterCooler(k, f) {
    k.box(0.4, 0.95, 0.4, '#e8eef0', { x: f.x, z: f.z });
    k.cyl(0.17, 0.17, 0.4, '#7fd4ff', { x: f.x, y: 0.95, z: f.z }, 14);
    k.box(0.06, 0.06, 0.06, '#3f7fbf', { x: f.x - 0.21, y: 0.75, z: f.z });
  },
  mopBucket(k, f) {
    k.cyl(0.24, 0.2, 0.34, '#ffd23f', { x: f.x, z: f.z }, 14);
    k.cyl(0.22, 0.22, 0.02, '#6fae9a', { x: f.x, y: 0.3, z: f.z }, 14);
    k.box(0.03, 1.4, 0.03, '#9a6a3f', { x: f.x + 0.05, y: 0.2, z: f.z, rz: 0.25 });
    k.box(0.3, 0.12, 0.12, '#e8e2cf', { x: f.x - 0.02, y: 0.28, z: f.z });
  },
  noticeboard(k, f) {
    k.box(0.04, 1.2, 2.4, '#9a6a3f', { x: f.x, y: 1.1, z: f.z });
    k.box(0.05, 1.08, 2.28, '#c9a26b', { x: f.x - 0.01, y: 1.16, z: f.z });
    const papers = ['#f4efe2', '#ffd23f', '#ff9f43', '#bfe6ff', '#f4efe2', '#c9f2c9'];
    papers.forEach((c, i) => k.box(0.06, 0.34, 0.26, c, { x: f.x - 0.02, y: 1.3 + (i % 2) * 0.42, z: f.z - 0.85 + Math.floor(i / 2) * 0.62, rx: (i % 3) * 0.06 - 0.06 }));
  },
  rug(k, f) {
    k.box(f.w, 0.012, f.d, '#7a3b4a', { x: f.x, z: f.z });
    k.box(f.w - 0.4, 0.016, f.d - 0.4, '#a8505f', { x: f.x, z: f.z });
    k.box(f.w - 0.8, 0.02, f.d - 0.8, '#7a3b4a', { x: f.x, z: f.z });
  },
  kiln(k, f, animated, scene, power) {
    const P = powerSlot(power, 'kiln', f.x, f.z, 6.5);
    const y = 3.2;
    k.cyl(0.5, 1.6, 1.0, '#5d6f86', { x: f.x, y, z: f.z }, 20);
    k.cyl(1.62, 1.62, 0.12, '#3b4552', { x: f.x, y, z: f.z }, 20);
    k.cyl(0.35, 0.45, ROOM.height - y - 1.0, '#4b5b70', { x: f.x, y: y + 1.0, z: f.z }, 14);
    // Heating elements under the rim: cold steel, or glowing orange once powered.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.07, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2320 }));
    ring.position.set(f.x, y + 0.02, f.z);
    scene.add(ring);
    // Glowing underside.
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb35a }));
    glow.position.set(f.x, y - 0.005, f.z);
    scene.add(glow);
    // A column of heat falling from it to the tables below.
    const coneH = y - 0.1;
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(1.45, 2.3, coneH, 32, 1, true).translate(0, -coneH / 2, 0),
      new THREE.MeshBasicMaterial({ map: coneTexture(), color: 0xff9a3c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    cone.position.set(f.x, y - 0.01, f.z);
    cone.renderOrder = 2;
    scene.add(cone);
    const floor = additiveDisc(6, 0xff9a3c);
    floor.position.set(f.x, 0.028, f.z);
    scene.add(floor);
    const light = new THREE.PointLight(0xff9a3c, 30, 12, 1.5);
    light.position.set(f.x, y - 0.6, f.z);
    scene.add(light);
    powerFlash(scene, animated, P, f.x, y - 0.3, f.z, 0xffb35a, 6);
    // A heating coil wound round the hood: says "heat" from the side, cold
    // grey until powered, glowing with the ring after.
    const coil = [];
    for (let k2 = 0; k2 <= 120; k2++) {
      const u = k2 / 120;
      const yy = y + 0.1 + u * 0.78;
      const r = 1.6 - 1.1 * (yy - y) + 0.05;
      const a = u * Math.PI * 2 * 3.5;
      coil.push(new THREE.Vector3(f.x + Math.cos(a) * r, yy, f.z + Math.sin(a) * r));
    }
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 240, 0.04, 6, false), ring.material));
    // Embers rising toward it from the tables once it is hot.
    const EMB = 36;
    const embPos = new Float32Array(EMB * 3);
    const embGeo = new THREE.BufferGeometry();
    embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
    const embers = new THREE.Points(embGeo, new THREE.PointsMaterial({ map: poolTexture(), color: 0xffa040, size: 0.12, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    embers.frustumCulled = false;
    scene.add(embers);
    const cold = new THREE.Color('#1d1a19');
    const hot = new THREE.Color();
    const ringCold = new THREE.Color('#2a2320');
    const ringHot = new THREE.Color('#ffb24a');
    animated.push((t) => {
      const L = P.level;
      const fl = 0.85 + Math.sin(t * 7) * 0.08 + Math.sin(t * 13.3) * 0.05;
      light.intensity = 30 * fl * L * (1 + 2.5 * (P.flash ?? 0));
      hot.setRGB(1, 0.62 + fl * 0.1, 0.3);
      glow.material.color.copy(cold).lerp(hot, L);
      ring.material.color.copy(ringCold).lerp(ringHot, L * (0.85 + 0.15 * fl));
      cone.material.opacity = 0.16 * L * fl;
      floor.material.opacity = 0.3 * L;
      cone.visible = floor.visible = L > 0.01;
      embers.visible = L > 0.3;
      if (embers.visible) {
        embers.material.opacity = L;
        for (let e = 0; e < EMB; e++) {
          const ph = (t * (0.18 + (e % 5) * 0.03) + e * 0.618) % 1;
          const a = e * 2.39996 + ph * 1.5;
          const r = 0.3 + ((e * 37) % 11) / 11 * 1.1;
          embPos.set([f.x + Math.cos(a) * r, 1.0 + ph * (y - 1.1), f.z + Math.sin(a) * r], e * 3);
        }
        embGeo.attributes.position.needsUpdate = true;
      }
    });
  },
  island(k, f) {
    // Cabinet base with doors, black epoxy top.
    k.box(f.w - 0.1, f.h - 0.06, f.d - 0.12, '#dfe6e1', { x: f.x, z: f.z });
    k.box(f.w, 0.06, f.d, '#232a2f', { x: f.x, y: f.h - 0.06, z: f.z });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const dx = -f.w / 2 + 0.5 + i * ((f.w - 1) / 3);
        k.box(0.06, 0.04, 0.02, STEEL_DARK, { x: f.x + dx, y: f.h - 0.25, z: f.z + side * (f.d / 2 - 0.05) });
      }
    }
    k.box(f.w - 0.06, 0.08, f.d - 0.06, '#29323a', { x: f.x, z: f.z });
    // Overhead shelf on posts down the spine of the island.
    for (const sx of [-1, 1]) k.box(0.05, 0.9, 0.05, '#9aa5b1', { x: f.x + sx * (f.w / 2 - 0.15), y: f.h, z: f.z });
    k.box(f.w - 0.2, 0.04, 0.32, '#c9d4ce', { x: f.x, y: f.h + 0.86, z: f.z });
    const r = rng(hashString(f.id ?? `${f.x},${f.z}`));
    for (let i = 0; i < 6; i++) {
      const x = f.x - f.w / 2 + 0.4 + r() * (f.w - 0.8);
      const h = 0.12 + r() * 0.14;
      k.cyl(0.06, 0.07, h, i % 2 ? '#e8f4f8' : C[r.int(8)], { x, y: f.h + 0.9, z: f.z + (r() - 0.5) * 0.15 }, 8);
    }
  },
  pedestal(k, f) {
    k.box(f.w, f.h, f.d, STEEL_DARK, { x: f.x, z: f.z });
    k.box(f.w + 0.1, 0.05, f.d + 0.1, '#ffd23f', { x: f.x, y: f.h - 0.05, z: f.z });
    k.cyl(0.18, 0.2, 0.1, '#ff2020', { x: f.x, y: f.h, z: f.z }, 16);
  },
  crate(k, f) {
    k.box(f.w, f.h, f.d, '#a77b45', { x: f.x, z: f.z });
    k.box(f.w + 0.02, 0.08, f.d + 0.02, '#7a5630', { x: f.x, y: f.h * 0.15, z: f.z });
    k.box(f.w + 0.02, 0.08, f.d + 0.02, '#7a5630', { x: f.x, y: f.h * 0.8, z: f.z });
  },
  shelf(k, f) {
    const long = f.w > f.d;
    const len = long ? f.w : f.d;
    const depth = long ? f.d : f.w;
    const back = f.z > 0 ? 1 : -1;
    k.box(len, f.h, 0.05, WOOD, { x: f.x, z: f.z + back * (depth / 2 - 0.025) });
    for (const s of [-1, 1]) k.box(0.06, f.h, depth, WOOD, { x: f.x + s * (len / 2 - 0.03), z: f.z });
    for (let i = 0; i < 4; i++) {
      const y = 0.15 + i * 0.75;
      k.box(len, 0.05, depth, WOOD, { x: f.x, y, z: f.z });
      for (let j = 0; j < 5; j++) {
        if ((i * 5 + j) % 3 === 0) continue;
        const jx = -len / 2 + 0.35 + j * ((len - 0.7) / 4);
        const h = 0.2 + ((i + j) % 3) * 0.08;
        k.cyl(0.11, 0.11, h, C[(i + j) % 8], { x: f.x + jx, y: y + 0.05, z: f.z }, 10);
      }
    }
  },
  couch(k, f) {
    k.box(f.w, 0.42, f.d, '#a8443a', { x: f.x, z: f.z });
    k.box(f.w, 0.5, 0.25, '#b9544a', { x: f.x, y: 0.42, z: f.z + f.d / 2 - 0.125 });
    for (const s of [-1, 1]) k.box(0.22, 0.62, f.d, '#9a3c33', { x: f.x + s * (f.w / 2 - 0.11), z: f.z });
    k.box(f.w * 0.3, 0.12, 0.5, '#e6c35a', { x: f.x - 0.5, y: 0.42, z: f.z - 0.05, ry: 0.2 });
  },
  coffeeTable(k, f) {
    k.box(f.w, 0.05, f.d, WOOD, { x: f.x, y: f.h - 0.05, z: f.z });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.05, f.h - 0.05, 0.05, '#6e4a2b', { x: f.x + sx * (f.w / 2 - 0.08), z: f.z + sz * (f.d / 2 - 0.08) });
    k.cyl(0.05, 0.045, 0.1, '#ffffff', { x: f.x - 0.3, y: f.h, z: f.z }, 10);
    k.cyl(0.05, 0.045, 0.1, '#ff9f43', { x: f.x + 0.2, y: f.h, z: f.z + 0.1 }, 10);
    k.box(0.35, 0.04, 0.25, '#ffd23f', { x: f.x + 0.4, y: f.h, z: f.z - 0.1, ry: 0.4 });
  },
  vending(k, f) {
    k.box(f.w, f.h, f.d, '#2a7bd4', { x: f.x, z: f.z });
    k.box(0.02, f.h * 0.6, f.d * 0.7, '#bfe6ff', { x: f.x - f.w / 2, y: f.h * 0.3, z: f.z - 0.05 });
    k.box(0.03, 0.2, 0.2, '#ffd23f', { x: f.x - f.w / 2, y: f.h * 0.55, z: f.z + 0.35 });
  },
  coil(k, f, animated, scene) {
    k.cyl(0.8, 0.8, 0.4, STEEL_DARK, { x: f.x, z: f.z }, 16);
    k.cyl(0.25, 0.35, 2.6, '#8a9399', { x: f.x, y: 0.4, z: f.z }, 12);
    k.torus(0.55, 0.15, '#8a9399', { x: f.x, y: 3.1, z: f.z, rx: Math.PI / 2 }, Math.PI * 2, 20);
    const orbMat = new THREE.MeshStandardMaterial({ color: 0xd9c2ff, emissive: 0x9b5bff, emissiveIntensity: 1.5 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), orbMat);
    orb.position.set(f.x, 3.4, f.z);
    scene.add(orb);
    animated.push((t) => {
      orbMat.emissiveIntensity = 1.2 + Math.sin(t * 13) * 0.4 + (Math.random() < 0.04 ? 2 : 0);
    });
  },
  tank(k, f, animated, scene) {
    const r = Math.min(f.w, f.d) / 2;
    k.cyl(r, r, 0.3, STEEL_DARK, { x: f.x, z: f.z }, 16);
    k.cyl(r, r, 0.2, STEEL_DARK, { x: f.x, y: f.h - 0.2, z: f.z }, 16);
    const fluid = new THREE.MeshStandardMaterial({ color: 0x39ff14, emissive: 0x1a8a0a, transparent: true, opacity: 0.45 });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 0.92, f.h - 0.5, 16), fluid);
    tank.position.set(f.x, f.h / 2, f.z);
    scene.add(tank);
    const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), new THREE.MeshToonMaterial({ color: 0xc9a3a3, gradientMap }));
    scene.add(blob);
    animated.push((t) => {
      blob.position.set(f.x, f.h / 2 + Math.sin(t * 0.8) * 0.2, f.z);
      blob.rotation.y = t * 0.3;
    });
  },
};

function powerSlot(power, kind, x, z, reach) {
  if (!power.has(kind)) power.set(kind, { level: 0, target: 0, t0: null, flash: 0, x, z, reach });
  return power.get(kind);
}

// The moment a feature catches: a burst of light in its colour.
function powerFlash(scene, animated, P, x, y, z, color, size) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.position.set(x, y, z);
  s.visible = false;
  scene.add(s);
  animated.push(() => {
    const f = P.flash ?? 0;
    s.visible = f > 0.01;
    s.material.opacity = Math.min(1, f * 1.2);
    s.scale.setScalar(size * (1.6 - 0.6 * f));
  });
}

let poolTex = null;
function poolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  return poolTex;
}
// A soft additive pool of light lying on the floor.
function additiveDisc(size, color) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: poolTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  m.renderOrder = -1;
  return m;
}

const DECOR = {
  // A bank of big industrial work lights on a truss under the ceiling. Dark
  // until its fuse box is fixed; then the lamps burn, cones of light fall to
  // the floor and one real light fills the area.
  workLights(k, d, animated, scene, power) {
    const P = powerSlot(power, 'workLights', d.x, d.z, 7);
    const yb = ROOM.height - 0.85;
    const cols = [-d.w / 3, 0, d.w / 3];
    const rows = [-d.d / 4, d.d / 4];
    for (const rz of rows) {
      k.box(d.w + 0.6, 0.12, 0.12, '#3b4552', { x: d.x, y: yb, z: d.z + rz });
      k.box(d.w + 0.6, 0.04, 0.04, '#ffc61a', { x: d.x, y: yb + 0.12, z: d.z + rz });
      for (const sx of [-0.5, 0.5]) k.box(0.05, ROOM.height - yb - 0.12, 0.05, '#5d6f86', { x: d.x + sx * d.w, y: yb + 0.12, z: d.z + rz });
    }
    k.box(0.1, 0.1, d.d / 2 + 0.2, '#3b4552', { x: d.x, y: yb + 0.02, z: d.z });
    const bulbs = [];
    for (const cx of cols) {
      for (const rz of rows) {
        const x = d.x + cx;
        const z = d.z + rz;
        k.cyl(0.08, 0.5, 0.4, '#4b5b70', { x, y: yb - 0.42, z }, 16);
        k.cyl(0.03, 0.03, 0.06, '#2c3036', { x, y: yb - 0.04, z }, 8);
        k.torus(0.5, 0.025, '#2c3036', { x, y: yb - 0.42, z, rx: Math.PI / 2 }, Math.PI * 2, 20);
        bulbs.push([x, z]);
      }
    }
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0x2a2a26 });
    const bulbGeo = new THREE.CircleGeometry(0.46, 20).rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({ map: coneTexture(), color: 0xfff1c9, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const coneH = yb - 0.42;
    const coneGeo = new THREE.CylinderGeometry(0.48, 1.7, coneH, 24, 1, true).translate(0, -coneH / 2, 0);
    const cones = [];
    for (const [x, z] of bulbs) {
      const b = new THREE.Mesh(bulbGeo, bulbMat);
      b.position.set(x, yb - 0.425, z);
      scene.add(b);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(x, yb - 0.42, z);
      cone.renderOrder = 2;
      scene.add(cone);
      cones.push(cone);
    }
    const pool = additiveDisc(1, 0xfff1c9);
    pool.scale.set(d.w + 4, 1, d.d + 4);
    pool.position.set(d.x, 0.025, d.z);
    scene.add(pool);
    // Modest: the cones and the floor pool carry the look, a hot light would bleach the area.
    const light = new THREE.PointLight(0xfff1d6, 0, 11, 1.6);
    light.position.set(d.x, yb - 1.2, d.z);
    scene.add(light);
    const dark = new THREE.Color('#2a2a26');
    const lit = new THREE.Color('#fffbe8');
    powerFlash(scene, animated, P, d.x, yb - 0.6, d.z, 0xfff1c9, 9);
    animated.push(() => {
      const L = P.level;
      bulbMat.color.copy(dark).lerp(lit, L);
      coneMat.opacity = 0.12 * L;
      pool.material.opacity = 0.3 * L;
      light.intensity = 16 * L * (1 + 2 * (P.flash ?? 0));
      const vis = L > 0.01;
      pool.visible = vis;
      for (const c of cones) c.visible = vis;
    });
  },
  megaVat(k, d, animated, scene, power) {
    const P = powerSlot(power, 'megaVat', d.x, d.z, 7);
    const R = 1.4;
    k.cyl(R + 0.1, R + 0.1, 0.3, '#3b4552', { x: d.x, z: d.z }, 24);
    k.cyl(R, R, 2.4, '#8d99a6', { x: d.x, y: 0.3, z: d.z }, 24);
    for (const y of [0.8, 1.6, 2.4]) k.torus(R + 0.02, 0.05, '#5d6f86', { x: d.x, y, z: d.z, rx: Math.PI / 2 }, Math.PI * 2, 32);
    k.cyl(R + 0.08, R + 0.08, 0.1, '#5d6f86', { x: d.x, y: 2.7, z: d.z }, 24);
    k.box(0.5, 0.4, 0.05, '#ffd23f', { x: d.x, y: 1.1, z: d.z + R + 0.01 });
    k.box(0.36, 0.06, 0.052, '#16211d', { x: d.x, y: 1.25, z: d.z + R + 0.01 });
    // Pipes up to the ceiling and a ladder.
    for (const [px, pz] of [
      [0.6, 0.4],
      [-0.5, -0.5],
    ]) k.cyl(0.12, 0.12, ROOM.height - 2.7, '#7f8d9c', { x: d.x + px, y: 2.7, z: d.z + pz }, 10);
    for (const sx of [-0.25, 0.25]) k.box(0.05, 2.8, 0.05, '#ffd23f', { x: d.x + R + 0.12, z: d.z + sx });
    for (let i = 0; i < 9; i++) k.box(0.05, 0.04, 0.5, '#ffd23f', { x: d.x + R + 0.12, y: 0.3 + i * 0.3, z: d.z });
    k.disc(2.2, '#3f7a3a', { x: d.x - 0.6, y: 0.009, z: d.z + 1.2, sx: 1.3 });
    // Bubbling surface.
    const goo = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7cff6b }));
    goo.position.set(d.x, 2.66, d.z);
    scene.add(goo);
    const bubbles = [];
    const bMat = new THREE.MeshBasicMaterial({ color: 0xb8ff9e });
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12 + (i % 3) * 0.05, 10, 8), bMat);
      scene.add(b);
      bubbles.push({ b, a: i * 0.9, r: 0.3 + (i % 3) * 0.35, ph: i * 0.37 });
    }
    const light = new THREE.PointLight(0x7cff6b, 0, 9, 1.4);
    light.position.set(d.x, 3.3, d.z);
    scene.add(light);
    // Powered: bright goo, bubbles, a green glow over the rim and on the floor.
    const halo = additiveDisc(7.5, 0x7cff6b);
    halo.position.set(d.x, 0.03, d.z);
    scene.add(halo);
    // The rim and the pipe bands glow with the goo.
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x1e2a1c });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.06, 0.06, 8, 40).rotateX(Math.PI / 2), glowMat);
    rim.position.set(d.x, 2.78, d.z);
    scene.add(rim);
    for (const [px, pz] of [
      [0.6, 0.4],
      [-0.5, -0.5],
    ]) {
      for (const y of [3.3, 4.1]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.14, 12), glowMat);
        band.position.set(d.x + px, y, d.z + pz);
        scene.add(band);
      }
    }
    powerFlash(scene, animated, P, d.x, 3.0, d.z, 0x7cff6b, 7);
    const dead = new THREE.Color('#151a13');
    const live = new THREE.Color('#7cff6b');
    animated.push((t) => {
      const L = P.level;
      goo.material.color.copy(dead).lerp(live, L);
      glowMat.color.set(0x1e2a1c).lerp(live, L * (0.85 + 0.15 * Math.sin(t * 3)));
      light.intensity = 10 * L * (0.9 + 0.1 * Math.sin(t * 3)) * (1 + 2.5 * (P.flash ?? 0));
      halo.material.opacity = 0.55 * L;
      halo.visible = L > 0.01;
      for (const o of bubbles) {
        const k = (t * 0.6 + o.ph) % 1;
        o.b.visible = L > 0.3;
        o.b.position.set(d.x + Math.cos(o.a) * o.r, 2.62 + k * 0.5, d.z + Math.sin(o.a) * o.r);
        o.b.scale.setScalar((k < 0.85 ? 0.5 + k : (1 - k) * 9) * L);
      }
    });
  },
  serverTower(k, d, animated, scene, power) {
    const P = powerSlot(power, 'serverTower', d.x, d.z, 7);
    const H = 3.8;
    k.box(1.8, H, 1.8, '#2f3a48', { x: d.x, z: d.z });
    k.box(1.9, 0.12, 1.9, '#5d6f86', { x: d.x, y: H, z: d.z });
    k.box(1.86, 0.2, 1.86, '#ff9f43', { x: d.x, y: H - 0.5, z: d.z });
    // Cable trunks into the ceiling.
    for (const [px, pz, c] of [
      [-0.5, -0.5, '#ff5d73'],
      [0.5, -0.5, '#ffd23f'],
      [0, 0.5, '#4fa8ff'],
    ]) k.cyl(0.1, 0.1, ROOM.height - H, c, { x: d.x + px, y: H, z: d.z + pz }, 10);
    // Blinking light panels on all four faces.
    const lights = [];
    const dots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.17, 0.11, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff }), 4 * 6 * 8);
    let n = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let f = 0; f < 4; f++) {
      const ry = (f * Math.PI) / 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 8; j++) {
          const lx = -0.6 + i * 0.24;
          const ly = 0.5 + j * 0.32;
          const p = new THREE.Vector3(lx, ly, 0.91).applyQuaternion(q).add(new THREE.Vector3(d.x, 0, d.z));
          m.compose(p, q, new THREE.Vector3(1, 1, 1));
          dots.setMatrixAt(n, m);
          lights.push(n);
          n++;
        }
      }
    }
    scene.add(dots);
    const cols = ['#5be37a', '#5be37a', '#ffc93c', '#4fa8ff', '#1d2733'].map((c) => new THREE.Color(c));
    const dark = new THREE.Color('#07090b');
    const standby = new THREE.Color('#7a1d18');
    const c = new THREE.Color();
    // Powered: the panels blink, a cold glow rings the floor and the top band.
    const halo = additiveDisc(7.5, 0x4fa8ff);
    halo.position.set(d.x, 0.03, d.z);
    scene.add(halo);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.3, 1.92), new THREE.MeshBasicMaterial({ color: 0x4fa8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    crown.position.set(d.x, H - 0.4, d.z);
    scene.add(crown);
    // A scanner bar sweeping up and down all four faces.
    const scan = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.09, 1.95), new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(scan);
    powerFlash(scene, animated, P, d.x, H * 0.6, d.z, 0x4fa8ff, 7);
    let last = -1;
    animated.push((t) => {
      const L = P.level;
      halo.material.opacity = 0.65 * L;
      halo.visible = crown.visible = scan.visible = L > 0.01;
      crown.material.opacity = 0.9 * L;
      scan.position.set(d.x, 0.35 + (0.5 + 0.5 * Math.sin(t * 1.3)) * (H - 1.0), d.z);
      scan.material.opacity = 0.75 * L;
      const tick = Math.floor(t * 6);
      if (tick === last && L === P.drawn) return;
      last = tick;
      P.drawn = L;
      for (const i of lights) {
        const h = Math.floor(Math.abs(Math.sin(i * 12.9898 + tick * 0.37) * 43758.5453));
        // Unpowered: dark, with a few red standby lights breathing.
        c.copy(i % 17 === 0 && Math.sin(t * 2 + i) > 0 ? standby : dark).lerp(cols[h % cols.length], L);
        dots.setColorAt(i, c);
      }
      dots.instanceColor.needsUpdate = true;
    });
  },
  vat(k, d) {
    k.cyl(0.75, 0.7, 1.1, '#8d99a6', { x: d.x, z: d.z }, 18);
    k.cyl(0.78, 0.78, 0.08, '#5d6f86', { x: d.x, y: 1.1, z: d.z }, 18);
    k.cyl(0.68, 0.68, 0.02, '#7cff6b', { x: d.x, y: 1.16, z: d.z }, 18);
    k.box(0.1, 0.9, 0.1, '#3b4552', { x: d.x + 0.8, z: d.z });
    k.disc(1.1, '#3f7a3a', { x: d.x + 0.5, y: 0.007, z: d.z + 0.6, sx: 1.3 });
  },
  cableReel(k, d) {
    k.cyl(0.6, 0.6, 0.08, '#a77b45', { x: d.x, z: d.z - 0.35, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
    k.cyl(0.6, 0.6, 0.08, '#a77b45', { x: d.x, z: d.z + 0.35, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
    k.cyl(0.45, 0.45, 0.62, '#ff9f43', { x: d.x, z: d.z, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
  },
  glassBin(k, d) {
    k.cyl(0.3, 0.26, 0.85, '#3fb07a', { x: d.x, z: d.z }, 14);
    k.cyl(0.32, 0.32, 0.05, '#2b7d56', { x: d.x, y: 0.85, z: d.z }, 14);
    k.box(0.3, 0.12, 0.01, '#f4efe2', { x: d.x, y: 0.5, z: d.z + 0.29 });
  },
};


// ---- Solid junk (collides). Built around the origin; the caller places it. ----
const JUNK = {
  barrel(k, c, r) {
    const col = ['#e0503a', '#ffd23f', '#3f7fbf', '#3fb07a'][r.int(4)];
    if (r() < 0.25) {
      // Knocked over.
      k.cyl(0.3, 0.3, 0.9, col, { y: 0.3, rz: Math.PI / 2, center: true }, 14);
      k.cyl(0.31, 0.31, 0.05, '#3b4552', { x: 0.25, y: 0.3, rz: Math.PI / 2, center: true }, 14);
      k.disc(0.6, col, { x: 0.7, y: 0.006, z: 0.2, sx: 1.4 }, 14);
      return;
    }
    k.cyl(0.32, 0.32, 0.92, col, {}, 14);
    k.cyl(0.33, 0.33, 0.05, '#3b4552', { y: 0.28 }, 14);
    k.cyl(0.33, 0.33, 0.05, '#3b4552', { y: 0.68 }, 14);
    k.cyl(0.29, 0.29, 0.02, '#3b4552', { y: 0.92 }, 14);
    if (r() < 0.5) k.box(0.2, 0.2, 0.01, '#ffd23f', { y: 0.45, z: 0.32 });
  },
  drum(k, c, r) {
    k.cyl(0.29, 0.29, 0.88, r() < 0.5 ? '#2f6f4f' : '#5d6f86', {}, 14);
    k.cyl(0.3, 0.3, 0.04, '#2c3a34', { y: 0.86 }, 14);
    k.box(0.3, 0.3, 0.01, '#ffd23f', { y: 0.35, z: 0.29 });
    k.box(0.12, 0.12, 0.012, '#16211d', { y: 0.44, z: 0.291, rz: Math.PI / 4 });
  },
  crate(k, c, r) {
    crateBox(k, 0.8, 0.78, 0.8, 0, r);
  },
  crateStack(k, c, r) {
    crateBox(k, 0.85, 0.78, 0.85, 0, r);
    k.at({ y: 0.78, ry: (r() - 0.5) * 0.5, x: (r() - 0.5) * 0.1 }, (kk) => crateBox(kk, 0.7, 0.66, 0.7, 0, r));
  },
  boxPile(k, c, r) {
    const tan = ['#c9a26b', '#d9b98a', '#b88f5a'];
    k.box(0.6, 0.45, 0.5, tan[0], { x: -0.2, z: 0.1, ry: 0.2 });
    k.box(0.5, 0.4, 0.45, tan[1], { x: 0.28, z: -0.15, ry: -0.3 });
    k.box(0.45, 0.3, 0.4, tan[2], { x: -0.1, y: 0.45, z: 0.05, ry: 0.6 });
    k.box(0.5, 0.02, 0.06, '#e8e2cf', { x: -0.2, y: 0.45, z: 0.1, ry: 0.2 });
    if (r() < 0.6) k.box(0.4, 0.06, 0.3, '#f4efe2', { x: 0.35, y: 0.4, z: -0.15, ry: 0.5 });
  },
  trolley(k, c, r) {
    k.box(1.0, 0.04, 0.55, '#3f7fbf', { y: 0.32 });
    k.box(1.0, 0.04, 0.55, '#3f7fbf', { y: 0.82 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.box(0.03, 0.75, 0.03, '#8d99a6', { x: sx * 0.47, y: 0.1, z: sz * 0.25 });
      k.cyl(0.05, 0.05, 0.04, '#2c2a33', { x: sx * 0.47, y: 0.05, z: sz * 0.25, rx: Math.PI / 2, center: true }, 10);
    }
    for (let i = 0; i < 4; i++) k.cyl(0.05, 0.05, 0.18, i % 2 ? '#e8f4f8' : C[r.int(8)], { x: -0.35 + i * 0.22, y: 0.86, z: (r() - 0.5) * 0.3 }, 8);
    k.box(0.5, 0.25, 0.4, '#a77b45', { x: 0.1, y: 0.36, ry: 0.2 });
  },
  spool(k, c, r) {
    k.cyl(0.46, 0.46, 0.06, '#a77b45', {}, 16);
    k.cyl(0.32, 0.32, 0.42, C[r.int(8)], { y: 0.06 }, 16);
    k.cyl(0.46, 0.46, 0.06, '#a77b45', { y: 0.48 }, 16);
  },
  glassBin(k, c) {
    DECOR.glassBin(k, { x: 0, z: 0 });
  },
  vat(k, c, r) {
    k.cyl(0.7, 0.66, 1.1, '#8d99a6', {}, 18);
    k.cyl(0.73, 0.73, 0.08, '#5d6f86', { y: 1.1 }, 18);
    k.cyl(0.64, 0.64, 0.02, ['#7cff6b', '#c06cff', '#ffb35a'][r.int(3)], { y: 1.16 }, 18);
    k.box(0.1, 0.9, 0.1, '#3b4552', { x: 0.75 });
    k.disc(1.0, '#3f7a3a', { x: 0.4, y: 0.007, z: 0.6, sx: 1.3 });
  },
  cableReel(k, c, r) {
    k.cyl(0.55, 0.55, 0.08, '#a77b45', { z: -0.33, rx: Math.PI / 2, center: true, y: 0.55 }, 18);
    k.cyl(0.55, 0.55, 0.08, '#a77b45', { z: 0.33, rx: Math.PI / 2, center: true, y: 0.55 }, 18);
    k.cyl(0.42, 0.42, 0.6, r() < 0.5 ? '#ff9f43' : '#4fa8ff', { rx: Math.PI / 2, center: true, y: 0.55 }, 18);
  },
  toppledShelf(k, c, r) {
    // A shelving unit lying on its back, contents everywhere.
    k.box(2.1, 0.05, 0.5, WOOD, { y: 0.0 });
    for (const sx of [-1, 1]) k.box(0.05, 0.45, 0.5, WOOD, { x: sx * 1.03 });
    for (let i = 0; i < 3; i++) k.box(0.04, 0.4, 0.5, WOOD, { x: -0.5 + i * 0.5 });
    for (let i = 0; i < 6; i++) k.cyl(0.07, 0.07, 0.2, C[r.int(8)], { x: -1.2 + r() * 2.4, y: 0.07, z: 0.35 + r() * 0.4, rz: Math.PI / 2, ry: r() * 3, center: true }, 8);
  },
  pallet(k, c, r) {
    for (let i = 0; i < 5; i++) k.box(0.18, 0.03, 0.95, WOOD, { x: -0.48 + i * 0.24, y: 0.12 });
    for (const z of [-0.4, 0, 0.4]) k.box(1.15, 0.1, 0.12, WOOD_DARK, { z, y: 0.02 });
    if (r() < 0.6) k.box(0.7, 0.35, 0.6, '#c9a26b', { y: 0.15, ry: 0.3 });
  },
  stool(k, c, r) {
    k.cyl(0.2, 0.2, 0.05, '#3b4552', { y: 0.58 }, 14);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      k.box(0.03, 0.6, 0.03, '#8d99a6', { x: Math.cos(a) * 0.15, z: Math.sin(a) * 0.15, rx: Math.sin(a) * 0.15, rz: -Math.cos(a) * 0.15 });
    }
  },
};

function crateBox(k, w, h, d, y, r) {
  k.box(w, h, d, '#a77b45', { y });
  k.box(w + 0.02, 0.07, d + 0.02, '#7a5630', { y: y + h * 0.15 });
  k.box(w + 0.02, 0.07, d + 0.02, '#7a5630', { y: y + h * 0.78 });
  if (r() < 0.4) k.box(w * 0.4, h * 0.3, 0.01, '#f4efe2', { y: y + h * 0.35, z: d / 2 + 0.005 });
}

// ---- Loose litter (walk-through), instanced, fading with the stations near it ----
const LITTER = {
  puddle: { tint: true, build: (k) => k.disc(0.55, '#ffffff', { y: 0.006, sx: 1.4 }, 18).disc(0.18, '#ffffff', { x: 0.7, y: 0.007, z: 0.25 }, 10) },
  cableHeap: {
    outline: true,
    build: (k) => {
      for (let i = 0; i < 4; i++) k.torus(0.24 + i * 0.05, 0.02, C[(i * 3) % 8], { x: i * 0.05, y: 0.02 + i * 0.012, rx: Math.PI / 2 + (i - 1.5) * 0.15, ry: i }, Math.PI * 2, 16);
    },
  },
  bucket: {
    outline: true,
    build: (k) => {
      k.cyl(0.18, 0.15, 0.3, '#f2c94c', { y: 0.18, rz: Math.PI / 2, center: true }, 12);
      k.disc(0.4, '#9fd3c7', { x: 0.45, y: 0.006, sx: 1.5 }, 12);
    },
  },
  paper: {
    build: (k) => {
      const r = rng(9);
      for (let i = 0; i < 6; i++) k.box(0.21, 0.004, 0.29, i % 3 ? '#f4efe2' : '#e8e2cf', { x: (r() - 0.5) * 0.8, y: 0.004 + i * 0.001, z: (r() - 0.5) * 0.6, ry: r() * 3 });
      k.box(0.1, 0.004, 0.02, '#3f7fbf', { x: 0.1, y: 0.012, z: 0.05, ry: 0.4 });
    },
  },
  stool: {
    outline: true,
    build: (k) => {
      k.cyl(0.2, 0.2, 0.05, '#3b4552', { y: 0.2, rz: Math.PI / 2, center: true }, 14);
      for (let i = 0; i < 3; i++) k.box(0.6, 0.03, 0.03, '#8d99a6', { x: 0.32, y: 0.2 + Math.cos(i * 2.1) * 0.12, z: Math.sin(i * 2.1) * 0.12 });
    },
  },
  glassBits: {
    build: (k) => {
      const r = rng(4);
      for (let i = 0; i < 9; i++) k.shard([[0, 0], [0.06 + r() * 0.06, 0.02], [0.02, 0.06 + r() * 0.05]], 0.008, i % 3 ? '#bfe9ff' : '#ffffff', { x: (r() - 0.5) * 0.7, y: 0.004, z: (r() - 0.5) * 0.6, ry: r() * 6 });
    },
  },
  rag: { tint: true, build: (k) => k.box(0.35, 0.03, 0.28, '#ffffff', { y: 0.005, ry: 0.3, rz: 0.05 }).box(0.2, 0.04, 0.2, '#ffffff', { x: 0.12, y: 0.01, z: 0.08, ry: 1 }) },
  cone: {
    outline: true,
    build: (k) => {
      k.box(0.34, 0.03, 0.34, '#ff7a2f', {});
      k.cyl(0.03, 0.14, 0.5, '#ff7a2f', { y: 0.03 }, 12);
      k.cyl(0.085, 0.11, 0.08, '#f4efe2', { y: 0.2 }, 12);
    },
  },
  bottle: {
    tint: true,
    outline: true,
    build: (k) => {
      k.cyl(0.06, 0.06, 0.2, '#ffffff', { y: 0.06, rz: Math.PI / 2, center: true }, 10);
      k.cyl(0.025, 0.025, 0.08, '#ffffff', { x: 0.14, y: 0.06, rz: Math.PI / 2, center: true }, 8);
      k.disc(0.22, '#ffffff', { x: 0.32, y: 0.006, z: 0.05, sx: 1.6 }, 12);
    },
  },
};
const LITTER_TINTS = ['#2ec4b6', '#7cff6b', '#c06cff', '#ff5d73', '#ffd23f', '#4fa8ff', '#6a6353', '#ff9f43'];

function buildLitter(scene) {
  const soft = BUILT.soft;
  const byStation = new Map(); // station idx -> [soft idx]
  soft.forEach((p, i) => {
    for (const s of p.near) {
      if (!byStation.has(s)) byStation.set(s, []);
      byStation.get(s).push(i);
    }
  });
  const meshes = {};
  const slot = [];
  const counts = {};
  for (const p of soft) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  const grimeTex = blotchTexture();
  for (const [kind, n] of Object.entries(counts)) {
    let geo;
    let mat;
    let outline = false;
    if (kind === 'grime') {
      geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      mat = new THREE.MeshBasicMaterial({ map: grimeTex, color: 0x4a3a22, transparent: true, opacity: 0.32, depthWrite: false });
    } else {
      const spec = LITTER[kind];
      const k = new Kit();
      spec.build(k);
      geo = k.build();
      mat = toonVC;
      outline = !!spec.outline;
    }
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    if (kind === 'grime' || kind === 'puddle' || kind === 'paper') mesh.renderOrder = -1;
    scene.add(mesh);
    if (outline) {
      const ol = new THREE.InstancedMesh(geo, outlineMaterial(0.012), n);
      ol.instanceMatrix = mesh.instanceMatrix;
      ol.frustumCulled = false;
      scene.add(ol);
    }
    meshes[kind] = { mesh, used: 0 };
  }
  const tmp = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  soft.forEach((p, i) => {
    const M = meshes[p.kind];
    const j = M.used++;
    const s = p.kind === 'grime' ? 1.2 + p.s * 2.2 : p.s;
    const m = new THREE.Matrix4().compose(tmp.set(p.x, p.kind === 'grime' ? 0.011 + (i % 50) * 0.0001 : 0, p.z), q.setFromAxisAngle(UP, p.ry), new THREE.Vector3(s, 1, p.kind === 'grime' ? s * 0.75 : s));
    slot[i] = { M, j, m, shown: true };
    M.mesh.setMatrixAt(j, m);
    if (LITTER[p.kind]?.tint) M.mesh.setColorAt(j, col.set(LITTER_TINTS[p.seed % LITTER_TINTS.length]));
  });
  for (const M of Object.values(meshes)) if (M.mesh.instanceColor) M.mesh.instanceColor.needsUpdate = true;

  function evalOne(i, steps) {
    const p = soft[i];
    let sum = 0;
    for (const s of p.near) sum += steps[s] / 10;
    const show = sum / p.near.length < p.at;
    const sl = slot[i];
    if (show === sl.shown) return false;
    sl.shown = show;
    sl.M.mesh.setMatrixAt(sl.j, show ? sl.m : ZERO);
    sl.M.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }
  return {
    refresh(steps, changed) {
      if (!changed) for (let i = 0; i < soft.length; i++) evalOne(i, steps);
      else for (const s of changed) for (const i of byStation.get(s) ?? []) evalOne(i, steps);
    },
  };
}

// ---- Textures -------------------------------------------------------------------

// Bright at the top of a light cone, fading to nothing at the floor.
let coneTex = null;
function coneTexture() {
  if (coneTex) return coneTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 128);
  coneTex = new THREE.CanvasTexture(c);
  coneTex.colorSpace = THREE.SRGBColorSpace;
  return coneTex;
}

function tileTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = rng(42);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      const v = 200 + Math.floor(r() * 30);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x * 128, y * 128, 128, 128);
      for (let i = 0; i < 60; i++) {
        const s = 150 + Math.floor(r() * 80);
        g.fillStyle = `rgba(${s},${s},${s},0.35)`;
        g.fillRect(x * 128 + r() * 124, y * 128 + r() * 124, 2 + r() * 4, 2 + r() * 4);
      }
    }
  }
  g.strokeStyle = 'rgba(60,60,60,0.9)';
  g.lineWidth = 4;
  for (let i = 0; i <= 2; i++) {
    g.beginPath();
    g.moveTo(i * 128, 0);
    g.lineTo(i * 128, 256);
    g.moveTo(0, i * 128);
    g.lineTo(256, i * 128);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function blotchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = rng(9);
  for (let i = 0; i < 14; i++) {
    const x = 30 + r() * 68;
    const y = 30 + r() * 68;
    const rad = 10 + r() * 28;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, 'rgba(255,255,255,0.8)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

function canvasPlane(w, h, pxPerM = 128, doubleSided = true) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * pxPerM);
  canvas.height = Math.round(h * pxPerM);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Two single-sided faces back to back, so the text reads correctly from both sides.
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const mesh = new THREE.Group();
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  back.rotation.y = Math.PI;
  back.position.z = -0.06;
  mesh.add(front);
  if (doubleSided) {
    mesh.add(back);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.04), new THREE.MeshBasicMaterial({ color: 0x16211d }));
    frame.position.z = -0.03;
    mesh.add(frame);
  }
  return { canvas, tex, mesh, g: canvas.getContext('2d') };
}

// ---- Wall art: stencilled wing names and safety posters ------------------------

// A flat transparent canvas decal for walls. `paint(g, W, H)` draws it.
function wallDecal(w, h, paint, pxPerM = 96) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * pxPerM);
  canvas.height = Math.round(h * pxPerM);
  paint(canvas.getContext('2d'), canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
}

const FONT = 'ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';

function stencil(name, color) {
  return (g, W, H) => {
    g.fillStyle = color;
    g.globalAlpha = 0.85;
    let fs = H * 0.8;
    do {
      g.font = `900 ${fs}px ${FONT}`;
      fs -= 4;
    } while (g.measureText(name).width > W * 0.96);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, W / 2, H * 0.54);
    // Scuff it up a little so it reads as paint.
    g.globalCompositeOperation = 'destination-out';
    const r = rng(name.length * 31);
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = 0.2 + r() * 0.5;
      g.fillRect(r() * W, r() * H, 2 + r() * 14, 1 + r() * 3);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  };
}

// Poster: coloured header band with a pictogram and two lines of text.
function poster(head, headColor, icon, line1, line2) {
  return (g, W, H) => {
    g.fillStyle = '#f4efe2';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#16211d';
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    g.fillStyle = headColor;
    g.fillRect(6, 6, W - 12, H * 0.2);
    g.fillStyle = headColor === '#ffd23f' ? '#16211d' : '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${H * 0.12}px ${FONT}`;
    g.fillText(head, W / 2, 6 + H * 0.1);
    icon(g, W / 2, H * 0.5, H * 0.2);
    g.fillStyle = '#16211d';
    g.font = `800 ${H * 0.085}px ${FONT}`;
    g.fillText(line1, W / 2, H * 0.78);
    g.font = `700 ${H * 0.065}px ${FONT}`;
    g.fillStyle = '#4a5a52';
    g.fillText(line2, W / 2, H * 0.89);
  };
}

const ICONS = {
  hazard(g, x, y, r) {
    g.fillStyle = '#ffd23f';
    g.strokeStyle = '#16211d';
    g.lineWidth = r * 0.12;
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r * 1.1, y + r * 0.85);
    g.lineTo(x - r * 1.1, y + r * 0.85);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#16211d';
    g.font = `900 ${r * 1.1}px ${FONT}`;
    g.fillText('!', x, y + r * 0.25);
  },
  drop(g, x, y, r) {
    g.fillStyle = '#2ec4b6';
    g.beginPath();
    g.moveTo(x, y - r);
    g.bezierCurveTo(x + r * 0.9, y, x + r * 0.8, y + r * 0.9, x, y + r * 0.9);
    g.bezierCurveTo(x - r * 0.8, y + r * 0.9, x - r * 0.9, y, x, y - r);
    g.fill();
  },
  bolt(g, x, y, r) {
    g.fillStyle = '#ff9f43';
    g.beginPath();
    for (const [a, b] of [[0.2, -1], [-0.55, 0.15], [-0.05, 0.15], [-0.25, 1], [0.55, -0.2], [0.05, -0.2]]) g.lineTo(x + a * r, y + b * r);
    g.closePath();
    g.fill();
  },
  goggles(g, x, y, r) {
    g.strokeStyle = '#16211d';
    g.lineWidth = r * 0.16;
    g.fillStyle = '#b388ff';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(x + s * r * 0.55, y, r * 0.45, r * 0.38, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.beginPath();
    g.moveTo(x - r * 1.4, y);
    g.lineTo(x + r * 1.4, y);
    g.stroke();
  },
  counter(g, x, y, r) {
    g.fillStyle = '#16211d';
    g.fillRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    g.fillStyle = '#ff5d73';
    g.font = `900 ${r * 1.5}px ${FONT}`;
    g.fillText('0', x, y + r * 0.08);
  },
};

function wallArt(scene) {
  const add = (mesh, x, y, z, ry) => {
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    scene.add(mesh);
  };
  const E = 0.03; // off the wall
  const { minX, maxX, minZ, maxZ } = ROOM;
  const wet = ['CAUTION', '#ffd23f', ICONS.hazard, 'WET FLOOR', 'Mop before you hop'];
  const spill = ['DAYS SINCE', '#ff5d73', ICONS.counter, 'LAST SPILL', 'Keep it that way'];
  const decant = ['REMEMBER', '#2ec4b6', ICONS.drop, 'LIKE GOES', 'WITH LIKE'];
  const volt = ['DANGER', '#ff9f43', ICONS.bolt, 'HIGH VOLTAGE', 'No crossed wires'];
  const tidy = ['NOTICE', '#4fa8ff', ICONS.hazard, 'TIDY CABLES', 'Tangles cost lives'];
  const glass = ['WARNING', '#b388ff', ICONS.goggles, 'WEAR GOGGLES', 'Glass bites'];
  const sharp = ['CAUTION', '#ffd23f', ICONS.hazard, 'SHARP EDGES', 'Mind the shards'];
  const all = [wet, volt, glass, spill, tidy, decant, sharp];
  // Something tall pushed against the wall here? Then no poster.
  const tall = [...FURNITURE.filter((f) => f.h > 1.4 && f.collide !== false), ...BUILT.clutter.filter((c) => c.h > 1.4)];
  const blocked = (x, z) => tall.some((f) => Math.abs(f.x - x) < Math.max(f.w, f.d) / 2 + 0.8 && Math.abs(f.z - z) < Math.max(f.w, f.d) / 2 + 0.8);
  const hub = LAYOUT.hub.rect;
  let n = 0;
  const P = (x, z, ry) => {
    if (blocked(x, z)) return;
    if (x > hub.minX && x < hub.maxX && z > hub.minZ - 0.5) return;
    const lr = LAYOUT.library.rect;
    if (x > lr.minX - 1 && x < lr.maxX + 1 && z > lr.minZ - 1 && z < lr.maxZ + 1) return;
    add(wallDecal(1.2, 1.6, poster(...all[n++ % all.length]), 128), x, 2.15, z, ry);
  };
  for (let x = minX + 5; x < maxX - 3; x += 9.5) {
    P(x, minZ + E, 0);
    P(x + 4, maxZ - E, Math.PI);
  }
  for (let z = minZ + 6; z < maxZ - 3; z += 10) {
    P(minX + E, z, Math.PI / 2);
    P(maxX - E, z + 3, -Math.PI / 2);
  }
  // The only place the controls are explained: a pictogram notice facing spawn.
  add(wallDecal(1.5, 1.05, staffNotice, 256), 0, 1.2, 10.17, 0);
}

// Pictograms only: keys and mice next to what they do.
function staffNotice(g, W, H) {
  const u = W / 150; // drawing units: the notice is 150 x 105
  g.save();
  g.scale(u, u);
  g.fillStyle = '#f4efe2';
  g.fillRect(0, 0, 150, 105);
  g.strokeStyle = '#16211d';
  g.lineWidth = 1.6;
  g.strokeRect(1, 1, 148, 103);
  g.fillStyle = '#2ec4b6';
  g.fillRect(1, 1, 148, 15);
  g.fillStyle = '#16211d';
  g.font = `900 10px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('STAFF NOTICE', 75, 9);
  const key = (x, y, label, w = 10) => {
    g.fillStyle = '#16211d';
    g.beginPath();
    g.roundRect(x, y + 1, w, 10, 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(x, y, w, 9.5, 2);
    g.fill();
    g.strokeStyle = '#16211d';
    g.lineWidth = 0.8;
    g.stroke();
    g.fillStyle = '#16211d';
    g.font = `900 ${label.length > 1 ? 4.5 : 6}px ${FONT}`;
    g.fillText(label, x + w / 2, y + 5);
  };
  const mouse = (x, y, which) => {
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#16211d';
    g.lineWidth = 0.9;
    g.beginPath();
    g.roundRect(x, y, 10, 15, 5);
    g.fill();
    g.stroke();
    g.fillStyle = '#ff5d73';
    if (which === 'L' || which === 'LR') g.fillRect(x + 1, y + 1.5, 3.8, 5);
    if (which === 'R' || which === 'LR') g.fillRect(x + 5.2, y + 1.5, 3.8, 5);
    if (which === 'W') g.fillRect(x + 4, y + 2, 2, 5);
    g.beginPath();
    g.moveTo(x + 5, y);
    g.lineTo(x + 5, y + 7);
    g.moveTo(x, y + 7);
    g.lineTo(x + 10, y + 7);
    g.stroke();
  };
  const arrow = (x, y) => {
    g.strokeStyle = '#16211d';
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 8, y);
    g.lineTo(x + 5, y - 3);
    g.moveTo(x + 8, y);
    g.lineTo(x + 5, y + 3);
    g.stroke();
  };
  // A stick janitor in a few poses.
  const figure = (x, y, pose) => {
    g.strokeStyle = '#16211d';
    g.fillStyle = '#16211d';
    g.lineWidth = 1.6;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(x, y - 9, 2.4, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(x, y - 6);
    g.lineTo(x, y + 1);
    if (pose === 'walk') {
      g.moveTo(x, y + 1);
      g.lineTo(x - 3, y + 7);
      g.moveTo(x, y + 1);
      g.lineTo(x + 3.5, y + 6);
      g.moveTo(x, y - 4);
      g.lineTo(x + 3, y);
      g.moveTo(x, y - 4);
      g.lineTo(x - 3, y - 1);
    } else if (pose === 'jump') {
      g.moveTo(x, y + 1);
      g.lineTo(x - 3, y + 4);
      g.moveTo(x, y + 1);
      g.lineTo(x + 3, y + 4);
      g.moveTo(x, y - 4);
      g.lineTo(x - 4, y - 8);
      g.moveTo(x, y - 4);
      g.lineTo(x + 4, y - 8);
    } else if (pose === 'wave') {
      g.moveTo(x, y + 1);
      g.lineTo(x - 2, y + 7);
      g.moveTo(x, y + 1);
      g.lineTo(x + 2, y + 7);
      g.moveTo(x, y - 4);
      g.lineTo(x - 3, y);
      g.moveTo(x, y - 4);
      g.lineTo(x + 4, y - 9);
    } else {
      // work: reaching out to a bench
      g.moveTo(x, y + 1);
      g.lineTo(x - 2, y + 7);
      g.moveTo(x, y + 1);
      g.lineTo(x + 2, y + 7);
      g.moveTo(x, y - 4);
      g.lineTo(x + 6, y - 3);
      g.stroke();
      g.fillStyle = '#9a6a3f';
      g.fillRect(x + 6, y - 2, 9, 2.5);
      g.fillStyle = '#4fa8ff';
      g.fillRect(x + 9, y - 7, 2.2, 5);
      g.fillStyle = '#ff5d73';
      g.fillRect(x + 12, y - 7, 2.2, 5);
      return;
    }
    g.stroke();
  };
  const turn = (x, y) => {
    g.strokeStyle = '#16211d';
    g.lineWidth = 1.3;
    g.beginPath();
    g.arc(x, y, 6, Math.PI * 0.15, Math.PI * 1.6);
    g.stroke();
    g.beginPath();
    g.moveTo(x + 5.5, y + 2.5);
    g.lineTo(x + 6.2, y - 2.5);
    g.lineTo(x + 1.5, y);
    g.fill();
  };
  // Left column: moving about.
  key(24, 24, 'W');
  key(13, 35, 'A');
  key(24, 35, 'S');
  key(35, 35, 'D');
  arrow(50, 37);
  figure(66, 38, 'walk');
  key(13, 54, 'SPACE', 32);
  arrow(50, 59);
  figure(66, 60, 'jump');
  key(13, 75, '1', 9);
  key(24, 75, '2', 9);
  key(35, 75, '3', 9);
  arrow(50, 80);
  figure(66, 82, 'wave');
  // Right column: camera and work.
  mouse(86, 22, 'L');
  arrow(101, 30);
  turn(120, 30);
  g.fillStyle = '#16211d';
  g.beginPath();
  g.arc(120, 30, 1.6, 0, Math.PI * 2);
  g.fill();
  mouse(86, 43, 'R');
  arrow(101, 51);
  figure(121, 54, 'walk');
  turn(121, 50);
  mouse(86, 64, 'W');
  arrow(101, 72);
  g.font = `900 9px ${FONT}`;
  g.fillStyle = '#16211d';
  g.fillText('+ −', 121, 72);
  key(86, 86, 'F');
  arrow(101, 91);
  figure(118, 94, 'work');
  g.restore();
}

// Big hanging scoreboard in the break room.
function scoreboard(scene) {
  const b = canvasPlane(7, 3.1);
  const sp = LAYOUT.spawn;
  b.mesh.position.set(sp.x, 3.2, sp.z - 6.5);
  scene.add(b.mesh);
  let last = '';
  return {
    set(p) {
      const key = JSON.stringify(p);
      if (key === last) return;
      last = key;
      const { g, canvas } = b;
      const W = canvas.width;
      const H = canvas.height;
      g.fillStyle = '#16211d';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#f4efe2';
      g.lineWidth = 8;
      g.strokeRect(8, 8, W - 16, H - 16);
      g.fillStyle = '#f4efe2';
      g.font = '800 64px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText('LAB CLEANLINESS', 40, 70);
      g.textAlign = 'right';
      g.fillStyle = '#5be37a';
      g.fillText(`${Math.round(p.total * 100)}%`, W - 40, 70);
      g.textAlign = 'left';
      let y = 132;
      const rows = LAYOUT.jobs.filter((z) => p.jobs?.[z.id]).length;
      const rowH = Math.min(43, (H - 132 - 40) / Math.max(1, rows));
      for (const z of LAYOUT.jobs) {
        const zp = p.jobs?.[z.id];
        if (!zp) continue;
        g.fillStyle = z.color;
        g.font = '700 36px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
        g.fillText(z.name, 40, y);
        g.fillStyle = '#2c3a34';
        g.fillRect(380, y - 12, W - 610, 24);
        g.fillStyle = z.color;
        g.fillRect(380, y - 12, ((W - 610) * zp.solved) / Math.max(1, zp.count), 24);
        g.fillStyle = '#f4efe2';
        g.textAlign = 'right';
        g.fillText(`${zp.solved}/${zp.count}`, W - 40, y);
        g.textAlign = 'left';
        y += rowH;
      }
      // Crew on shift: one little janitor cap per person.
      const crew = Math.max(0, p.crew ?? 0);
      g.fillStyle = '#8fb3a5';
      g.font = '700 34px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
      g.fillText('ON SHIFT', 40, y + 4);
      for (let i = 0; i < Math.min(crew, 16); i++) {
        const x = 230 + i * 40;
        g.fillStyle = '#5be37a';
        g.beginPath();
        g.arc(x, y + 10, 14, Math.PI, 0);
        g.fill();
        g.fillRect(x - 4, y + 8, 26, 6);
      }
      b.tex.needsUpdate = true;
    },
  };
}

function alarmLamp(x, z) {
  const group = new THREE.Group();
  group.position.set(x, ROOM.height - 0.2, z);
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.15, 12), new THREE.MeshToonMaterial({ color: 0x3b4046, gradientMap })));
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x552222, emissive: 0x000000 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lampMat);
  dome.rotation.x = Math.PI;
  group.add(dome);
  const light = new THREE.SpotLight(0xff2020, 0, 25, Math.PI / 4, 0.5, 1);
  light.position.set(0, -0.1, 0);
  const target = new THREE.Object3D();
  group.add(light, target);
  light.target = target;

  let on = false;
  let angle = 0;
  return {
    group,
    set(v) {
      on = v;
      lampMat.emissive.setHex(on ? 0xff2020 : 0x000000);
      light.intensity = on ? 80 : 0;
    },
    update(dt) {
      if (!on) return;
      angle += dt * 5;
      target.position.set(Math.cos(angle) * 3, -3, Math.sin(angle) * 3);
    },
  };
}
