// Builds the lab room from the generated layout (shared/layout/*). Static
// furniture, walls and clutter are merged into a handful of vertex-coloured
// meshes; puzzle stations are rendered separately by stations.js.
import * as THREE from 'three';
import { ROOM, FURNITURE, BUILT, LAYOUT } from '/shared/lab-layout.js';
import { Kit, toonVC, outlineMaterial, gradientMap } from './geom.js';
import { PALETTE } from '/shared/puzzles/palette.js';
import { rng } from '/shared/rng.js';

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

  // ---- Lighting -------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xdff5ea, 0x2c3a33, DIRTY.hemi);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff4e0, 0.9);
  key.position.set(10, 20, 14);
  scene.add(key);
  for (const z of LAYOUT.zones) {
    const r = z.rect;
    const col = new THREE.Color(z.color ?? '#ffe2b0');
    const xs = r.maxX - r.minX > 20 ? [r.minX + (r.maxX - r.minX) * 0.3, r.minX + (r.maxX - r.minX) * 0.7] : [(r.minX + r.maxX) / 2];
    const zs = r.maxZ - r.minZ > 30 ? [r.minZ + (r.maxZ - r.minZ) * 0.3, r.minZ + (r.maxZ - r.minZ) * 0.7] : [(r.minZ + r.maxZ) / 2];
    for (const x of xs) {
      for (const zz of zs) {
        const l = new THREE.PointLight(col.clone().lerp(new THREE.Color('#ffffff'), 0.55), 30, 24, 1.4);
        l.position.set(x, ROOM.height - 0.8, zz);
        scene.add(l);
      }
    }
  }

  // ---- Floor ------------------------------------------------------------------
  const floorTex = tileTexture();
  floorTex.repeat.set(W / 2, D / 2);
  for (const z of LAYOUT.zones) {
    const r = z.rect;
    const tint = z.floor ? new THREE.Color(z.floor) : new THREE.Color('#7c8a84').lerp(new THREE.Color(z.color ?? '#c9b48a'), 0.18);
    const tex = floorTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set((r.maxX - r.minX) / 2, (r.maxZ - r.minZ) / 2);
    const mat = new THREE.MeshToonMaterial({ color: tint, map: tex, gradientMap });
    const f = new THREE.Mesh(new THREE.PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ), mat);
    f.rotation.x = -Math.PI / 2;
    f.position.set((r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2);
    scene.add(f);
    shell.push(f);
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

  // ---- Static furniture, merged -------------------------------------------------
  const kit = new Kit();
  // Wainscot and a coloured stripe around the outer walls, per zone.
  for (const z of LAYOUT.zones) {
    const r = z.rect;
    const col = z.color ?? '#c9b48a';
    const segs = [];
    if (r.minZ === ROOM.minZ) segs.push([(r.minX + r.maxX) / 2, ROOM.minZ + 0.05, r.maxX - r.minX, 0.1]);
    if (r.maxZ === ROOM.maxZ) segs.push([(r.minX + r.maxX) / 2, ROOM.maxZ - 0.05, r.maxX - r.minX, 0.1]);
    if (r.minX === ROOM.minX) segs.push([ROOM.minX + 0.05, (r.minZ + r.maxZ) / 2, 0.1, r.maxZ - r.minZ]);
    if (r.maxX === ROOM.maxX) segs.push([ROOM.maxX - 0.05, (r.minZ + r.maxZ) / 2, 0.1, r.maxZ - r.minZ]);
    for (const [x, zz, w, d] of segs) {
      kit.box(w, 1.1, d, '#46544d', { x, z: zz });
      kit.box(w + 0.02, 0.16, d + 0.02, col, { x, y: 1.1, z: zz });
    }
  }

  for (const f of FURNITURE) {
    if (f.render === false) continue;
    const b = FURN[f.type];
    if (b) b(kit, f, animated, scene);
  }
  for (const d of BUILT.decor) DECOR[d.kind]?.(kit, d, animated, scene);
  guideStripes(kit);
  // Solid clutter stays put (it blocks movement). Loose mess (puddles, cable
  // heaps, litter) goes into four buckets per zone that disappear as the zone
  // gets cleaner.
  const messBuckets = {};
  const looseKits = {};
  let looseN = 0;
  for (const c of BUILT.clutter) {
    if (c.solid) {
      CLUTTER[c.kind]?.(kit, c);
      continue;
    }
    looseKits[c.zone] ??= [new Kit(), new Kit(), new Kit(), new Kit()];
    CLUTTER[c.kind]?.(looseKits[c.zone][looseN++ % 4], c);
  }
  for (const [zid, kits] of Object.entries(looseKits)) {
    messBuckets[zid] = kits.map((kk) => {
      const g = new THREE.Group();
      const geo = kk.build();
      g.add(new THREE.Mesh(geo, toonVC), new THREE.Mesh(geo, outlineMaterial(0.014)));
      scene.add(g);
      return g;
    });
  }

  const staticGeo = kit.build();
  scene.add(new THREE.Mesh(staticGeo, toonVC));
  scene.add(new THREE.Mesh(staticGeo, outlineMaterial(0.014)));

  // Ceiling light panels (unlit).
  const panelGeo = new THREE.BoxGeometry(3, 0.06, 0.5);
  const panelPos = [];
  for (let x = ROOM.minX + 5; x < ROOM.maxX - 2; x += 7) for (let z = ROOM.minZ + 4; z < ROOM.maxZ - 2; z += 6) panelPos.push([x, z]);
  const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xeafff4 }), panelPos.length);
  const m4 = new THREE.Matrix4();
  panelPos.forEach(([x, z], i) => panels.setMatrixAt(i, m4.makeTranslation(x, ROOM.height - 0.04, z)));
  scene.add(panels);

  // ---- Grime: dark blotches that fade as each zone gets cleaned --------------
  const grime = {};
  const grimeTex = blotchTexture();
  for (const z of LAYOUT.zones) {
    if (!z.puzzle) continue;
    const r = rng(z.id.length * 977 + 3);
    const n = 40;
    const mat = new THREE.MeshBasicMaterial({ map: grimeTex, color: 0x4a3a22, transparent: true, opacity: 0.3, depthWrite: false });
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, n);
    const q = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const s = 0.8 + r() * 2.2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
      m4.compose(
        new THREE.Vector3(r.float(z.rect.minX + 1, z.rect.maxX - 1), 0.012 + i * 0.0001, r.float(z.rect.minZ + 1, z.rect.maxZ - 1)),
        q,
        new THREE.Vector3(s, 1, s * (0.6 + r() * 0.6)),
      );
      mesh.setMatrixAt(i, m4);
    }
    mesh.renderOrder = -1;
    scene.add(mesh);
    grime[z.id] = mat;
  }

  // ---- Signs ---------------------------------------------------------------------
  const signs = {};
  for (const z of LAYOUT.zones) {
    if (!z.puzzle) continue;
    signs[z.id] = zoneSigns(scene, z);
  }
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
    // progress: { total: 0..1, zones: { [zoneId]: { solved, count, frac } } }
    setProgress(p) {
      const k = p.total;
      scene.background.copy(DIRTY.bg).lerp(CLEAN.bg, k);
      scene.fog.color.copy(scene.background);
      hemi.intensity = DIRTY.hemi + (CLEAN.hemi - DIRTY.hemi) * k;
      for (const [id, z] of Object.entries(p.zones)) {
        if (grime[id]) grime[id].opacity = 0.3 * (1 - z.frac);
        messBuckets[id]?.forEach((g, k) => (g.visible = z.frac < (k + 1) * 0.22));
        signs[id]?.set(z.solved, z.count);
      }
      board.set(p);
    },
    update(t, dt, camPos) {
      alarm.update(dt);
      if (camPos) for (const s of Object.values(signs)) s.fade(camPos);
      for (const fn of animated) fn(t, dt);
    },
  };
}

