// Builds the lab room from the generated layout (shared/layout/*). Static
// furniture, walls and clutter are merged into a handful of vertex-coloured
// meshes; puzzle stations are rendered separately by stations.js.
import * as THREE from 'three';
import { ROOM, FURNITURE, BUILT, LAYOUT } from '/shared/lab-layout.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, toonVC, outlineMaterial, gradientMap, softGradientMap, beamMaterial } from './geom.js';
import { rng, hashString } from '/shared/rng.js';
import { buildMonster, JOB_ICON } from './monster.js';
import { drawIcon } from './book-art.js';
import { CABLE } from './props.js';

// Jars and bottles on the clutter shelves: the Reading Room's dusty apothecary
// tones, not the puzzle palette.
const C = ['#6a2a24', '#2e3f5a', '#7a6a3a', '#3a4a2e', '#4a2e44', '#7a4a2a', '#5a5248', '#2e4a44'];
// Fog runs from near to far; the background is the fog colour.
// (Blue-grey rather than black, so the far hall reads as a space.)
const DIRTY = { bg: new THREE.Color('#0d1015'), hemi: 0.62 };
const CLEAN = { bg: new THREE.Color('#13171f'), hemi: 0.74 };
const FOG = { near: 14, far: 62 };
const CANDLE = 0xffa860;

