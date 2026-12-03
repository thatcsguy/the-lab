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
    const tint = new THREE.Color('#7c8a84').lerp(new THREE.Color(z.color ?? '#c9b48a'), 0.18);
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
  for (const d of BUILT.decor) DECOR[d.kind]?.(kit, d);
  for (const c of BUILT.clutter) CLUTTER[c.kind]?.(kit, c);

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
    const n = 70;
    const mat = new THREE.MeshBasicMaterial({ map: grimeTex, color: 0x1a140c, transparent: true, opacity: 0.6, depthWrite: false });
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
        if (grime[id]) grime[id].opacity = 0.6 * (1 - z.frac);
        signs[id]?.set(z.solved, z.count);
      }
      board.set(p);
    },
    update(t, dt) {
      alarm.update(dt);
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
    k.box(f.w + 0.06, 0.08, f.d + 0.06, '#7f8f88', { x: f.x, y: f.h, z: f.z });
    k.box(f.w + 0.02, 0.35, f.d + 0.02, '#56655e', { x: f.x, z: f.z });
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

function canvasPlane(w, h, pxPerM = 128) {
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
  mesh.add(front, back);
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
      const b = canvasPlane(3.2, 0.9);
      b.mesh.position.set(p.x, 3.1, p.z);
      if (w.x !== undefined) b.mesh.rotation.y = Math.PI / 2;
      scene.add(b.mesh);
      // Hanging wires.
      for (const s of [-1, 1]) {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, ROOM.height - 3.55), new THREE.MeshBasicMaterial({ color: 0x222222 }));
        wire.position.set(p.x + (w.x === undefined ? s * 1.4 : 0), (ROOM.height + 3.55) / 2, p.z + (w.x === undefined ? 0 : s * 1.4));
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
      g.font = '800 50px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
      g.textBaseline = 'middle';
      g.fillText(zone.name.toUpperCase(), 52, H * 0.36);
      g.font = '700 34px ui-rounded, "Nunito", "Trebuchet MS", system-ui, sans-serif';
      g.fillStyle = zone.color;
      g.fillText(`${solved} / ${count} clean`, 52, H * 0.74);
      const bw = W - 380;
      g.fillStyle = '#2c3a34';
      g.fillRect(340, H * 0.66, bw, 18);
      g.fillStyle = zone.color;
      g.fillRect(340, H * 0.66, (bw * solved) / Math.max(1, count), 18);
      b.tex.needsUpdate = true;
    }
  };
  draw(0, zone.count);
  let last = '';
  return {
    set(solved, count) {
      const k = `${solved}/${count}`;
      if (k === last) return;
      last = k;
      draw(solved, count);
    },
  };
}

// Big hanging scoreboard in the break room.
function scoreboard(scene) {
  const b = canvasPlane(7, 2.2);
  const sp = LAYOUT.spawn;
  b.mesh.position.set(sp.x, 3.6, sp.z - 6.5);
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
      let y = 150;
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
        y += 52;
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