// ---- Furniture builders (add to the static kit) -----------------------------

const WOOD = '#9a6a3f';
const STEEL_DARK = '#3b4552';

const FURN = {
  wall(k, f) {
    k.box(f.w, f.h, f.d, '#c9d4ce', { x: f.x, z: f.z });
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
  kiln(k, f, animated, scene) {
    const y = 3.2;
    k.cyl(0.5, 1.6, 1.0, '#5d6f86', { x: f.x, y, z: f.z }, 20);
    k.cyl(1.62, 1.62, 0.12, '#3b4552', { x: f.x, y, z: f.z }, 20);
    k.cyl(0.35, 0.45, ROOM.height - y - 1.0, '#4b5b70', { x: f.x, y: y + 1.0, z: f.z }, 14);
    k.torus(1.6, 0.06, '#ff9f43', { x: f.x, y: y + 0.02, z: f.z, rx: Math.PI / 2 }, Math.PI * 2, 32);
    // Glowing underside.
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb35a }));
    glow.position.set(f.x, y - 0.005, f.z);
    scene.add(glow);
    const light = new THREE.PointLight(0xff9a3c, 30, 12, 1.5);
    light.position.set(f.x, y - 0.6, f.z);
    scene.add(light);
    animated.push((t) => {
      const fl = 0.85 + Math.sin(t * 7) * 0.08 + Math.sin(t * 13.3) * 0.05;
      light.intensity = 30 * fl;
      glow.material.color.setRGB(1, 0.62 + fl * 0.1, 0.3);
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
    const r = rng(Math.round(f.x * 13 + f.z * 7) >>> 0);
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

const DECOR = {
  megaVat(k, d, animated, scene) {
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
    const light = new THREE.PointLight(0x7cff6b, 14, 7, 1.5);
    light.position.set(d.x, 3.3, d.z);
    scene.add(light);
    animated.push((t) => {
      for (const o of bubbles) {
        const k = (t * 0.6 + o.ph) % 1;
        o.b.position.set(d.x + Math.cos(o.a) * o.r, 2.62 + k * 0.5, d.z + Math.sin(o.a) * o.r);
        o.b.scale.setScalar(k < 0.85 ? 0.5 + k : (1 - k) * 9);
      }
    });
  },
  serverTower(k, d, animated, scene) {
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
    const dots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff }), 4 * 6 * 8);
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
    let last = -1;
    animated.push((t) => {
      const tick = Math.floor(t * 6);
      if (tick === last) return;
      last = tick;
      for (const i of lights) dots.setColorAt(i, cols[Math.floor(Math.abs(Math.sin(i * 12.9898 + tick * 0.37) * 43758.5453)) % cols.length]);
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

const CLUTTER = {
  barrel(k, c) {
    const col = ['#e0503a', '#ffd23f', '#3f7fbf'][Math.floor(c.s * 10) % 3];
    k.cyl(c.r, c.r, 0.95 * c.s, col, { x: c.x, z: c.z }, 14);
    k.cyl(c.r + 0.01, c.r + 0.01, 0.05, '#3b4552', { x: c.x, y: 0.3 * c.s, z: c.z }, 14);
    k.cyl(c.r + 0.01, c.r + 0.01, 0.05, '#3b4552', { x: c.x, y: 0.7 * c.s, z: c.z }, 14);
  },
  crate(k, c) {
    const s = c.r * 1.6;
    k.box(s, 0.8 * c.s, s, '#a77b45', { x: c.x, z: c.z, ry: c.ry });
    k.box(s + 0.02, 0.07, s + 0.02, '#7a5630', { x: c.x, y: 0.15, z: c.z, ry: c.ry });
    k.box(s + 0.02, 0.07, s + 0.02, '#7a5630', { x: c.x, y: 0.6 * c.s, z: c.z, ry: c.ry });
  },
  spool(k, c) {
    k.cyl(c.r, c.r, 0.06, '#a77b45', { x: c.x, z: c.z }, 16);
    k.cyl(c.r * 0.7, c.r * 0.7, 0.42, C[Math.floor(c.s * 20) % 8], { x: c.x, y: 0.06, z: c.z }, 16);
    k.cyl(c.r, c.r, 0.06, '#a77b45', { x: c.x, y: 0.48, z: c.z }, 16);
  },
  glassBin(k, c) {
    DECOR.glassBin(k, c);
  },
  bucket(k, c) {
    k.cyl(0.2, 0.16, 0.32, '#f2c94c', { x: c.x, z: c.z }, 12);
    k.box(0.02, 0.5, 0.02, '#9a6a3f', { x: c.x + 0.1, y: 0.1, z: c.z, rz: 0.5 });
  },
  puddle(k, c) {
    k.disc(c.r * c.s, C[Math.floor(c.s * 31) % 8], { x: c.x, y: 0.006, z: c.z, sx: 1.3, ry: c.ry }, 16);
    k.disc(c.r * 0.35, C[Math.floor(c.s * 31) % 8], { x: c.x + c.r, y: 0.007, z: c.z + 0.2, ry: c.ry }, 10);
  },
  cableHeap(k, c) {
    for (let i = 0; i < 4; i++) {
      k.torus(0.25 + i * 0.06, 0.02, C[(i * 3 + Math.floor(c.s * 9)) % 8], { x: c.x + i * 0.05, y: 0.02 + i * 0.012, z: c.z, rx: Math.PI / 2 + (i - 1.5) * 0.15, ry: c.ry + i }, Math.PI * 2, 18);
    }
  },
};

// Painted guide arrows on the break-room floor, one colour per wing, from the
// spawn point to that wing's door.
function guideStripes(k) {
  const hub = LAYOUT.zones.find((z) => !z.puzzle);
  if (!hub) return;
  const sp = LAYOUT.spawn;
  const inHub = (x, z) => x >= hub.rect.minX && x <= hub.rect.maxX && z >= hub.rect.minZ && z <= hub.rect.maxZ;
  for (const z of LAYOUT.zones.filter((z) => z.puzzle)) {
    for (const w of LAYOUT.walls) {
      for (const c of w.doors ?? []) {
        const door = w.x === undefined ? { x: c, z: w.z } : { x: w.x, z: c };
        const r = z.rect;
        const onZone = w.x === undefined ? (w.z === r.minZ || w.z === r.maxZ) && c > r.minX && c < r.maxX : (w.x === r.minX || w.x === r.maxX) && c > r.minZ && c < r.maxZ;
        const onHub = w.x === undefined ? (w.z === hub.rect.minZ || w.z === hub.rect.maxZ) && c > hub.rect.minX && c < hub.rect.maxX : (w.x === hub.rect.minX || w.x === hub.rect.maxX) && c > hub.rect.minZ && c < hub.rect.maxZ;
        if (!onZone || !onHub) continue;
        const dx = door.x - sp.x;
        const dz = door.z - sp.z;
        const len = Math.hypot(dx, dz);
        const ux = dx / len;
        const uz = dz / len;
        const ry = Math.atan2(ux, uz);
        for (let t = 2.2; t < len - 0.6; t += 1.1) {
          const x = sp.x + ux * t;
          const zz = sp.z + uz * t;
          if (!inHub(x, zz)) continue;
          k.shard([[-0.32, 0.1], [0, -0.22], [0.32, 0.1], [0.32, 0.3], [0, 0.02], [-0.32, 0.3]], 0.006, z.color, { x, y: 0.004, z: zz, ry });
        }
      }
    }
  }
}

// ---- Textures -------------------------------------------------------------------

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

// Hanging signs over each doorway into a zone.
function zoneSigns(scene, zone) {
  const boards = [];
  const r = zone.rect;
  for (const w of LAYOUT.walls) {
    for (const c of w.doors ?? []) {
      const p = w.x === undefined ? { x: c, z: w.z } : { x: w.x, z: c };
      // Is this doorway on the zone's edge?
      const onEdge = w.x === undefined ? (w.z === r.minZ || w.z === r.maxZ) && c > r.minX && c < r.maxX : (w.x === r.minX || w.x === r.maxX) && c > r.minZ && c < r.maxZ;
      if (!onEdge) continue;
      // Hang the sign just inside the zone, facing out, so you read it as you
      // approach the door. Single-sided: from inside the zone it's invisible,
      // and the neighbouring zone's sign (facing you) shows instead.
      const b = canvasPlane(2.8, 0.7, 176, false);
      b.mat = b.mesh.children[0].material;
      b.mat.transparent = true;
      if (w.x !== undefined) {
        const sx = Math.sign((r.minX + r.maxX) / 2 - w.x);
        p.x += sx * 0.45;
        b.mesh.rotation.y = -sx * (Math.PI / 2);
      } else {
        const sz = Math.sign((r.minZ + r.maxZ) / 2 - w.z);
        p.z += sz * 0.45;
        b.mesh.rotation.y = sz > 0 ? Math.PI : 0;
      }
      const SY = 4.15;
      b.mesh.position.set(p.x, SY, p.z);
      scene.add(b.mesh);
      // Hanging wires.
      for (const s of [-1, 1]) {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, ROOM.height - SY - 0.35), new THREE.MeshBasicMaterial({ color: 0x222222 }));
        wire.position.set(p.x + (w.x === undefined ? s * 1.3 : 0), (ROOM.height + SY + 0.35) / 2, p.z + (w.x === undefined ? 0 : s * 1.3));
        scene.add(wire);
      }
      boards.push(b);
    }
  }
  const draw = (solved, count) => {
    for (const b of boards) {
      const { g, canvas } = b;
      const W = canvas.width;
      const H = canvas.height;
      g.fillStyle = '#16211d';
      g.fillRect(0, 0, W, H);
      g.fillStyle = zone.color;
      g.fillRect(0, 0, 26, H);
      g.fillStyle = '#f4efe2';
      g.textBaseline = 'middle';
      // Shrink the title until it fits the board.
      const title = zone.name.toUpperCase();
      let fs = 60;
      do {
        g.font = `800 ${fs}px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif`;
        fs -= 2;
      } while (g.measureText(title).width > W - 90 && fs > 20);
      g.fillText(title, 52, H * 0.33);
      g.font = '700 32px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
      g.fillStyle = zone.color;
      g.fillText(`${solved} / ${count} clean`, 52, H * 0.68);
      // Full-width progress bar along the bottom edge.
      const bx = 52;
      const bw = W - bx - 24;
      if (solved > 0) {
        g.fillStyle = '#2c3a34';
        g.fillRect(bx, H - 22, bw, 10);
        g.fillStyle = zone.color;
        g.fillRect(bx, H - 22, (bw * solved) / Math.max(1, count), 10);
      }
      b.tex.needsUpdate = true;
    }
  };
  draw(0, zone.count);
  let last = '';
  return {
    // Fade a board out as you walk under it, so it doesn't hide the room.
    fade(cam) {
      for (const b of boards) {
        const d = Math.hypot(cam.x - b.mesh.position.x, cam.z - b.mesh.position.z);
        const t = Math.min(1, Math.max(0, (d - 5) / 4));
        b.mat.opacity = t * t * (3 - 2 * t);
        b.mesh.visible = b.mat.opacity > 0.02;
      }
    },
    set(solved, count) {
      const k = `${solved}/${count}`;
      if (k === last) return;
      last = k;
      draw(solved, count);
    },
  };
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
  const zone = (id) => LAYOUT.zones.find((z) => z.id === id);
  const E = 0.03; // off the wall
  const { minX, maxX, minZ } = ROOM;
  // Stencilled wing names, big, on each wing's far wall.
  const dec = zone('dec');
  const pat = zone('pat');
  const shd = zone('shd');
  if (dec) add(wallDecal(18, 2.2, stencil(dec.name.toUpperCase(), dec.color)), minX + E, 3.6, 6.5, Math.PI / 2);
  if (pat) add(wallDecal(18, 2.2, stencil(pat.name.toUpperCase(), pat.color)), maxX - E, 3.6, 0, -Math.PI / 2);
  if (shd) add(wallDecal(18, 2.2, stencil(shd.name.toUpperCase(), shd.color)), 0, 3.6, minZ + E, 0);
  // Safety posters along the walls, above the wainscot.
  const P = (args, x, z, ry) => add(wallDecal(1.2, 1.6, poster(...args), 128), x, 2.15, z, ry);
  const wet = ['CAUTION', '#ffd23f', ICONS.hazard, 'WET FLOOR', 'Mop before you hop'];
  const spill = ['DAYS SINCE', '#ff5d73', ICONS.counter, 'LAST SPILL', 'Keep it that way'];
  const decant = ['REMEMBER', '#2ec4b6', ICONS.drop, 'LIKE GOES', 'WITH LIKE'];
  const volt = ['DANGER', '#ff9f43', ICONS.bolt, 'HIGH VOLTAGE', 'No crossed wires'];
  const tidy = ['NOTICE', '#4fa8ff', ICONS.hazard, 'TIDY CABLES', 'Tangles cost lives'];
  const glass = ['WARNING', '#b388ff', ICONS.goggles, 'WEAR GOGGLES', 'Glass bites'];
  const sharp = ['CAUTION', '#ffd23f', ICONS.hazard, 'SHARP EDGES', 'Mind the shards'];
  // Wet Lab: north and south walls.
  P(wet, -40, minZ + E, 0);
  P(spill, -28, minZ + E, 0);
  P(decant, -36, ROOM.maxZ - E, Math.PI);
  P(wet, -24, ROOM.maxZ - E, Math.PI);
  P(spill, minX + E, -14, Math.PI / 2);
  P(decant, minX + E, 20, Math.PI / 2);
  // Switch Room.
  P(volt, 40, minZ + E, 0);
  P(tidy, 26, minZ + E, 0);
  P(volt, 34, ROOM.maxZ - E, Math.PI);
  P(tidy, 22, ROOM.maxZ - E, Math.PI);
  P(volt, maxX - E, -14, -Math.PI / 2);
  P(tidy, maxX - E, 14, -Math.PI / 2);
  // Glassworks.
  P(glass, -12, minZ + E, 0);
  P(sharp, 12, minZ + E, 0);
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
  const b = canvasPlane(7, 2.6);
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
      let y = 142;
      for (const z of LAYOUT.zones) {
        if (!z.puzzle) continue;
        const zp = p.zones[z.id] ?? { solved: 0, count: z.count, frac: 0 };
        g.fillStyle = z.color;
        g.font = '700 40px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
        g.fillText(z.name, 40, y);
        g.fillStyle = '#2c3a34';
        g.fillRect(330, y - 14, W - 560, 28);
        g.fillStyle = z.color;
        g.fillRect(330, y - 14, ((W - 560) * zp.solved) / zp.count, 28);
        g.fillStyle = '#f4efe2';
        g.textAlign = 'right';
        g.fillText(`${zp.solved}/${zp.count}`, W - 40, y);
        g.textAlign = 'left';
        y += 50;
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