export function buildLab() {
  const scene = new THREE.Scene();
  scene.background = DIRTY.bg.clone();
  scene.fog = new THREE.Fog(DIRTY.bg.clone(), FOG.near, FOG.far);

  const shell = []; // meshes the camera should not pass through (floor, ceiling, outer walls)
  const animated = [];
  const overhead = []; // hidden in the top-down overview
  const W = ROOM.maxX - ROOM.minX;
  const D = ROOM.maxZ - ROOM.minZ;
  const cx = (ROOM.minX + ROOM.maxX) / 2;
  const cz = (ROOM.minZ + ROOM.maxZ) / 2;
  const hub = LAYOUT.hub.rect;

  // ---- Lighting -------------------------------------------------------------
  // A cold moonlit fill, and warm candle chandeliers in a grid (one of them
  // over the break room). Everything else is dark.
  const hemi = new THREE.HemisphereLight(0x8f9bb0, 0x1c1814, DIRTY.hemi);
  scene.add(hemi);
  let hemiBase = DIRTY.hemi;
  let overviewLift = 1;
  const key = new THREE.DirectionalLight(0xbfd0ff, 0.35);
  key.position.set(-12, 20, -8);
  scene.add(key);
  const chandeliers = [];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      const x = ROOM.minX + W * (0.14 + i * 0.24);
      const z = ROOM.minZ + D * (j ? 0.68 : 0.27);
      if (j && x > hub.minX - 4 && x < hub.maxX + 4) continue;
      chandeliers.push([x, z]);
    }
  }
  chandeliers.push([(hub.minX + hub.maxX) / 2, (hub.minZ + hub.maxZ) / 2 + 1]);
  const CH_Y = ROOM.height - 1.45; // the iron ring
  const candleLights = chandeliers.map(([x, z], i) => {
    const l = new THREE.PointLight(CANDLE, 22, 20, 1.5);
    l.position.set(x, CH_Y + 0.1, z);
    scene.add(l);
    return { l, ph: i * 1.7 };
  });
  animated.push((t) => {
    for (const c of candleLights) {
      const f = Math.sin(t * 7.3 + c.ph) * 0.04 + Math.sin(t * 13.1 + c.ph * 2.3) * 0.025 + Math.sin(t * 2.1 + c.ph) * 0.015;
      c.l.intensity = 22 * (1 + f) * (monster ? monster.hallDim : 1);
    }
  });

  // ---- Floor: flagstones ----------------------------------------------------------
  const floorTex = flagstoneTexture();
  floorTex.repeat.set(W / 3, D / 3);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshToonMaterial({ color: '#8a857c', map: floorTex, gradientMap }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, 0, cz);
  scene.add(floor);
  shell.push(floor);
  {
    const tex = floorTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set((hub.maxX - hub.minX) / 3, (hub.maxZ - hub.minZ) / 3);
    tex.offset.set(0.37, 0.61);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(hub.maxX - hub.minX, hub.maxZ - hub.minZ), new THREE.MeshToonMaterial({ color: LAYOUT.hub.floor, map: tex, gradientMap }));
    f.rotation.x = -Math.PI / 2;
    f.position.set((hub.minX + hub.maxX) / 2, 0.003, (hub.minZ + hub.maxZ) / 2);
    scene.add(f);
  }

  // ---- Ceiling and outer walls -----------------------------------------------
  // Oak boards between the beams, sooty, not a black void.
  const plankTex = ceilingTexture();
  plankTex.repeat.set(W / 4, D / 4);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshToonMaterial({ color: '#7a6450', map: plankTex, gradientMap }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(cx, ROOM.height, cz);
  scene.add(ceiling);
  shell.push(ceiling);

  // Ashlar stone, UVs in world metres (the texture covers 2 x 2 m), soot
  // baked into vertex colours at the foot and under the ceiling.
  const stoneMat = new THREE.MeshToonMaterial({ color: '#9a968f', map: stoneBlockTexture(), vertexColors: true, gradientMap });
  for (const [len, x, z, ry] of [
    [W, cx, ROOM.minZ, 0],
    [W, cx, ROOM.maxZ, Math.PI],
    [D, ROOM.minX, cz, Math.PI / 2],
    [D, ROOM.maxX, cz, -Math.PI / 2],
  ]) {
    const g = new THREE.PlaneGeometry(len, ROOM.height, 1, 22);
    stoneUV(g, (px, py) => [px + len / 2 + (x + z) * 0.37, py + ROOM.height / 2], (py) => py + ROOM.height / 2);
    const wall = new THREE.Mesh(g, stoneMat);
    wall.position.set(x, ROOM.height / 2, z);
    wall.rotation.y = ry;
    scene.add(wall);
    shell.push(wall);
  }
  // Partitions (stub walls, baffles): the same stone, one merged mesh.
  {
    const parts = [];
    for (const f of FURNITURE) {
      if (f.type !== 'wall' || f.render === false) continue;
      const g = new THREE.BoxGeometry(f.w, f.h, f.d).toNonIndexed();
      g.translate(f.x, f.h / 2, f.z);
      stoneUV(g, null, (py) => py, f.h);
      parts.push(g);
    }
    if (parts.length) {
      const g = mergeGeometries(parts, false);
      g.computeBoundingSphere();
      scene.add(new THREE.Mesh(g, stoneMat));
      scene.add(new THREE.Mesh(g, outlineMaterial(0.014)));
    }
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
  // A darker plinth course all the way round (cabinets stand 0.13 m off the wall).
  for (const [x, zz, w, d] of [
    [cx, ROOM.minZ + 0.05, W, 0.1],
    [cx, ROOM.maxZ - 0.05, W, 0.1],
    [ROOM.minX + 0.05, cz, 0.1, D],
    [ROOM.maxX - 0.05, cz, 0.1, D],
  ]) {
    kit.box(w, 0.5, d, '#33343a', { x, z: zz });
    kit.box(w + (w > d ? 0 : 0.02), 0.06, d + (w > d ? 0.02 : 0), '#2a2b30', { x, y: 0.5, z: zz });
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

  // ---- Overhead: oak beams, chandeliers, caged bulbs ---------------------------
  // All of it hangs from the ceiling, so none of it shows in the overview.
  const over = new Kit();
  const BEAM = { w: 0.35, h: 0.45, every: 6.5 };
  for (let x = ROOM.minX + BEAM.every / 2 + 0.6; x < ROOM.maxX - 1; x += BEAM.every) {
    over.box(BEAM.w, BEAM.h, D, '#2e1f14', { x, y: ROOM.height - BEAM.h, z: cz });
    // Stone corbels carry the ends.
    for (const s of [-1, 1]) {
      const zz = s < 0 ? ROOM.minZ + 0.25 : ROOM.maxZ - 0.25;
      over.box(0.55, 0.35, 0.5, '#4a4a4c', { x, y: ROOM.height - BEAM.h - 0.35, z: zz });
      over.box(0.45, 0.2, 0.36, '#3e3e40', { x, y: ROOM.height - BEAM.h - 0.55, z: zz - s * 0.07 });
      // A pilaster from the string course up to the corbel.
      over.box(0.42, ROOM.height - BEAM.h - 0.55 - 3.2, 0.16, '#454548', { x, y: 3.2, z: s < 0 ? ROOM.minZ + 0.08 : ROOM.maxZ - 0.08 });
    }
  }
  // Wall relief: a moulded string course at sill height all the way round, and
  // pilasters on the east and west walls between the windows.
  for (const [x, z, w, d] of [
    [cx, ROOM.minZ + 0.06, W, 0.12],
    [cx, ROOM.maxZ - 0.06, W, 0.12],
    [ROOM.minX + 0.06, cz, 0.12, D],
    [ROOM.maxX - 0.06, cz, 0.12, D],
  ]) {
    over.box(w, 0.12, d, '#46464a', { x, y: 3.08, z });
    over.box(w > d ? w : 0.18, 0.05, w > d ? 0.18 : d, '#3a3a3e', { x, y: 3.03, z: z + (w > d ? 0 : 0), sx: 1 });
  }
  for (const [xw, s, off] of [[ROOM.minX, 1, 11], [ROOM.maxX, -1, 14]]) {
    for (let z = ROOM.minZ + 1.5; z < ROOM.maxZ - 1; z += 5) {
      // keep clear of this wall's windows (every 10 m from minZ + off)
      const dz = (((z - ROOM.minZ - off) % 10) + 10) % 10;
      if (Math.min(dz, 10 - dz) < 1.6) continue;
      over.box(0.16, ROOM.height - 3.2 - 0.1, 0.42, '#454548', { x: xw + s * 0.08, y: 3.2, z });
      over.box(0.36, 0.3, 0.52, '#4a4a4c', { x: xw + s * 0.18, y: ROOM.height - 0.4, z });
    }
  }
  // Chandeliers: an iron ring on three chains, candle stubs round it.
  const flames = [];
  for (const [x, z] of chandeliers) {
    const R = 0.85;
    over.torus(R, 0.04, '#26272b', { x, y: CH_Y, z, rx: Math.PI / 2 }, Math.PI * 2, 28);
    over.torus(R * 0.45, 0.03, '#26272b', { x, y: CH_Y + 0.12, z, rx: Math.PI / 2 }, Math.PI * 2, 18);
    over.cyl(0.05, 0.08, 0.3, '#26272b', { x, y: CH_Y - 0.12, z }, 10);
    over.sphere(0.07, '#26272b', { x, y: CH_Y - 0.16, z }, 10, 8);
    const topY = ROOM.height - 0.05;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.3;
      const ax = x + Math.cos(a) * R;
      const az = z + Math.sin(a) * R;
      over.add(rod(new THREE.Vector3(ax, CH_Y, az), new THREE.Vector3(x, topY, z), 0.012, 5), '#1c1d20');
      // spoke from ring to hub
      over.box(R * 0.55, 0.025, 0.025, '#26272b', { x: x + Math.cos(a) * R * 0.72, y: CH_Y + 0.05, z: z + Math.sin(a) * R * 0.72, ry: -a, center: true });
    }
    over.cyl(0.05, 0.05, 0.08, '#26272b', { x, y: topY - 0.03, z }, 8);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * R;
      const pz = z + Math.sin(a) * R;
      over.cyl(0.055, 0.04, 0.035, '#26272b', { x: px, y: CH_Y + 0.02, z: pz }, 8);
      const h = 0.09 + ((k * 7) % 5) * 0.025;
      over.cyl(0.026, 0.028, h, '#cfc6ad', { x: px, y: CH_Y + 0.05, z: pz }, 8);
      // a drip of wax down the side
      over.box(0.012, h * 0.7, 0.012, '#d8d0b8', { x: px + 0.024, y: CH_Y + 0.05, z: pz });
      flames.push([px, CH_Y + 0.05 + h + 0.035, pz]);
    }
  }
  // Iron gas lanterns on chains, few and far between: the circuit lamps.
  const panelPos = [];
  for (let x = ROOM.minX + 6; x < ROOM.maxX - 3; x += 12.5) for (let z = ROOM.minZ + 6; z < ROOM.maxZ - 3; z += 10) {
    const P = LAYOUT.landmarks.monster?.pad;
    if (P && Math.abs(x - P.x) < P.w / 2 + 1 && Math.abs(z - P.z) < P.d / 2 + 1) continue; // keep the slab a cold island
    panelPos.push([x, z]);
  }
  const BULB_Y = ROOM.height - 1.1;
  const IRN = '#1f2023';
  for (const [x, z] of panelPos) {
    // Chain.
    const top = ROOM.height - 0.05;
    for (let y = BULB_Y + 0.28, k = 0; y < top; y += 0.075, k++) over.torus(0.022, 0.006, IRN, { x, y, z, ry: k % 2 ? Math.PI / 2 : 0 }, Math.PI * 2, 8);
    // Cap, frame, base.
    over.cyl(0.02, 0.13, 0.12, IRN, { x, y: BULB_Y + 0.14, z }, 4);
    over.cyl(0.13, 0.13, 0.02, IRN, { x, y: BULB_Y + 0.12, z }, 4);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      over.box(0.014, 0.26, 0.014, IRN, { x: x + Math.cos(a) * 0.085, y: BULB_Y - 0.14, z: z + Math.sin(a) * 0.085 });
    }
    over.cyl(0.12, 0.08, 0.04, IRN, { x, y: BULB_Y - 0.16, z }, 4);
    over.sphere(0.025, IRN, { x, y: BULB_Y - 0.19, z }, 6, 4);
  }
  const overGeo = over.build();
  const overMesh = new THREE.Mesh(overGeo, toonVC);
  const overOutline = new THREE.Mesh(overGeo, outlineMaterial(0.012));
  scene.add(overMesh, overOutline);
  overhead.push(overMesh, overOutline);
  // Candle flames and a soft warm halo round each ring.
  {
    const fl = new THREE.InstancedMesh(new THREE.ConeGeometry(0.022, 0.07, 6).translate(0, 0.0, 0), new THREE.MeshBasicMaterial({ color: '#ffd28a', fog: false }), flames.length);
    flames.forEach(([x, y, z], i) => fl.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)));
    scene.add(fl);
    overhead.push(fl);
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(flames.flat(), 3));
    const glow = new THREE.Points(glowGeo, new THREE.PointsMaterial({ map: poolTexture(), color: 0xff9a40, size: 0.5, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
    scene.add(glow);
    overhead.push(glow);
    for (const [x, z] of chandeliers) {
      const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTexture(), color: 0xff8a30, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
      h.position.set(x, CH_Y + 0.15, z);
      h.scale.setScalar(3.4);
      scene.add(h);
      overhead.push(h);
    }
  }
  // The glowing mantle inside each lantern (and the glass round it).
  const panels = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 10, 8).scale(1, 1.5, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), panelPos.length);
  const m4 = new THREE.Matrix4();
  const PANEL_ON = new THREE.Color('#e8a860');
  const PANEL_DEAD = new THREE.Color('#0d0c0b');
  const pc = new THREE.Color();
  const WHITE = new THREE.Color(1, 1, 1);
  panelPos.forEach(([x, z], i) => {
    panels.setMatrixAt(i, m4.makeTranslation(x, BULB_Y - 0.03, z));
    panels.setColorAt(i, PANEL_ON);
  });
  scene.add(panels);
  overhead.push(panels);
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

  // ---- The monster on its slab, and the machine that wakes it -----------------------
  const monster = buildMonster(scene, { coneTexture, poolTexture });
  for (const m of monster.overhead) overhead.push(m);
  animated.push((t, dt) => monster.update(dt));

  // ---- Signs ---------------------------------------------------------------------
  const board = scoreboard(scene);
  wallArt(scene);
  for (const m of gothicWindows(scene)) overhead.push(m);

  // Alarm lamp on the ceiling of the hub, toggled by the shared world state.
  const alarm = alarmLamp(LAYOUT.spawn.x, LAYOUT.spawn.z - 4);
  scene.add(alarm.group);

  return {
    scene,
    shell,
    setAlarm: alarm.set,
    setOverview(on) {
      // The top-down view sees the floor without its chandeliers: lift the fill.
      overviewLift = on ? 5 : 1;
      hemi.intensity = hemiBase * overviewLift;
      ceiling.visible = !on;
      for (const m of overhead) m.visible = !on;
      scene.fog.far = on ? 1000 : FOG.far;
      scene.fog.near = on ? 900 : FOG.near;
    },
    // progress: { total: 0..1, jobs: { [jobId]: { solved, count } }, crew }
    setProgress(p) {
      const k = p.total;
      scene.background.copy(DIRTY.bg).lerp(CLEAN.bg, k);
      scene.fog.color.copy(scene.background);
      hemiBase = DIRTY.hemi + (CLEAN.hemi - DIRTY.hemi) * k;
      hemi.intensity = hemiBase * overviewLift;
      board.set(p);
      monster.setProgress(p);
    },
    monster,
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

// Castle palette (before the grade in geom.js knocks it back further).
const WOOD = '#5a3d26';
const WOOD_DARK = '#3a2617';
const WOOD_PALE = '#6b4a2c';
const IRON = '#3a3d42';
const IRON_DARK = '#1f2226';
const STEEL_DARK = IRON_DARK;
const BRASS = '#a8843a';
const COPPER = '#9a5a34';
const BONE = '#cfc6ad';
const RUST = '#7a4326';
const OCHRE = '#b08a2e';
const PARCH = '#cdbf9a';
const SACK = '#7a6a4c';

const FURN = {
  // A heavy oak workbench: thick top, square legs, a back board, junk under it.
  bench(k, f) {
    const r = rng(hashString(f.id ?? 'bench'));
    k.box(f.w - 0.06, 0.07, f.d, WOOD, { x: f.x, y: f.h - 0.07, z: f.z });
    // Grain and plank seams on the top, and old dark rings.
    const rg = rng(hashString(`${f.id ?? 'bench'}:grain`));
    const tw = f.w - 0.1;
    for (let i = 1; i < 3; i++) k.box(tw, 0.002, 0.006, '#1e140c', { x: f.x, y: f.h, z: f.z - f.d / 2 + (i * f.d) / 3 });
    for (let i = 0; i < 10; i++) {
      const len = tw * (0.25 + rg() * 0.6);
      k.box(len, 0.0015, 0.004 + rg() * 0.008, i % 4 ? WOOD_DARK : WOOD_PALE, { x: f.x + (rg() - 0.5) * (tw - len), y: f.h + 0.0002, z: f.z + (rg() - 0.5) * (f.d - 0.08) });
    }
    for (let i = 0; i < 2; i++) k.disc(0.05 + rg() * 0.05, '#2a1a10', { x: f.x + (rg() - 0.5) * (tw - 0.3), y: f.h + 0.0012, z: f.z + (rg() - 0.5) * (f.d - 0.3) }, 14);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.09, f.h - 0.07, 0.09, WOOD_DARK, { x: f.x + sx * (f.w / 2 - 0.08), z: f.z + sz * (f.d / 2 - 0.08) });
    k.box(f.w - 0.2, 0.04, f.d - 0.15, WOOD_DARK, { x: f.x, y: 0.18, z: f.z });
    k.box(f.w - 0.1, 0.7, 0.04, '#4a3220', { x: f.x, y: 0.12, z: f.z - f.d / 2 + 0.06 });
    // Stuff shoved under the bench.
    for (let i = 0; i < Math.round(f.w * 1.5); i++) {
      const x = f.x - f.w / 2 + 0.3 + r() * (f.w - 0.6);
      if (r() < 0.5) k.box(0.3 + r() * 0.2, 0.18 + r() * 0.2, 0.3, r() < 0.5 ? WOOD_PALE : SACK, { x, y: 0.22, z: f.z + (r() - 0.5) * 0.2, ry: (r() - 0.5) * 0.6 });
      else k.cyl(0.07, 0.07, 0.24, C[r.int(8)], { x, y: 0.22, z: f.z + (r() - 0.5) * 0.3 }, 8);
    }
  },
  // A rolling steel cart, its own little workstation.
  cart(k, f) {
    k.box(f.w, 0.05, f.d, WOOD, { x: f.x, y: f.h - 0.05, z: f.z });
    k.box(f.w - 0.04, 0.04, f.d - 0.04, WOOD_DARK, { x: f.x, y: 0.28, z: f.z });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.box(0.04, f.h - 0.12, 0.04, IRON, { x: f.x + sx * (f.w / 2 - 0.04), y: 0.1, z: f.z + sz * (f.d / 2 - 0.04) });
      k.cyl(0.05, 0.05, 0.04, '#2c2a33', { x: f.x + sx * (f.w / 2 - 0.04), y: 0.05, z: f.z + sz * (f.d / 2 - 0.04), rx: Math.PI / 2, center: true }, 10);
    }
    k.box(0.04, 0.04, f.d - 0.1, IRON, { x: f.x - f.w / 2 - 0.08, y: f.h + 0.05, z: f.z });
    k.box(0.38, 0.2, 0.32, SACK, { x: f.x + 0.3, y: 0.32, z: f.z, ry: 0.3 });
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
          else if (t < 0.7) k.box(0.22, 0.16 + r() * 0.2, 0.25, r() < 0.5 ? WOOD_PALE : PARCH, { x, y: y + 0.05, z, ry: (r() - 0.5) * 0.5 });
          else k.box(0.06, 0.26, 0.2, ['#6a2a24', '#2f4a3a', '#3a3550', '#7a5a2a'][r.int(4)], { x, y: y + 0.05, z, rz: (r() - 0.5) * 0.5 });
        }
      }
    }
    // Something fell off.
    k.box(0.3, 0.2, 0.3, WOOD_PALE, { x: f.x + L / 2 + 0.3, z: f.z + f.d / 2 + 0.2, ry: 0.7, rz: 0.4 });
  },
  // The stone of a partition is its own textured mesh (buildLab); here only
  // its coping and plinth.
  wall(k, f) {
    k.box(f.w + 0.12, 0.14, f.d + 0.12, '#2a2a2d', { x: f.x, y: f.h, z: f.z });
    k.box(f.w + 0.04, 0.4, f.d + 0.04, '#33343a', { x: f.x, z: f.z });
  },
  lockers(k, f) {
    const n = Math.round(f.w / 0.5);
    for (let i = 0; i < n; i++) {
      const x = f.x - f.w / 2 + 0.25 + i * 0.5;
      // Iron-bound oak presses.
      k.box(0.48, f.h, f.d, i % 2 ? '#4a3220' : '#553a25', { x, z: f.z });
      for (const y of [0.25, f.h - 0.35]) k.box(0.49, 0.06, f.d + 0.02, IRON_DARK, { x, y, z: f.z });
      k.box(0.3, 0.04, 0.02, IRON_DARK, { x, y: f.h - 0.55, z: f.z - f.d / 2 });
      k.box(0.03, 0.12, 0.03, BRASS, { x: x + 0.17, y: f.h * 0.5, z: f.z - f.d / 2 });
    }
    k.box(f.w * 0.5, 0.35, 0.45, WOOD_PALE, { x: f.x - 0.6, y: f.h, z: f.z, ry: 0.1 }); // a box someone left on top
  },
  waterCooler(k, f) {
    // A water cask on a stand, with a brass tap.
    k.box(0.4, 0.6, 0.4, WOOD_DARK, { x: f.x, z: f.z });
    k.cyl(0.2, 0.2, 0.62, WOOD, { x: f.x, y: 0.6, z: f.z }, 14);
    for (const y of [0.68, 1.12]) k.cyl(0.21, 0.21, 0.04, IRON_DARK, { x: f.x, y, z: f.z }, 14);
    k.box(0.08, 0.05, 0.05, BRASS, { x: f.x - 0.22, y: 0.72, z: f.z });
  },
  mopBucket(k, f) {
    k.cyl(0.24, 0.2, 0.34, WOOD, { x: f.x, z: f.z }, 14);
    k.cyl(0.245, 0.245, 0.03, IRON_DARK, { x: f.x, y: 0.26, z: f.z }, 14);
    k.cyl(0.22, 0.22, 0.02, '#3d4a40', { x: f.x, y: 0.3, z: f.z }, 14);
    k.box(0.03, 1.4, 0.03, WOOD_PALE, { x: f.x + 0.05, y: 0.2, z: f.z, rz: 0.25 });
    k.box(0.3, 0.12, 0.12, '#8a8270', { x: f.x - 0.02, y: 0.28, z: f.z });
  },
  noticeboard(k, f) {
    k.box(0.04, 1.2, 2.4, WOOD_DARK, { x: f.x, y: 1.1, z: f.z });
    k.box(0.05, 1.08, 2.28, '#6b5236', { x: f.x - 0.01, y: 1.16, z: f.z });
    const papers = [PARCH, '#b8a27a', PARCH, '#a8946e', '#d6cba8', '#b8a27a'];
    papers.forEach((c, i) => k.box(0.06, 0.34, 0.26, c, { x: f.x - 0.02, y: 1.3 + (i % 2) * 0.42, z: f.z - 0.85 + Math.floor(i / 2) * 0.62, rx: (i % 3) * 0.06 - 0.06 }));
  },
  rug(k, f) {
    k.box(f.w, 0.012, f.d, '#4a1f1e', { x: f.x, z: f.z });
    k.box(f.w - 0.3, 0.016, f.d - 0.3, '#8a6a32', { x: f.x, z: f.z });
    k.box(f.w - 0.4, 0.018, f.d - 0.4, '#6a2a26', { x: f.x, z: f.z });
    k.box(f.w - 0.9, 0.02, f.d - 0.9, '#4a1f1e', { x: f.x, z: f.z });
  },
  kiln(k, f, animated, scene, power) {
    const P = powerSlot(power, 'kiln', f.x, f.z, 6.5);
    const y = 3.2;
    k.cyl(0.5, 1.6, 1.0, IRON, { x: f.x, y, z: f.z }, 20);
    k.cyl(1.62, 1.62, 0.12, IRON_DARK, { x: f.x, y, z: f.z }, 20);
    k.cyl(0.35, 0.45, ROOM.height - y - 1.0, '#2e3034', { x: f.x, y: y + 1.0, z: f.z }, 14);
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
      beamMaterial({ color: 0xff9a3c, opacity: 0, edge: 1.5, fall: 1.2 }),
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
      cone.material.opacity = 0.1 * L * fl;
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
    k.box(f.w - 0.1, f.h - 0.06, f.d - 0.12, '#4a3220', { x: f.x, z: f.z });
    k.box(f.w, 0.06, f.d, '#2a2a2c', { x: f.x, y: f.h - 0.06, z: f.z });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const dx = -f.w / 2 + 0.5 + i * ((f.w - 1) / 3);
        k.box(0.06, 0.04, 0.02, STEEL_DARK, { x: f.x + dx, y: f.h - 0.25, z: f.z + side * (f.d / 2 - 0.05) });
      }
    }
    k.box(f.w - 0.06, 0.08, f.d - 0.06, WOOD_DARK, { x: f.x, z: f.z });
    // Overhead shelf on posts down the spine of the island.
    for (const sx of [-1, 1]) k.box(0.05, 0.9, 0.05, IRON, { x: f.x + sx * (f.w / 2 - 0.15), y: f.h, z: f.z });
    k.box(f.w - 0.2, 0.04, 0.32, WOOD, { x: f.x, y: f.h + 0.86, z: f.z });
    const r = rng(hashString(f.id ?? `${f.x},${f.z}`));
    for (let i = 0; i < 6; i++) {
      const x = f.x - f.w / 2 + 0.4 + r() * (f.w - 0.8);
      const h = 0.12 + r() * 0.14;
      k.cyl(0.06, 0.07, h, i % 2 ? '#b8c4c0' : C[r.int(8)], { x, y: f.h + 0.9, z: f.z + (r() - 0.5) * 0.15 }, 8);
    }
  },
  pedestal(k, f) {
    k.box(f.w, f.h, f.d, STEEL_DARK, { x: f.x, z: f.z });
    k.box(f.w + 0.1, 0.05, f.d + 0.1, BRASS, { x: f.x, y: f.h - 0.05, z: f.z });
    k.cyl(0.18, 0.2, 0.1, '#d02a20', { x: f.x, y: f.h, z: f.z }, 16);
  },
  crate(k, f) {
    k.box(f.w, f.h, f.d, WOOD_PALE, { x: f.x, z: f.z });
    k.box(f.w + 0.02, 0.08, f.d + 0.02, IRON_DARK, { x: f.x, y: f.h * 0.15, z: f.z });
    k.box(f.w + 0.02, 0.08, f.d + 0.02, IRON_DARK, { x: f.x, y: f.h * 0.8, z: f.z });
  },
  shelf(k, f) {
    const long = f.w > f.d;
    const len = long ? f.w : f.d;
    const depth = long ? f.d : f.w;
    const back = f.z > 0 ? 1 : -1;
    k.box(len, f.h, 0.05, WOOD, { x: f.x, z: f.z + back * (depth / 2 - 0.025) });
    for (const s of [-1, 1]) k.box(0.06, f.h, depth, WOOD, { x: f.x + s * (len / 2 - 0.03), z: f.z });
    // Shelves as far up as the uprights go (nothing floating above them), and a top.
    k.box(len, 0.05, depth, WOOD, { x: f.x, y: f.h - 0.05, z: f.z });
    for (let i = 0; i < 4; i++) {
      const y = 0.15 + i * 0.75;
      if (y > f.h - 0.4) break;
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
    // A worn leather settle.
    k.box(f.w, 0.42, f.d, '#4a2a22', { x: f.x, z: f.z });
    k.box(f.w, 0.5, 0.25, '#55302a', { x: f.x, y: 0.42, z: f.z + f.d / 2 - 0.125 });
    for (const s of [-1, 1]) k.box(0.22, 0.62, f.d, '#3e231d', { x: f.x + s * (f.w / 2 - 0.11), z: f.z });
    k.box(f.w * 0.3, 0.12, 0.5, '#6a5236', { x: f.x - 0.5, y: 0.42, z: f.z - 0.05, ry: 0.2 });
  },
  coffeeTable(k, f) {
    k.box(f.w, 0.05, f.d, WOOD, { x: f.x, y: f.h - 0.05, z: f.z });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.05, f.h - 0.05, 0.05, '#6e4a2b', { x: f.x + sx * (f.w / 2 - 0.08), z: f.z + sz * (f.d / 2 - 0.08) });
    k.cyl(0.05, 0.045, 0.1, '#8a8a86', { x: f.x - 0.3, y: f.h, z: f.z }, 10);
    k.cyl(0.05, 0.045, 0.1, RUST, { x: f.x + 0.2, y: f.h, z: f.z + 0.1 }, 10);
    k.box(0.35, 0.04, 0.25, '#5a2a22', { x: f.x + 0.4, y: f.h, z: f.z - 0.1, ry: 0.4 });
  },
  vending(k, f) {
    // A cast-iron dispensing cabinet with a grimy window.
    k.box(f.w, f.h, f.d, '#2b2d31', { x: f.x, z: f.z });
    k.box(f.w + 0.04, 0.08, f.d + 0.04, IRON_DARK, { x: f.x, y: f.h - 0.08, z: f.z });
    k.box(0.02, f.h * 0.6, f.d * 0.7, '#4a5048', { x: f.x - f.w / 2, y: f.h * 0.3, z: f.z - 0.05 });
    k.box(0.03, 0.2, 0.2, BRASS, { x: f.x - f.w / 2, y: f.h * 0.55, z: f.z + 0.35 });
  },
  coil(k, f, animated, scene) {
    k.cyl(0.8, 0.8, 0.4, STEEL_DARK, { x: f.x, z: f.z }, 16);
    k.cyl(0.25, 0.35, 2.6, BONE, { x: f.x, y: 0.4, z: f.z }, 12);
    for (let i = 0; i < 9; i++) k.cyl(0.36 - i * 0.012, 0.36 - i * 0.012, 0.05, COPPER, { x: f.x, y: 0.55 + i * 0.27, z: f.z }, 12);
    k.torus(0.55, 0.15, COPPER, { x: f.x, y: 3.1, z: f.z, rx: Math.PI / 2 }, Math.PI * 2, 20);
    const orbMat = new THREE.MeshStandardMaterial({ color: 0x6a5a80, emissive: 0x5a3a8a, emissiveIntensity: 0.6 });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), orbMat);
    orb.position.set(f.x, 3.4, f.z);
    scene.add(orb);
    animated.push((t) => {
      orbMat.emissiveIntensity = 0.5 + Math.sin(t * 13) * 0.12 + (Math.random() < 0.03 ? 0.9 : 0);
    });
  },
  // The Doctor's specimen tank: murky green fluid behind lead-strapped glass,
  // a brain hanging in it on its electrodes, and the odd bubble rising.
  tank(k, f, animated, scene) {
    const r = Math.min(f.w, f.d) / 2;
    const top = f.h - 0.2;
    k.cyl(r + 0.06, r + 0.1, 0.12, IRON_DARK, { x: f.x, z: f.z }, 20);
    k.cyl(r, r, 0.3, STEEL_DARK, { x: f.x, y: 0.12, z: f.z }, 20);
    k.cyl(r, r * 0.92, 0.2, STEEL_DARK, { x: f.x, y: top, z: f.z }, 20);
    k.cyl(0.16, 0.22, 0.14, IRON, { x: f.x, y: f.h, z: f.z }, 12);
    for (const y of [0.42, top]) k.torus(r, 0.035, BRASS, { x: f.x, y, z: f.z, rx: Math.PI / 2 }, Math.PI * 2, 24);
    // Four iron straps up the glass, and a riveted band round its middle.
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      k.box(0.05, top - 0.42, 0.03, IRON, { x: f.x + Math.sin(a) * (r + 0.005), y: 0.42, z: f.z + Math.cos(a) * (r + 0.005), ry: a });
    }
    k.torus(r + 0.005, 0.022, IRON, { x: f.x, y: 1.45, z: f.z, rx: Math.PI / 2 }, Math.PI * 2, 24);
    // A feed pipe from the lid up into the dark, and a gauge on the base.
    k.cyl(0.05, 0.05, ROOM.height - f.h - 0.1, COPPER, { x: f.x, y: f.h + 0.1, z: f.z }, 8);
    k.cyl(0.09, 0.09, 0.04, BRASS, { x: f.x + Math.sin(0.7) * (r + 0.02), y: 0.27, z: f.z + Math.cos(0.7) * (r + 0.02), rx: Math.PI / 2, ry: 0.7, center: true }, 14);

    // The specimen: two lobed hemispheres and a stem, with electrodes in it.
    const spec = new THREE.Group();
    spec.position.set(f.x, 1.42, f.z);
    scene.add(spec);
    // Big enough to read through the murk, and faintly lit by it.
    const brain = new THREE.Mesh(brainGeometry(), new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: softGradientMap, emissive: 0x1c2a18 }));
    brain.scale.setScalar(1.45);
    spec.add(brain);
    const wk = new Kit({ grade: false });
    for (const [x, z] of [[-0.1, 0.06], [0.08, -0.04], [0.02, 0.14]]) {
      wk.tube([[x * 0.9, 0.28, z * 0.9], [x * 1.8, 0.65, z * 1.5], [x * 0.5, top - 1.42 - 0.02, z * 0.4]], 0.01, '#1a1614', {}, 12);
      wk.sphere(0.022, '#6a5430', { x: x * 0.9, y: 0.28, z: z * 0.9 }, 8, 6);
    }
    spec.add(new THREE.Mesh(wk.build(), toonVC));

    // Murk: dark, thick, lit a little from inside.
    const fluid = new THREE.MeshStandardMaterial({ color: 0x2f4a2c, emissive: 0x0b1a0a, transparent: true, opacity: 0.56, depthWrite: false, roughness: 0.6 });
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, top - 0.42, 24), fluid);
    tank.position.set(f.x, (top + 0.42) / 2, f.z);
    tank.renderOrder = 1;
    scene.add(tank);
    // Highlights down the glass, on the side that faces the room.
    const hl = new THREE.MeshBasicMaterial({ color: 0xcfe0c8, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.FrontSide });
    for (const [a, w, o] of [[0.62, 0.1, 1], [0.86, 0.04, 0.7]]) {
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.955, r * 0.955, top - 0.62, 6, 1, true, a, w), o < 1 ? hl.clone() : hl);
      if (o < 1) strip.material.opacity = 0.2 * o;
      strip.position.set(f.x, (top + 0.42) / 2 + 0.05, f.z);
      strip.renderOrder = 3;
      scene.add(strip);
    }
    // Bubbles: up from the base, wobbling, gone under the lid.
    const NB = 14;
    const bPos = new Float32Array(NB * 3);
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    const bubbles = new THREE.Points(bGeo, new THREE.PointsMaterial({ map: poolTexture(), color: 0x9fbf8a, size: 0.07, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    bubbles.renderOrder = 2;
    bubbles.frustumCulled = false;
    scene.add(bubbles);
    const br = rng(77);
    const B = Array.from({ length: NB }, () => ({ a: br() * Math.PI * 2, d: 0.15 + br() * r * 0.6, ph: br(), sp: 0.12 + br() * 0.18 }));
    const H = top - 0.5;
    animated.push((t) => {
      spec.position.y = 1.42 + Math.sin(t * 0.5) * 0.015;
      spec.rotation.y = Math.sin(t * 0.21) * 0.12;
      B.forEach((b, i) => {
        const u = (b.ph + t * b.sp / H) % 1;
        bPos[i * 3] = f.x + Math.sin(b.a) * b.d + Math.sin(t * 3 + i) * 0.02;
        bPos[i * 3 + 1] = 0.5 + u * (H - 0.1);
        bPos[i * 3 + 2] = f.z + Math.cos(b.a) * b.d;
      });
      bGeo.attributes.position.needsUpdate = true;
    });
  },
};

// A brain for the specimen tank: two lobed hemispheres with furrows, and a
// stem hanging from the underside. Vertex colours, origin at its centre.
function brainGeometry() {
  const parts = [];
  const pale = new THREE.Color('#a39486');
  const groove = new THREE.Color('#4e4038');
  const d = new THREE.Vector3();
  for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, 48, 32);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      d.fromBufferAttribute(pos, i);
      const n = Math.sin(d.x * 13 + 2.2 * Math.sin(d.y * 8 + d.z * 6)) + Math.sin(d.z * 15 + 2 * Math.sin(d.x * 7 - d.y * 9));
      const furrow = Math.max(0, 1 - Math.abs(n) / 0.45);
      const flat = d.x * s < 0 ? 1 - 0.55 * (-d.x * s) : 1; // flat where the halves meet
      d.multiplyScalar(1 - 0.07 * furrow);
      d.x *= flat;
      pos.setXYZ(i, s * 0.085 + d.x * 0.15, d.y * 0.15 - Math.max(0, -d.y) * 0.03, d.z * 0.22);
      c.copy(pale).lerp(groove, furrow * 0.85);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    parts.push(g.toNonIndexed());
  }
  const stem = new THREE.CylinderGeometry(0.045, 0.03, 0.3, 10).translate(0, -0.22, 0.04).rotateX(0.25);
  const sc = new Float32Array(stem.attributes.position.count * 3);
  const sk = new THREE.Color('#6e5e54');
  for (let i = 0; i < sc.length; i += 3) sc.set([sk.r, sk.g, sk.b], i);
  stem.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  stem.deleteAttribute('uv');
  parts.push(stem.toNonIndexed());
  return mergeGeometries(parts, false);
}

