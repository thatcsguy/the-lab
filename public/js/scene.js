// Builds the lab room from shared/lab-layout.js using placeholder low-poly shapes.
import * as THREE from 'three';
import { ROOM, FURNITURE } from '/shared/lab-layout.js';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

const M = {
  floor: mat(0x3a4440),
  wall: mat(0x4b5a52),
  trim: mat(0x2a302d),
  wood: mat(0x6b4a2f),
  metal: mat(0x8a9399, { metalness: 0.6, roughness: 0.4 }),
  darkMetal: mat(0x3b4046, { metalness: 0.5, roughness: 0.5 }),
  crate: mat(0x8a6a3a),
  glass: new THREE.MeshStandardMaterial({
    color: 0x88ffcc,
    transparent: true,
    opacity: 0.25,
    roughness: 0.1,
  }),
};

const LIQUIDS = [0x39ff14, 0xff2bd6, 0x2bd9ff, 0xffd12b, 0xff5a2b, 0x9b5bff];

export function buildLab() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f0d);
  scene.fog = new THREE.Fog(0x0b0f0d, 18, 40);

  // Meshes the camera should not pass through.
  const obstacles = [];
  const animated = [];

  // Lighting: dim ambient plus a few coloured point lights for mood.
  scene.add(new THREE.HemisphereLight(0xbfe8d0, 0x303a32, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 0.8);
  key.position.set(4, 10, 6);
  scene.add(key);
  for (const [x, z, color] of [
    [-6, 0, 0x7dffb0],
    [6, 0, 0x7dd4ff],
    [8, -6, 0xb48cff],
  ]) {
    const l = new THREE.PointLight(color, 12, 14, 1.6);
    l.position.set(x, 3.5, z);
    scene.add(l);
  }

  // Floor, ceiling, walls.
  const W = ROOM.maxX - ROOM.minX;
  const D = ROOM.maxZ - ROOM.minZ;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.floor);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  obstacles.push(floor);

  const grid = new THREE.GridHelper(Math.max(W, D), Math.max(W, D) / 1.5, 0x2c3531, 0x2c3531);
  grid.position.y = 0.005;
  scene.add(grid);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.trim);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.height;
  scene.add(ceiling);
  obstacles.push(ceiling);

  const wallGeoms = [
    [W, 0, ROOM.minZ, 0],
    [W, 0, ROOM.maxZ, Math.PI],
    [D, ROOM.minX, 0, Math.PI / 2],
    [D, ROOM.maxX, 0, -Math.PI / 2],
  ];
  for (const [len, x, z, ry] of wallGeoms) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, ROOM.height), M.wall);
    wall.position.set(x, ROOM.height / 2, z);
    wall.rotation.y = ry;
    scene.add(wall);
    obstacles.push(wall);
  }

  // A chalkboard full of nonsense on the back wall.
  const board = new THREE.Mesh(new THREE.BoxGeometry(5, 2, 0.08), mat(0x1d2b22));
  board.position.set(3.5, 2.6, ROOM.minZ + 0.05);
  scene.add(board);

  // Furniture.
  const builders = { bench, shelf, coil, tank, crate, pedestal };
  for (const f of FURNITURE) {
    const group = builders[f.type](f, animated);
    group.position.set(f.x, 0, f.z);
    scene.add(group);
    group.traverse((o) => o.isMesh && obstacles.push(o));
  }

  // Alarm lamp on the ceiling, toggled by the shared world state.
  const alarm = alarmLamp();
  scene.add(alarm.group);

  return {
    scene,
    obstacles,
    setAlarm: alarm.set,
    update(t, dt) {
      alarm.update(dt);
      for (const fn of animated) fn(t, dt);
    },
  };
}

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

function cyl(rTop, rBot, h, material, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material);
  m.position.set(x, y, z);
  return m;
}

function liquidMat(i) {
  const c = LIQUIDS[i % LIQUIDS.length];
  return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, roughness: 0.3 });
}

// Lab bench: top, legs, a test-tube rack and a few flasks.
function bench(f) {
  const g = new THREE.Group();
  g.add(box(f.w, 0.08, f.d, M.wood, 0, f.h - 0.04, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.08, f.h - 0.08, 0.08, M.darkMetal, sx * (f.w / 2 - 0.1), (f.h - 0.08) / 2, sz * (f.d / 2 - 0.1)));
    }
  }
  // Vial rack.
  const rackX = -f.w / 2 + 0.8;
  g.add(box(1.1, 0.06, 0.3, M.metal, rackX, f.h + 0.03, 0));
  for (let i = 0; i < 6; i++) {
    const vx = rackX - 0.45 + i * 0.18;
    g.add(cyl(0.05, 0.05, 0.32, M.glass, vx, f.h + 0.2, 0, 8));
    g.add(cyl(0.045, 0.045, 0.18, liquidMat(i + Math.round(f.x)), vx, f.h + 0.13, 0, 8));
  }
  // Flasks.
  for (let i = 0; i < 3; i++) {
    const fx = 0.2 + i * 0.5;
    g.add(cyl(0.05, 0.18, 0.3, liquidMat(i * 2 + 1), fx, f.h + 0.15, (i % 2 ? 0.2 : -0.2), 10));
  }
  return g;
}