// World-metre UVs for stone (the texture covers 2 x 2 m) and soot in the
// vertex colours: dark at the foot of a wall, and under the ceiling.
// uvOf(x, y) overrides the UVs (outer wall planes); heightOf(y) gives the
// height above the floor.
function stoneUV(g, uvOf, heightOf, top = ROOM.height) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const n = pos.count;
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let u;
    let v;
    if (uvOf) [u, v] = uvOf(x, y);
    else if (Math.abs(nor.getY(i)) > 0.5) [u, v] = [x, z];
    else if (Math.abs(nor.getX(i)) > 0.5) [u, v] = [z, y];
    else [u, v] = [x, y];
    uv[i * 2] = u / 2;
    uv[i * 2 + 1] = v / 2;
    const h = heightOf(y);
    let k = 1;
    if (h < 1.1) k *= 0.42 + 0.58 * smooth(h / 1.1);
    if (top > 3 && h > top - 1.6) k *= 0.4 + 0.6 * smooth((top - h) / 1.6);
    col.set([k, k * 0.98, k * 0.95], i * 3);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// A thin cylinder from a to b (chains, rods).
function rod(a, b, r, seg = 6) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const smooth = (k) => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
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
  // Smooth to zero (with zero slope) at the rim: no visible edge on floor or wall.
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    grd.addColorStop(t, `rgba(255,255,255,${(Math.exp(-2.2 * t * t) * (1 - t * t) ** 2).toFixed(4)})`);
  }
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
      k.box(d.w + 0.6, 0.12, 0.12, IRON, { x: d.x, y: yb, z: d.z + rz });
      k.box(d.w + 0.6, 0.04, 0.04, BRASS, { x: d.x, y: yb + 0.12, z: d.z + rz });
      for (const sx of [-0.5, 0.5]) k.box(0.05, ROOM.height - yb - 0.12, 0.05, IRON_DARK, { x: d.x + sx * d.w, y: yb + 0.12, z: d.z + rz });
    }
    k.box(0.1, 0.1, d.d / 2 + 0.2, IRON, { x: d.x, y: yb + 0.02, z: d.z });
    const bulbs = [];
    for (const cx of cols) {
      for (const rz of rows) {
        const x = d.x + cx;
        const z = d.z + rz;
        k.cyl(0.08, 0.5, 0.4, COPPER, { x, y: yb - 0.42, z }, 16);
        k.cyl(0.03, 0.03, 0.06, IRON_DARK, { x, y: yb - 0.04, z }, 8);
        k.torus(0.5, 0.025, IRON_DARK, { x, y: yb - 0.42, z, rx: Math.PI / 2 }, Math.PI * 2, 20);
        bulbs.push([x, z]);
      }
    }
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0x2a2a26 });
    const bulbGeo = new THREE.CircleGeometry(0.46, 20).rotateX(Math.PI / 2);
    // Short, soft cones that are gone well above head height; the warm floor
    // pool does the rest.
    const coneMat = beamMaterial({ color: 0xffb46a, opacity: 0, edge: 1.8, fall: 1.6 });
    const coneH = (yb - 0.42) * 0.6;
    const coneGeo = new THREE.CylinderGeometry(0.48, 1.25, coneH, 24, 1, true).translate(0, -coneH / 2, 0);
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
    const pool = additiveDisc(1, 0xffb060);
    pool.scale.set(d.w + 4, 1, d.d + 4);
    pool.position.set(d.x, 0.025, d.z);
    scene.add(pool);
    // Modest: the cones and the floor pool carry the look, a hot light would bleach the area.
    const light = new THREE.PointLight(0xffd9a6, 0, 11, 1.6);
    light.position.set(d.x, yb - 1.2, d.z);
    scene.add(light);
    const dark = new THREE.Color('#2a2a26');
    const lit = new THREE.Color('#d8a868');
    powerFlash(scene, animated, P, d.x, yb - 0.6, d.z, 0xfff1c9, 9);
    animated.push(() => {
      const L = P.level;
      bulbMat.color.copy(dark).lerp(lit, L);
      coneMat.opacity = 0.05 * L;
      pool.material.opacity = 0.12 * L;
      light.intensity = 16 * L * (1 + 2 * (P.flash ?? 0));
      const vis = L > 0.01;
      pool.visible = vis;
      for (const c of cones) c.visible = vis;
    });
  },
  megaVat(k, d, animated, scene, power) {
    const P = powerSlot(power, 'megaVat', d.x, d.z, 7);
    const R = 1.4;
    // A great copper vat on an iron plinth.
    k.cyl(R + 0.1, R + 0.1, 0.3, IRON_DARK, { x: d.x, z: d.z }, 24);
    k.cyl(R, R, 2.4, COPPER, { x: d.x, y: 0.3, z: d.z }, 24);
    for (const y of [0.8, 1.6, 2.4]) k.torus(R + 0.02, 0.05, IRON_DARK, { x: d.x, y, z: d.z, rx: Math.PI / 2 }, Math.PI * 2, 32);
    k.cyl(R + 0.08, R + 0.08, 0.1, IRON, { x: d.x, y: 2.7, z: d.z }, 24);
    k.box(0.5, 0.4, 0.05, PARCH, { x: d.x, y: 1.1, z: d.z + R + 0.01 });
    k.box(0.36, 0.06, 0.052, '#2a2018', { x: d.x, y: 1.25, z: d.z + R + 0.01 });
    // Pipes up to the ceiling and a ladder.
    for (const [px, pz] of [
      [0.6, 0.4],
      [-0.5, -0.5],
    ]) k.cyl(0.12, 0.12, ROOM.height - 2.7, COPPER, { x: d.x + px, y: 2.7, z: d.z + pz }, 10);
    for (const sx of [-0.25, 0.25]) k.box(0.05, 2.8, 0.05, WOOD, { x: d.x + R + 0.12, z: d.z + sx });
    for (let i = 0; i < 9; i++) k.box(0.05, 0.04, 0.5, WOOD, { x: d.x + R + 0.12, y: 0.3 + i * 0.3, z: d.z });
    k.disc(2.2, '#2f4a2a', { x: d.x - 0.6, y: 0.009, z: d.z + 1.2, sx: 1.3 });
    // Bubbling surface.
    const goo = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5d7a3a }));
    goo.position.set(d.x, 2.66, d.z);
    scene.add(goo);
    const bubbles = [];
    const bMat = new THREE.MeshBasicMaterial({ color: 0x7e9a5a });
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12 + (i % 3) * 0.05, 10, 8), bMat);
      scene.add(b);
      bubbles.push({ b, a: i * 0.9, r: 0.3 + (i % 3) * 0.35, ph: i * 0.37 });
    }
    const light = new THREE.PointLight(0x9aba6a, 0, 9, 1.4);
    light.position.set(d.x, 3.3, d.z);
    scene.add(light);
    // Powered: bright goo, bubbles, a green glow over the rim and on the floor.
    const halo = additiveDisc(7.5, 0x6a8a44);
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
    powerFlash(scene, animated, P, d.x, 3.0, d.z, 0x9aba6a, 7);
    // Sickly, dull: a third of the old neon.
    const dead = new THREE.Color('#151a13');
    const live = new THREE.Color('#5d7a3a');
    animated.push((t) => {
      const L = P.level;
      goo.material.color.copy(dead).lerp(live, L);
      glowMat.color.set(0x1e2a1c).lerp(live, L * 0.6 * (0.85 + 0.15 * Math.sin(t * 3)));
      light.intensity = 3.5 * L * (0.9 + 0.1 * Math.sin(t * 3)) * (1 + 2.5 * (P.flash ?? 0));
      halo.material.opacity = 0.2 * L;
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
    k.box(1.8, H, 1.8, '#26282c', { x: d.x, z: d.z });
    k.box(1.9, 0.12, 1.9, IRON, { x: d.x, y: H, z: d.z });
    k.box(1.86, 0.2, 1.86, COPPER, { x: d.x, y: H - 0.5, z: d.z });
    // Cable trunks into the ceiling.
    for (const [px, pz, c] of [
      [-0.5, -0.5, '#3a2a22'],
      [0.5, -0.5, COPPER],
      [0, 0.5, '#2a2a2e'],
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
    const cols = ['#c98a3c', '#c98a3c', '#e0b060', '#7f98c8', '#1d2733'].map((c) => new THREE.Color(c));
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
      halo.material.opacity = 0.22 * L;
      halo.visible = crown.visible = scan.visible = L > 0.01;
      crown.material.opacity = 0.35 * L;
      scan.position.set(d.x, 0.35 + (0.5 + 0.5 * Math.sin(t * 1.3)) * (H - 1.0), d.z);
      scan.material.opacity = 0.2 * L;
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
    k.cyl(0.75, 0.7, 1.1, COPPER, { x: d.x, z: d.z }, 18);
    k.cyl(0.78, 0.78, 0.08, IRON_DARK, { x: d.x, y: 1.1, z: d.z }, 18);
    k.cyl(0.68, 0.68, 0.02, '#5aa04a', { x: d.x, y: 1.16, z: d.z }, 18);
    k.box(0.1, 0.9, 0.1, IRON_DARK, { x: d.x + 0.8, z: d.z });
    k.disc(1.1, '#2f4a2a', { x: d.x + 0.5, y: 0.007, z: d.z + 0.6, sx: 1.3 });
  },
  cableReel(k, d) {
    k.cyl(0.6, 0.6, 0.08, WOOD_PALE, { x: d.x, z: d.z - 0.35, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
    k.cyl(0.6, 0.6, 0.08, WOOD_PALE, { x: d.x, z: d.z + 0.35, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
    k.cyl(0.45, 0.45, 0.62, '#ff9f43', { x: d.x, z: d.z, rx: Math.PI / 2, center: true, y: 0.6 }, 18);
  },
  glassBin(k, d) {
    k.cyl(0.3, 0.26, 0.85, WOOD, { x: d.x, z: d.z }, 14);
    for (const y of [0.15, 0.6]) k.cyl(0.3, 0.3, 0.04, IRON_DARK, { x: d.x, y, z: d.z }, 14);
    k.cyl(0.32, 0.32, 0.05, WOOD_DARK, { x: d.x, y: 0.85, z: d.z }, 14);
    k.box(0.3, 0.12, 0.01, PARCH, { x: d.x, y: 0.4, z: d.z + 0.29 });
  },
};


// ---- Solid junk (collides). Built around the origin; the caller places it. ----
const JUNK = {
  barrel(k, c, r) {
    // Oak barrels with iron hoops; whatever was in them has seen better days.
    const col = [WOOD, '#4a3220', WOOD_PALE, '#3e2a1a'][r.int(4)];
    const spill = ['#2a2018', '#2f3a24', '#3a1e1a', '#2a2a30'][r.int(4)];
    if (r() < 0.25) {
      // Knocked over.
      k.cyl(0.3, 0.3, 0.9, col, { y: 0.3, rz: Math.PI / 2, center: true }, 14);
      for (const x of [-0.25, 0.25]) k.cyl(0.31, 0.31, 0.05, IRON_DARK, { x, y: 0.3, rz: Math.PI / 2, center: true }, 14);
      k.disc(0.6, spill, { x: 0.7, y: 0.006, z: 0.2, sx: 1.4 }, 14);
      return;
    }
    k.cyl(0.32, 0.32, 0.92, col, {}, 14);
    k.cyl(0.33, 0.33, 0.05, IRON_DARK, { y: 0.12 }, 14);
    k.cyl(0.33, 0.33, 0.05, IRON_DARK, { y: 0.75 }, 14);
    k.cyl(0.29, 0.29, 0.02, WOOD_DARK, { y: 0.92 }, 14);
    if (r() < 0.5) k.box(0.2, 0.2, 0.01, PARCH, { y: 0.45, z: 0.32 });
  },
  drum(k, c, r) {
    k.cyl(0.29, 0.29, 0.88, r() < 0.5 ? IRON : '#3a3a34', {}, 14);
    k.cyl(0.3, 0.3, 0.04, IRON_DARK, { y: 0.86 }, 14);
    k.box(0.3, 0.3, 0.01, OCHRE, { y: 0.35, z: 0.29 });
    k.box(0.12, 0.12, 0.012, '#2a2018', { y: 0.44, z: 0.291, rz: Math.PI / 4 });
  },
  crate(k, c, r) {
    crateBox(k, 0.8, 0.78, 0.8, 0, r);
  },
  crateStack(k, c, r) {
    crateBox(k, 0.85, 0.78, 0.85, 0, r);
    k.at({ y: 0.78, ry: (r() - 0.5) * 0.5, x: (r() - 0.5) * 0.1 }, (kk) => crateBox(kk, 0.7, 0.66, 0.7, 0, r));
  },
  boxPile(k, c, r) {
    const tan = ['#6b5236', '#7a6040', SACK];
    k.box(0.6, 0.45, 0.5, tan[0], { x: -0.2, z: 0.1, ry: 0.2 });
    k.box(0.5, 0.4, 0.45, tan[1], { x: 0.28, z: -0.15, ry: -0.3 });
    k.box(0.45, 0.3, 0.4, tan[2], { x: -0.1, y: 0.45, z: 0.05, ry: 0.6 });
    k.box(0.5, 0.02, 0.06, '#8a7a5a', { x: -0.2, y: 0.45, z: 0.1, ry: 0.2 });
    if (r() < 0.6) k.box(0.4, 0.06, 0.3, PARCH, { x: 0.35, y: 0.4, z: -0.15, ry: 0.5 });
  },
  trolley(k, c, r) {
    k.box(1.0, 0.04, 0.55, WOOD, { y: 0.32 });
    k.box(1.0, 0.04, 0.55, WOOD, { y: 0.82 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.box(0.03, 0.75, 0.03, IRON, { x: sx * 0.47, y: 0.1, z: sz * 0.25 });
      k.cyl(0.05, 0.05, 0.04, '#2c2a33', { x: sx * 0.47, y: 0.05, z: sz * 0.25, rx: Math.PI / 2, center: true }, 10);
    }
    for (let i = 0; i < 4; i++) k.cyl(0.05, 0.05, 0.18, i % 2 ? '#b8c4c0' : C[r.int(8)], { x: -0.35 + i * 0.22, y: 0.86, z: (r() - 0.5) * 0.3 }, 8);
    k.box(0.5, 0.25, 0.4, WOOD_PALE, { x: 0.1, y: 0.36, ry: 0.2 });
  },
  spool(k, c, r) {
    k.cyl(0.46, 0.46, 0.06, WOOD_PALE, {}, 16);
    k.cyl(0.32, 0.32, 0.42, CABLE, { y: 0.06 }, 16);
    k.cyl(0.46, 0.46, 0.06, WOOD_PALE, { y: 0.48 }, 16);
  },
  glassBin(k, c) {
    DECOR.glassBin(k, { x: 0, z: 0 });
  },
  vat(k, c, r) {
    k.cyl(0.7, 0.66, 1.1, COPPER, {}, 18);
    k.cyl(0.73, 0.73, 0.08, IRON_DARK, { y: 1.1 }, 18);
    k.cyl(0.64, 0.64, 0.02, ['#5aa04a', '#8a5aa8', '#b07a3a'][r.int(3)], { y: 1.16 }, 18);
    k.box(0.1, 0.9, 0.1, IRON_DARK, { x: 0.75 });
    k.disc(1.0, '#2f4a2a', { x: 0.4, y: 0.007, z: 0.6, sx: 1.3 });
  },
  cableReel(k, c, r) {
    k.cyl(0.55, 0.55, 0.08, WOOD_PALE, { z: -0.33, rx: Math.PI / 2, center: true, y: 0.55 }, 18);
    k.cyl(0.55, 0.55, 0.08, WOOD_PALE, { z: 0.33, rx: Math.PI / 2, center: true, y: 0.55 }, 18);
    k.cyl(0.42, 0.42, 0.6, CABLE, { rx: Math.PI / 2, center: true, y: 0.55 }, 18);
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
    if (r() < 0.6) k.box(0.7, 0.35, 0.6, '#6b5236', { y: 0.15, ry: 0.3 });
  },
  stool(k, c, r) {
    k.cyl(0.2, 0.2, 0.05, WOOD, { y: 0.58 }, 14);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      k.box(0.03, 0.6, 0.03, WOOD_DARK, { x: Math.cos(a) * 0.15, z: Math.sin(a) * 0.15, rx: Math.sin(a) * 0.15, rz: -Math.cos(a) * 0.15 });
    }
  },
};

function crateBox(k, w, h, d, y, r) {
  k.box(w, h, d, WOOD_PALE, { y });
  k.box(w + 0.02, 0.07, d + 0.02, IRON_DARK, { y: y + h * 0.15 });
  k.box(w + 0.02, 0.07, d + 0.02, IRON_DARK, { y: y + h * 0.78 });
  if (r() < 0.4) k.box(w * 0.4, h * 0.3, 0.01, PARCH, { y: y + h * 0.35, z: d / 2 + 0.005 });
}

// ---- Loose litter (walk-through), instanced, fading with the stations near it ----
const LITTER = {
  // Dark and wet: a thin lighter rim where it catches the light, a darker body.
  puddle: {
    tint: true,
    build: (k) =>
      k
        .disc(0.57, '#b0b0b0', { y: 0.004, sx: 1.4 }, 18)
        .disc(0.54, '#4a4a4a', { y: 0.008, sx: 1.4 }, 18)
        .disc(0.12, '#8a8a8a', { x: -0.2, y: 0.011, z: -0.12, sx: 2.2 }, 10)
        .disc(0.19, '#b0b0b0', { x: 0.7, y: 0.004, z: 0.25 }, 10)
        .disc(0.17, '#4a4a4a', { x: 0.7, y: 0.008, z: 0.25 }, 10),
  },
  cableHeap: {
    outline: true,
    build: (k) => {
      for (let i = 0; i < 4; i++) k.torus(0.24 + i * 0.05, 0.02, CABLE, { x: i * 0.05, y: 0.02 + i * 0.012, rx: Math.PI / 2 + (i - 1.5) * 0.15, ry: i }, Math.PI * 2, 16);
    },
  },
  bucket: {
    outline: true,
    build: (k) => {
      k.cyl(0.18, 0.15, 0.3, WOOD, { y: 0.18, rz: Math.PI / 2, center: true }, 12);
      k.disc(0.4, '#3d4a44', { x: 0.45, y: 0.006, sx: 1.5 }, 12);
    },
  },
  paper: {
    build: (k) => {
      const r = rng(9);
      for (let i = 0; i < 6; i++) k.box(0.21, 0.004, 0.29, i % 3 ? PARCH : '#b8a77f', { x: (r() - 0.5) * 0.8, y: 0.004 + i * 0.001, z: (r() - 0.5) * 0.6, ry: r() * 3 });
      k.box(0.1, 0.004, 0.02, '#2a2018', { x: 0.1, y: 0.012, z: 0.05, ry: 0.4 });
    },
  },
  stool: {
    outline: true,
    build: (k) => {
      k.cyl(0.2, 0.2, 0.05, WOOD, { y: 0.2, rz: Math.PI / 2, center: true }, 14);
      for (let i = 0; i < 3; i++) k.box(0.6, 0.03, 0.03, WOOD_DARK, { x: 0.32, y: 0.2 + Math.cos(i * 2.1) * 0.12, z: Math.sin(i * 2.1) * 0.12 });
    },
  },
  glassBits: {
    build: (k) => {
      const r = rng(4);
      for (let i = 0; i < 9; i++) k.shard([[0, 0], [0.06 + r() * 0.06, 0.02], [0.02, 0.06 + r() * 0.05]], 0.008, i % 3 ? '#7f9088' : '#a3aa98', { x: (r() - 0.5) * 0.7, y: 0.004, z: (r() - 0.5) * 0.6, ry: r() * 6 });
    },
  },
  rag: { tint: true, build: (k) => k.box(0.35, 0.03, 0.28, '#ffffff', { y: 0.005, ry: 0.3, rz: 0.05 }).box(0.2, 0.04, 0.2, '#ffffff', { x: 0.12, y: 0.01, z: 0.08, ry: 1 }) },
  cone: {
    outline: true,
    build: (k) => {
      // (The layout still calls it a cone.) A guttered candle stub on an
      // iron pricket stand, wax run down over the dish.
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        k.box(0.025, 0.36, 0.025, IRON_DARK, { x: Math.cos(a) * 0.09, z: Math.sin(a) * 0.09, rx: Math.sin(a) * 0.25, rz: -Math.cos(a) * 0.25 });
      }
      k.cyl(0.13, 0.1, 0.03, IRON_DARK, { y: 0.34 }, 12);
      k.cyl(0.055, 0.06, 0.14, '#b8ab88', { y: 0.37 }, 10);
      k.cyl(0.07, 0.075, 0.015, '#a89a78', { y: 0.37 }, 10);
      k.sphere(0.022, '#a89a78', { x: 0.05, y: 0.42, z: 0.02, sy: 1.8 }, 6, 5);
      k.box(0.006, 0.03, 0.006, '#141210', { y: 0.51 });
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
const LITTER_TINTS = ['#3f7a72', '#5a7a3a', '#6a4a7a', '#7a3a34', '#8a7436', '#3a4e70', '#5a5446', '#7a5030'];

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

// Ashlar: four courses of staggered blocks over 2 x 2 m, dark mortar, soot
// streaks. Tiles both ways.
function stoneBlockTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(1717);
  g.fillStyle = '#141416';
  g.fillRect(0, 0, S, S);
  const CH = S / 4; // one course: 0.5 m
  const M = 5; // mortar
  const wrapX = (fn) => {
    for (const dx of [-S, 0, S]) fn(dx);
  };
  for (let j = 0; j < 4; j++) {
    const y = j * CH;
    const lens = [];
    let sum = 0;
    while (sum < S - 150) {
      const L = 154 + r() * 128; // 0.6 - 1.1 m
      lens.push(L);
      sum += L;
    }
    const k = S / sum;
    let x = r() * S;
    for (const L0 of lens) {
      const L = L0 * k;
      const v = 168 + Math.round((r() - 0.5) * 28);
      const warm = Math.round((r() - 0.5) * 8);
      const stain = r() < 0.3;
      wrapX((dx) => {
        const bx = x + dx + M / 2;
        const by = y + M / 2;
        const bw = L - M;
        const bh = CH - M;
        g.fillStyle = `rgb(${v + warm},${v},${v - warm - 3})`;
        g.fillRect(bx, by, bw, bh);
        // A worn bevel: lit top and left, shadowed bottom and right.
        g.fillStyle = 'rgba(255,255,255,0.09)';
        g.fillRect(bx, by, bw, 5);
        g.fillRect(bx, by, 4, bh);
        g.fillStyle = 'rgba(0,0,0,0.28)';
        g.fillRect(bx, by + bh - 7, bw, 7);
        g.fillRect(bx + bw - 5, by, 5, bh);
      });
      const rr = rng(Math.floor(x * 31 + j * 977));
      wrapX((dx) => {
        g.save();
        g.beginPath();
        g.rect(x + dx + M / 2, y + M / 2, L - M, CH - M);
        g.clip();
        if (stain) {
          const sx = x + dx + rr() * L;
          const sy = y + rr() * CH;
          const rad = 30 + rr() * 60;
          const grd = g.createRadialGradient(sx, sy, 0, sx, sy, rad);
          grd.addColorStop(0, 'rgba(20,16,12,0.35)');
          grd.addColorStop(1, 'rgba(20,16,12,0)');
          g.fillStyle = grd;
          g.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
        }
        for (let q = 0; q < 140; q++) {
          const s = rr() < 0.5 ? 255 : 0;
          g.fillStyle = `rgba(${s},${s},${s},${0.05 + rr() * 0.1})`;
          g.fillRect(x + dx + rr() * L, y + rr() * CH, 1 + rr() * 3, 1 + rr() * 2);
        }
        // a chip off a corner now and then
        if (rr() < 0.35) {
          g.fillStyle = 'rgba(20,20,22,0.8)';
          g.beginPath();
          const cxp = x + dx + (rr() < 0.5 ? M / 2 : L - M / 2);
          const cyp = y + (rr() < 0.5 ? M / 2 : CH - M / 2);
          g.arc(cxp, cyp, 5 + rr() * 7, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      });
      x += L;
    }
  }
  // Soot and water streaks running down.
  for (let i = 0; i < 18; i++) {
    const x = r() * S;
    const y = r() * S;
    const len = 60 + r() * 220;
    const w = 2 + r() * 5;
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0]) {
        const grd = g.createLinearGradient(0, y + dy, 0, y + dy + len);
        grd.addColorStop(0, 'rgba(12,10,8,0.25)');
        grd.addColorStop(1, 'rgba(12,10,8,0)');
        g.fillStyle = grd;
        g.fillRect(x + dx, y + dy, w, len);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Flagstones over 3 x 3 m: four courses of slabs 0.75 - 1.5 m long with
// staggered, uneven joints, worn edges and a few cracks. Tiles both ways.
function flagstoneTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(4242);
  g.fillStyle = '#2b2823';
  g.fillRect(0, 0, S, S);
  const U = S / 4; // 0.75 m
  const slabs = [];
  for (let j = 0; j < 4; j++) {
    const lens = [];
    let sum = 0;
    while (sum < 4) {
      const L = sum >= 3 ? 4 - sum : r() < 0.45 ? 2 : 1;
      lens.push(L);
      sum += L;
    }
    let x = Math.floor(r() * 4) * U + (j % 2) * U * 0.5;
    for (const L of lens) {
      slabs.push([x, j * U, L * U, U]);
      x += L * U;
    }
  }
  const J = 7; // corner jitter
  for (const [x0, y0, w, h] of slabs) {
    const q = [
      [x0 + 3 + (r() - 0.5) * J, y0 + 3 + (r() - 0.5) * J],
      [x0 + w - 3 + (r() - 0.5) * J, y0 + 3 + (r() - 0.5) * J],
      [x0 + w - 3 + (r() - 0.5) * J, y0 + h - 3 + (r() - 0.5) * J],
      [x0 + 3 + (r() - 0.5) * J, y0 + h - 3 + (r() - 0.5) * J],
    ];
    const v = 150 + Math.round((r() - 0.5) * 56);
    const tint = r();
    const col = tint < 0.2 ? [v + 6, v + 2, v - 8] : tint < 0.35 ? [v - 6, v, v - 2] : [v + 2, v + 1, v - 3];
    const rr = rng(Math.floor(x0 * 7 + y0 * 131));
    const stain = rr() < 0.4;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x0 + ox > S || x0 + w + ox < 0 || y0 + oy > S || y0 + h + oy < 0) continue;
        g.save();
        g.beginPath();
        q.forEach(([x, y], k) => (k ? g.lineTo(x + ox, y + oy) : g.moveTo(x + ox, y + oy)));
        g.closePath();
        g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        g.fill();
        g.clip();
        // Worn: the middle a touch lighter, the edges darker.
        const cx0 = x0 + ox + w / 2;
        const cy0 = y0 + oy + h / 2;
        const grd = g.createRadialGradient(cx0, cy0, 0, cx0, cy0, Math.max(w, h) * 0.7);
        grd.addColorStop(0, 'rgba(255,248,235,0.07)');
        grd.addColorStop(0.65, 'rgba(0,0,0,0)');
        grd.addColorStop(1, 'rgba(0,0,0,0.32)');
        g.fillStyle = grd;
        g.fillRect(x0 + ox - 10, y0 + oy - 10, w + 20, h + 20);
        const rq = rng(Math.floor(x0 * 7 + y0 * 131));
        if (stain) {
          const sx = x0 + ox + rq() * w;
          const sy = y0 + oy + rq() * h;
          const rad = 25 + rq() * 50;
          const sg = g.createRadialGradient(sx, sy, 0, sx, sy, rad);
          sg.addColorStop(0, 'rgba(25,18,10,0.3)');
          sg.addColorStop(1, 'rgba(25,18,10,0)');
          g.fillStyle = sg;
          g.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
        }
        for (let k = 0; k < (w * h) / 60; k++) {
          const s2 = rq() < 0.5 ? 255 : 0;
          g.fillStyle = `rgba(${s2},${s2},${s2},${0.04 + rq() * 0.08})`;
          g.fillRect(x0 + ox + rq() * w, y0 + oy + rq() * h, 1 + rq() * 3, 1 + rq() * 3);
        }
        g.restore();
      }
    }
  }
  // Cracks.
  g.strokeStyle = 'rgba(30,26,22,0.8)';
  g.lineWidth = 1.4;
  for (let k = 0; k < 5; k++) {
    let x = 40 + r() * (S - 80);
    let y = 40 + r() * (S - 80);
    let a = r() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    for (let s2 = 0; s2 < 5; s2++) {
      a += (r() - 0.5) * 1.2;
      x += Math.cos(a) * (6 + r() * 12);
      y += Math.sin(a) * (6 + r() * 12);
      g.lineTo(x, y);
    }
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
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.04), new THREE.MeshBasicMaterial({ color: 0x241a12 }));
    frame.position.z = -0.03;
    mesh.add(frame);
  }
  return { canvas, tex, mesh, g: canvas.getContext('2d') };
}

// ---- Wall art: stencilled wing names and safety posters ------------------------

// A flat transparent canvas decal for walls. `paint(g, W, H)` draws it.
function wallDecal(w, h, paint, pxPerM = 96, lit = true) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * pxPerM);
  canvas.height = Math.round(h * pxPerM);
  paint(canvas.getContext('2d'), canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Lit like the wall, so a poster in a dark corner stays dark.
  const mat = lit ? new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false }) : new THREE.MeshBasicMaterial({ map: tex, color: 0xd6d0c4, transparent: true, depthWrite: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

const FONT = 'Georgia, "Times New Roman", "DejaVu Serif", serif';
const INK = '#2a2018';
const PAPER = '#cdbf9a';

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
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.strokeRect(3, 3, W - 6, H - 6);
    g.fillStyle = headColor;
    g.fillRect(6, 6, W - 12, H * 0.2);
    g.fillStyle = PAPER;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${H * 0.12}px ${FONT}`;
    g.fillText(head, W / 2, 6 + H * 0.1);
    icon(g, W / 2, H * 0.5, H * 0.2);
    g.fillStyle = INK;
    g.font = `700 ${H * 0.085}px ${FONT}`;
    g.fillText(line1, W / 2, H * 0.78);
    g.font = `italic 400 ${H * 0.065}px ${FONT}`;
    g.fillStyle = '#5a4a38';
    g.fillText(line2, W / 2, H * 0.89);
    age(g, W, H, head.length * 13 + line1.length);
  };
}

// Damp, foxing and a darkened edge: paper that has hung here for decades.
function age(g, W, H, seed) {
  const r = rng(seed);
  for (let i = 0; i < 7; i++) {
    const x = r() * W;
    const y = r() * H;
    const rad = W * (0.08 + r() * 0.25);
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(90,60,30,${0.1 + r() * 0.18})`);
    grd.addColorStop(1, 'rgba(90,60,30,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const e = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  e.addColorStop(0, 'rgba(40,25,10,0)');
  e.addColorStop(1, 'rgba(40,25,10,0.45)');
  g.fillStyle = e;
  g.fillRect(0, 0, W, H);
}

const ICONS = {
  hazard(g, x, y, r) {
    g.fillStyle = '#b08a2e';
    g.strokeStyle = INK;
    g.lineWidth = r * 0.12;
    g.beginPath();
    g.moveTo(x, y - r);
    g.lineTo(x + r * 1.1, y + r * 0.85);
    g.lineTo(x - r * 1.1, y + r * 0.85);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = INK;
    g.font = `900 ${r * 1.1}px ${FONT}`;
    g.fillText('!', x, y + r * 0.25);
  },
  drop(g, x, y, r) {
    g.fillStyle = '#2f7c72';
    g.beginPath();
    g.moveTo(x, y - r);
    g.bezierCurveTo(x + r * 0.9, y, x + r * 0.8, y + r * 0.9, x, y + r * 0.9);
    g.bezierCurveTo(x - r * 0.8, y + r * 0.9, x - r * 0.9, y, x, y - r);
    g.fill();
  },
  bolt(g, x, y, r) {
    g.fillStyle = '#b06a2a';
    g.beginPath();
    for (const [a, b] of [[0.2, -1], [-0.55, 0.15], [-0.05, 0.15], [-0.25, 1], [0.55, -0.2], [0.05, -0.2]]) g.lineTo(x + a * r, y + b * r);
    g.closePath();
    g.fill();
  },
  goggles(g, x, y, r) {
    g.strokeStyle = INK;
    g.lineWidth = r * 0.16;
    g.fillStyle = '#7a6aa0';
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
    g.fillStyle = INK;
    g.fillRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    g.fillStyle = '#c05a40';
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
  const wet = ['CAUTION', '#7a5a1e', ICONS.hazard, 'WET FLOOR', 'Mop before you hop'];
  const spill = ['DAYS SINCE', '#6a2a22', ICONS.counter, 'LAST SPILL', 'Keep it that way'];
  const decant = ['REMEMBER', '#24504a', ICONS.drop, 'LIKE GOES', 'WITH LIKE'];
  const volt = ['DANGER', '#7a3a1a', ICONS.bolt, 'HIGH VOLTAGE', 'No crossed wires'];
  const tidy = ['NOTICE', '#2a3550', ICONS.hazard, 'TIDY CABLES', 'Tangles cost lives'];
  const glass = ['WARNING', '#4a3a60', ICONS.goggles, 'WEAR GOGGLES', 'Glass bites'];
  const sharp = ['CAUTION', '#7a5a1e', ICONS.hazard, 'SHARP EDGES', 'Mind the shards'];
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
  add(wallDecal(1.5, 1.3, staffNotice, 256, false), 0, 1.32, 10.17, 0);
}

// ---- Gothic windows high on the outer walls, and moonlight falling in ----------
// Two decals per window: the moonlit glass with its tracery in silhouette
// (unlit), and the stone surround (lit like the wall). Returns the light
// shafts, which hide in the overview.
// Ceiling boards: 4 x 4 m of dark planks with joints and soot.
function ceilingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = rng(4242);
  const n = 12;
  const h = 256 / n;
  for (let i = 0; i < n; i++) {
    const v = 52 + Math.floor(r() * 22);
    g.fillStyle = `rgb(${v},${Math.floor(v * 0.78)},${Math.floor(v * 0.6)})`;
    g.fillRect(0, i * h, 256, h);
    // Grain.
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `rgba(20,12,6,${0.08 + r() * 0.1})`;
      g.fillRect(0, i * h + r() * h, 256, 1);
    }
    // A butt joint somewhere along the board.
    g.fillStyle = 'rgba(10,6,3,0.8)';
    g.fillRect(Math.floor(r() * 256), i * h, 2, h);
    g.fillStyle = 'rgba(8,5,2,0.9)';
    g.fillRect(0, i * h, 256, 2);
  }
  // Soot.
  for (let k = 0; k < 20; k++) {
    const x = r() * 256;
    const y = r() * 256;
    const grd = g.createRadialGradient(x, y, 0, x, y, 30 + r() * 50);
    grd.addColorStop(0, 'rgba(0,0,0,0.35)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function gothicWindows(scene) {
  const WW = 1.5;
  const WH = 2.1;
  const Y = 4.3;
  const PX = 128;
  const cw = Math.round(WW * PX);
  const ch = Math.round(WH * PX);
  // Outline of a pointed (equilateral) arch, inset by m pixels.
  const arch = (g, m) => {
    const x0 = m;
    const x1 = cw - m;
    const rad = x1 - x0;
    const spring = m + rad * 0.866; // springline: the apex sits m from the top
    g.beginPath();
    g.moveTo(x0, ch - m * 0.5);
    g.lineTo(x0, spring);
    g.arc(x1, spring, rad, Math.PI, (Math.PI * 4) / 3);
    g.arc(x0, spring, rad, (Math.PI * 5) / 3, Math.PI * 2);
    g.lineTo(x1, ch - m * 0.5);
    g.closePath();
    return spring;
  };
  const glassCanvas = document.createElement('canvas');
  glassCanvas.width = cw;
  glassCanvas.height = ch;
  {
    const g = glassCanvas.getContext('2d');
    arch(g, 14);
    g.save();
    g.clip();
    const grd = g.createLinearGradient(0, 0, cw * 0.4, ch);
    grd.addColorStop(0, '#5d7298');
    grd.addColorStop(0.5, '#33415c');
    grd.addColorStop(1, '#1b2232');
    g.fillStyle = grd;
    g.fillRect(0, 0, cw, ch);
    // Diamond leading, with a few panes catching more of the moon.
    const r = rng(77);
    const q = 22;
    for (let y = -q; y < ch + q; y += q) {
      for (let x = -q; x < cw + q; x += q) {
        if (r() < 0.22) {
          g.fillStyle = `rgba(170,195,235,${0.08 + r() * 0.14})`;
          g.beginPath();
          g.moveTo(x, y - q / 2);
          g.lineTo(x + q / 2, y);
          g.lineTo(x, y + q / 2);
          g.lineTo(x - q / 2, y);
          g.fill();
        }
      }
    }
    g.strokeStyle = 'rgba(12,12,16,0.85)';
    g.lineWidth = 1.5;
    for (let k = -ch; k < cw + ch; k += q) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k + ch, ch);
      g.moveTo(k, 0);
      g.lineTo(k - ch, ch);
      g.stroke();
    }
    // Tracery in silhouette: a mullion, two lancet heads and a roundel.
    g.strokeStyle = '#121214';
    g.fillStyle = '#121214';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(cw / 2, ch);
    g.lineTo(cw / 2, ch * 0.42);
    g.stroke();
    g.lineWidth = 7;
    for (const s of [-1, 1]) {
      const lx = cw / 2 + s * cw * 0.21;
      const lw = cw * 0.2;
      g.beginPath();
      g.arc(lx + lw, ch * 0.44, lw * 2, Math.PI, Math.PI * 1.17);
      g.stroke();
      g.beginPath();
      g.arc(lx - lw, ch * 0.44, lw * 2, Math.PI * 1.83, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 7;
    g.beginPath();
    g.arc(cw / 2, ch * 0.25, cw * 0.15, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 4;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(cw / 2 + Math.cos(k * Math.PI / 2) * cw * 0.065, ch * 0.25 + Math.sin(k * Math.PI / 2) * cw * 0.065, cw * 0.06, 0, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(0, ch * 0.72);
    g.lineTo(cw, ch * 0.72);
    g.stroke();
    g.restore();
  }
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = cw;
  frameCanvas.height = ch;
  {
    const g = frameCanvas.getContext('2d');
    arch(g, 0);
    g.fillStyle = '#8f8b84';
    g.fill();
    // voussoir joints round the head, jamb joints down the sides
    g.save();
    arch(g, 0);
    g.clip();
    g.strokeStyle = 'rgba(15,15,17,0.9)';
    g.lineWidth = 3;
    for (let k = 1; k < 9; k++) {
      const yy = ch - k * 26;
      g.beginPath();
      g.moveTo(0, yy);
      g.lineTo(22, yy);
      g.moveTo(cw - 22, yy);
      g.lineTo(cw, yy);
      g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(0, 0, cw, ch);
    g.restore();
    g.globalCompositeOperation = 'destination-out';
    arch(g, 14);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // the sill
    g.fillStyle = '#7a7670';
    g.fillRect(0, ch - 12, cw, 12);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(0, ch - 4, cw, 4);
  }
  const mk = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const glassMat = new THREE.MeshBasicMaterial({ map: mk(glassCanvas), transparent: true, depthWrite: false });
  const frameMat = new THREE.MeshToonMaterial({ map: mk(frameCanvas), alphaTest: 0.5, gradientMap });
  const quad = new THREE.PlaneGeometry(WW, WH);
  const { minX, maxX, minZ, maxZ } = ROOM;
  // Keep clear of the beam corbels on the north and south walls.
  const beamXs = [];
  for (let x = minX + 3.25 + 0.6; x < maxX - 1; x += 6.5) beamXs.push(x);
  const clearOfBeams = (x) => {
    const b = beamXs.find((bx) => Math.abs(bx - x) < 1.15);
    return b == null ? x : x + (x > b ? 1.15 - (x - b) : -(1.15 - (b - x)));
  };
  const spots = [];
  for (let x = minX + 9.75; x < maxX - 2; x += 9.5) {
    spots.push({ x: clearOfBeams(x), z: minZ + 0.02, ry: 0, side: 'N' });
    if (x + 4 < maxX - 2) spots.push({ x: clearOfBeams(x + 4), z: maxZ - 0.02, ry: Math.PI, side: 'S' });
  }
  for (let z = minZ + 11; z < maxZ - 3; z += 10) {
    spots.push({ x: minX + 0.02, z, ry: Math.PI / 2, side: 'W' });
    spots.push({ x: maxX - 0.02, z: z + 3, ry: -Math.PI / 2, side: 'E' });
  }
  // A deep reveal: a stone surround the shape of the arch stands 0.32 m out of
  // the wall in front of the glass, over a sill.
  const DEPTH = 0.32;
  const revealGeo = (() => {
    const m = 14 / PX;
    const w = WW - 2 * m;
    const rad = w;
    const x0 = -WW / 2 + m;
    const x1 = WW / 2 - m;
    const spring = -WH / 2 + (WH - m - rad * 0.866);
    const sh = new THREE.Shape();
    sh.moveTo(x0, -WH / 2 + m * 0.5);
    sh.lineTo(x1, -WH / 2 + m * 0.5);
    sh.lineTo(x1, spring);
    sh.absarc(x0, spring, rad, 0, Math.PI / 3, false);
    sh.absarc(x1, spring, rad, (Math.PI * 2) / 3, Math.PI, false);
    sh.lineTo(x0, -WH / 2 + m * 0.5);
    return new THREE.ExtrudeGeometry(sh, { depth: DEPTH, bevelEnabled: false, curveSegments: 10 });
  })();
  const revealMats = [new THREE.MeshBasicMaterial({ visible: false }), new THREE.MeshToonMaterial({ color: '#34343a', gradientMap, side: THREE.DoubleSide })];
  const sillGeo = new THREE.BoxGeometry(WW + 0.2, 0.1, 0.22);
  const sillMat = new THREE.MeshToonMaterial({ color: '#4a4a4e', gradientMap });
  for (const sp of spots) {
    const dir = new THREE.Vector3(Math.sin(sp.ry), 0, Math.cos(sp.ry)); // into the room
    const rv = new THREE.Mesh(revealGeo, revealMats);
    rv.position.set(sp.x, Y, sp.z);
    rv.rotation.y = sp.ry;
    scene.add(rv);
    const sill = new THREE.Mesh(sillGeo, sillMat);
    sill.position.set(sp.x + dir.x * (DEPTH + 0.02), Y - WH / 2 - 0.02, sp.z + dir.z * (DEPTH + 0.02));
    sill.rotation.y = sp.ry;
    scene.add(sill);
    const gm = new THREE.Mesh(quad, glassMat);
    gm.position.set(sp.x, Y, sp.z);
    gm.rotation.y = sp.ry;
    scene.add(gm);
    const fm = new THREE.Mesh(quad, frameMat);
    fm.position.set(sp.x + dir.x * (DEPTH + 0.005), Y, sp.z + dir.z * (DEPTH + 0.005));
    fm.rotation.y = sp.ry;
    scene.add(fm);
  }
  // Moonlight: six faint shafts from north and west windows, slanting in and down.
  const shafts = [];
  // Soft beams: no flat sides, no hard edge, gone before the floor.
  const shaftMat = beamMaterial({ color: 0x8fa8d8, opacity: 0.11, edge: 1.5, fall: 0.8 });
  const patchMat = new THREE.MeshBasicMaterial({ map: poolTexture(), color: 0x6c84b4, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  const north = spots.filter((s) => s.side === 'N');
  const west = spots.filter((s) => s.side === 'W');
  const pick = [...[1, 3, 5, 7].map((i) => north[i]), ...[0, 2].map((i) => west[i])].filter(Boolean);
  for (const sp of pick) {
    const d = sp.side === 'N' ? new THREE.Vector3(0.28, -0.72, 0.64) : new THREE.Vector3(0.64, -0.72, 0.28);
    d.normalize();
    const top = new THREE.Vector3(sp.x + Math.sin(sp.ry) * 0.05, Y - 0.2, sp.z + Math.cos(sp.ry) * 0.05);
    const L = top.y / -d.y;
    const g = new THREE.CylinderGeometry(0.62, 1.6, L, 24, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().negate()));
    const m = new THREE.Mesh(g, shaftMat);
    m.position.copy(top).addScaledVector(d, L / 2);
    m.renderOrder = 2;
    scene.add(m);
    shafts.push(m);
    const end = top.clone().addScaledVector(d, L);
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), patchMat);
    patch.position.set(end.x, 0.02, end.z);
    patch.scale.set(3.2, 1, 4.4);
    patch.rotation.y = Math.atan2(d.x, d.z);
    patch.renderOrder = -1;
    scene.add(patch);
    shafts.push(patch);
  }
  return shafts;
}

// Pictograms only: keys and mice next to what they do.
function staffNotice(g, W, H) {
  const u = W / 150; // drawing units: the notice is 150 x 130
  const NH = H / u;
  g.save();
  g.scale(u, u);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, 150, NH);
  g.strokeStyle = INK;
  g.lineWidth = 1.6;
  g.strokeRect(1, 1, 148, NH - 2);
  g.fillStyle = '#5a2a22';
  g.fillRect(1, 1, 148, 15);
  g.fillStyle = PAPER;
  g.font = `700 10px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('STAFF NOTICE', 75, 9);
  const key = (x, y, label, w = 10) => {
    g.fillStyle = INK;
    g.beginPath();
    g.roundRect(x, y + 1, w, 10, 2);
    g.fill();
    g.fillStyle = '#e6dcc0';
    g.beginPath();
    g.roundRect(x, y, w, 9.5, 2);
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 0.8;
    g.stroke();
    g.fillStyle = INK;
    g.font = `900 ${label.length > 1 ? 4.5 : 6}px ${FONT}`;
    g.fillText(label, x + w / 2, y + 5);
  };
  const mouse = (x, y, which) => {
    g.fillStyle = '#e6dcc0';
    g.strokeStyle = INK;
    g.lineWidth = 0.9;
    g.beginPath();
    g.roundRect(x, y, 10, 15, 5);
    g.fill();
    g.stroke();
    g.fillStyle = '#a8402e';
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
    g.strokeStyle = INK;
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
    g.strokeStyle = INK;
    g.fillStyle = INK;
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
    } else if (pose === 'drop') {
      // Bending to set a stack of books down by its feet.
      g.moveTo(x, y + 1);
      g.lineTo(x - 2, y + 7);
      g.moveTo(x, y + 1);
      g.lineTo(x + 2, y + 7);
      g.moveTo(x, y - 4);
      g.lineTo(x + 5, y + 2);
      g.stroke();
      const books = ['#5a2338', '#1f4a6e', '#6b7a3a', '#8a5a2a'];
      books.forEach((c, i) => {
        g.fillStyle = c;
        g.strokeStyle = INK;
        g.lineWidth = 0.6;
        const bx = x + 7 + (i % 2 ? 0.8 : -0.6);
        const by = y + 7 - (i + 1) * 2.6;
        g.fillRect(bx, by, 9, 2.4);
        g.strokeRect(bx, by, 9, 2.4);
      });
      g.lineWidth = 1.6;
      g.strokeStyle = INK;
      // A dotted drop line from the hand to the pile.
      g.setLineDash([0.8, 1.2]);
      g.beginPath();
      g.moveTo(x + 11, y - 6);
      g.lineTo(x + 11, y - 3.5);
      g.stroke();
      g.setLineDash([]);
      return;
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
      g.fillStyle = '#6a4a2c';
      g.fillRect(x + 6, y - 2, 9, 2.5);
      g.fillStyle = '#3a5a7a';
      g.fillRect(x + 9, y - 7, 2.2, 5);
      g.fillStyle = '#a8402e';
      g.fillRect(x + 12, y - 7, 2.2, 5);
      return;
    }
    g.stroke();
  };
  const turn = (x, y) => {
    g.strokeStyle = INK;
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
  g.fillStyle = INK;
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
  g.fillStyle = INK;
  g.fillText('+ −', 121, 72);
  key(86, 86, 'F');
  arrow(101, 91);
  figure(118, 94, 'work');
  // Bottom row: G sets down what you carry, anywhere.
  g.strokeStyle = INK;
  g.lineWidth = 0.5;
  g.beginPath();
  g.moveTo(10, 105);
  g.lineTo(140, 105);
  g.stroke();
  key(24, 110, 'G');
  arrow(50, 115);
  figure(66, 118, 'drop');
  // ...or the bottle, set down beside them.
  g.fillStyle = '#3f86e0';
  g.strokeStyle = INK;
  g.lineWidth = 0.7;
  g.beginPath();
  g.arc(90, 121.4, 3.6, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#e6dcc0';
  g.fillRect(88.8, 113.8, 2.4, 4.2);
  g.strokeRect(88.8, 113.8, 2.4, 4.2);
  g.restore();
  age(g, W, H, 7);
}

// Big hanging scoreboard in the break room.
function scoreboard(scene) {
  // Drawn on a 7 x 3.1 m canvas, scaled to the board's size in the layout.
  const b = canvasPlane(7, 3.1);
  const B = LAYOUT.board;
  b.mesh.position.set(B.x, B.y, B.z);
  b.mesh.scale.set(B.w / 7, B.h / 3.1, 1);
  scene.add(b.mesh);
  // Hung from the ceiling on two iron chains.
  {
    const k = new Kit();
    for (const s of [-1, 1]) {
      const x = B.x + s * (B.w / 2 - 0.35);
      const y0 = B.y + B.h / 2 - 0.02;
      const len = ROOM.height - y0;
      k.cyl(0.018, 0.018, len, '#1d1f23', { x, y: y0, z: B.z - 0.03 }, 6);
      k.box(0.12, 0.06, 0.08, '#34373c', { x, y: y0 - 0.02, z: B.z - 0.03 });
    }
    scene.add(new THREE.Mesh(k.build(), toonVC));
  }
  let last = '';
  return {
    set(p) {
      const key = JSON.stringify(p);
      if (key === last) return;
      last = key;
      const { g, canvas } = b;
      const W = canvas.width;
      const H = canvas.height;
      // A chalk slate.
      g.fillStyle = '#1a1c1b';
      g.fillRect(0, 0, W, H);
      const r = rng(31);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(200,200,190,${0.015 + r() * 0.03})`;
        g.beginPath();
        g.ellipse(r() * W, r() * H, 40 + r() * 160, 10 + r() * 40, r() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = '#3a2a1c';
      g.lineWidth = 16;
      g.strokeRect(8, 8, W - 16, H - 16);
      g.fillStyle = '#d8d4c8';
      g.font = `700 64px ${FONT}`;
      g.textBaseline = 'middle';
      // The experiment's charge, one row per Leyden jar on the rack.
      g.font = `700 54px ${FONT}`;
      g.fillText('THE EXPERIMENT', 40, 70);
      g.textAlign = 'right';
      g.fillStyle = '#c9b77a';
      g.font = `700 44px ${FONT}`;
      g.fillText(`CHARGE ${Math.round(p.total * 100)}%`, W - 40, 70);
      g.textAlign = 'left';
      let y = 132;
      const rows = LAYOUT.jobs.filter((z) => p.jobs?.[z.id]).length;
      const rowH = Math.min(43, (H - 132 - 40) / Math.max(1, rows));
      for (const z of LAYOUT.jobs) {
        const zp = p.jobs?.[z.id];
        if (!zp) continue;
        if (JOB_ICON[z.id]) drawIcon(g, JOB_ICON[z.id], 58, y, 15, '#d8d4c8');
        g.fillStyle = '#d8d4c8';
        g.font = `700 34px ${FONT}`;
        g.fillText(z.name, 84, y);
        // A chalk outline of the jar's column, hatched in to its charge.
        g.strokeStyle = 'rgba(216,212,200,0.7)';
        g.lineWidth = 2;
        g.strokeRect(380, y - 12, W - 610, 24);
        const fw = ((W - 610) * zp.solved) / Math.max(1, zp.count);
        g.save();
        g.beginPath();
        g.rect(382, y - 10, Math.max(0, fw - 4), 20);
        g.clip();
        g.strokeStyle = z.color;
        g.lineWidth = 5;
        for (let hx = 370; hx < 380 + fw + 30; hx += 9) {
          g.beginPath();
          g.moveTo(hx, y + 12);
          g.lineTo(hx + 20, y - 12);
          g.stroke();
        }
        g.restore();
        g.fillStyle = '#d8d4c8';
        g.textAlign = 'right';
        g.fillText(`${zp.solved}/${zp.count}`, W - 40, y);
        g.textAlign = 'left';
        y += rowH;
      }
      // Crew on shift: one little janitor cap per person.
      const crew = Math.max(0, p.crew ?? 0);
      g.fillStyle = '#a8a294';
      g.font = `700 34px ${FONT}`;
      g.fillText('ON SHIFT', 40, y + 4);
      for (let i = 0; i < Math.min(crew, 16); i++) {
        const x = 230 + i * 40;
        g.fillStyle = '#c9b77a';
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