// Tall shelf with jars.
function shelf(f) {
  const g = new THREE.Group();
  const long = f.w > f.d;
  const len = long ? f.w : f.d;
  const depth = long ? f.d : f.w;
  const inner = new THREE.Group();
  inner.add(box(len, f.h, 0.05, M.wood, 0, f.h / 2, -depth / 2 + 0.025));
  for (const s of [-1, 1]) inner.add(box(0.06, f.h, depth, M.wood, s * (len / 2 - 0.03), f.h / 2, 0));
  for (let i = 0; i < 4; i++) {
    const y = 0.15 + i * 0.75;
    inner.add(box(len, 0.05, depth, M.wood, 0, y, 0));
    for (let j = 0; j < 5; j++) {
      if ((i * 5 + j + Math.round(f.x + f.z)) % 3 === 0) continue;
      const jx = -len / 2 + 0.35 + j * ((len - 0.7) / 4);
      const h = 0.2 + ((i + j) % 3) * 0.08;
      inner.add(cyl(0.11, 0.11, h, liquidMat(i + j), jx, y + h / 2 + 0.025, 0.05, 10));
    }
  }
  // Rotate so the open side faces into the room.
  if (!long) inner.rotation.y = f.x < 0 ? Math.PI / 2 : -Math.PI / 2;
  else if (f.z > 0) inner.rotation.y = Math.PI;
  g.add(inner);
  return g;
}

// Tesla coil: base, column, torus, crackling orb.
function coil(f, animated) {
  const g = new THREE.Group();
  g.add(cyl(0.8, 0.8, 0.4, M.darkMetal, 0, 0.2, 0, 16));
  g.add(cyl(0.25, 0.35, 2.6, M.metal, 0, 1.7, 0, 12));
  const torus = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.15, 8, 20), M.metal);
  torus.rotation.x = Math.PI / 2;
  torus.position.y = 3.1;
  g.add(torus);
  const orbMat = new THREE.MeshStandardMaterial({ color: 0xd9c2ff, emissive: 0x9b5bff, emissiveIntensity: 1.5 });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), orbMat);
  orb.position.y = 3.4;
  g.add(orb);
  animated.push((t) => {
    orbMat.emissiveIntensity = 1.2 + Math.sin(t * 13) * 0.4 + (Math.random() < 0.04 ? 2 : 0);
  });
  return g;
}

// Specimen tank with something floating in it.
function tank(f, animated) {
  const g = new THREE.Group();
  const r = Math.min(f.w, f.d) / 2;
  g.add(cyl(r, r, 0.3, M.darkMetal, 0, 0.15, 0, 16));
  g.add(cyl(r, r, 0.2, M.darkMetal, 0, f.h - 0.1, 0, 16));
  const fluid = new THREE.MeshStandardMaterial({
    color: 0x39ff14,
    emissive: 0x1a8a0a,
    transparent: true,
    opacity: 0.45,
  });
  g.add(cyl(r * 0.92, r * 0.92, f.h - 0.5, fluid, 0, f.h / 2, 0, 16));
  const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 0), mat(0xc9a3a3));
  blob.position.y = f.h / 2;
  g.add(blob);
  animated.push((t) => {
    blob.position.y = f.h / 2 + Math.sin(t * 0.8) * 0.2;
    blob.rotation.y = t * 0.3;
  });
  return g;
}

function crate(f) {
  const g = new THREE.Group();
  g.add(box(f.w, f.h, f.d, M.crate, 0, f.h / 2, 0));
  return g;
}

// Pedestal with the big red button.
function pedestal(f) {
  const g = new THREE.Group();
  g.add(box(f.w, f.h, f.d, M.darkMetal, 0, f.h / 2, 0));
  const btn = cyl(0.18, 0.2, 0.1, mat(0xff2020, { emissive: 0x550000 }), 0, f.h + 0.05, 0, 16);
  g.add(btn);
  return g;
}

function alarmLamp() {
  const group = new THREE.Group();
  group.position.set(0, ROOM.height - 0.2, 0);
  group.add(cyl(0.25, 0.25, 0.15, M.darkMetal, 0, 0.05, 0));
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x552222, emissive: 0x000000 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lampMat);
  dome.rotation.x = Math.PI;
  group.add(dome);
  const light = new THREE.SpotLight(0xff2020, 0, 20, Math.PI / 4, 0.5, 1);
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
      light.intensity = on ? 60 : 0;
    },
    update(dt) {
      if (!on) return;
      angle += dt * 5;
      target.position.set(Math.cos(angle) * 3, -3, Math.sin(angle) * 3);
    },
  };
}
