// Shared bits for the in-world puzzle stations: easing, a tiny tween runner,
// the reset lever, a glass material and disposal.
import * as THREE from 'three';
import { toonVC, outlineMaterial, gradientMap } from '../geom.js';

export const ease = {
  linear: (k) => k,
  inOutQuad: (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2),
  inOutCubic: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  outCubic: (k) => 1 - (1 - k) ** 3,
  outBack: (k) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
  },
};

export const clamp01 = (k) => Math.max(0, Math.min(1, k));
export const lerp = (a, b, k) => a + (b - a) * k;

// A list of running tweens: add(ms, fn(k), done?, easing). tick(dt) advances them.
export class Tweens {
  constructor() {
    this.list = [];
  }
  add(ms, fn, done, e = ease.linear, delay = 0) {
    const t = { ms: Math.max(1, ms), t: -delay, fn, done, e };
    this.list.push(t);
    if (!delay) fn(e(0));
    return t;
  }
  cancel(t) {
    this.list = this.list.filter((x) => x !== t);
  }
  get busy() {
    return this.list.length > 0;
  }
  tick(dt) {
    if (!this.list.length) return;
    const now = this.list.slice();
    for (const t of now) {
      t.t += dt * 1000;
      if (t.t < 0) continue;
      const k = clamp01(t.t / t.ms);
      t.fn(t.e(k));
      if (k >= 1) {
        this.list.splice(this.list.indexOf(t), 1);
        t.done?.();
      }
    }
  }
  finishAll() {
    while (this.list.length) {
      const t = this.list.shift();
      t.fn(t.e(1));
      t.done?.();
    }
  }
}

export const solidMat = toonVC;
export const outline = outlineMaterial(0.008);
export const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap });
export const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });

// A merged vertex-coloured geometry as a mesh with the room's ink outline.
export function solid(geo, withOutline = true) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, solidMat));
  if (withOutline) g.add(new THREE.Mesh(geo, outline));
  return g;
}

// Adds the ink outline to a mesh as a child sharing its geometry.
export function inked(mesh) {
  mesh.add(new THREE.Mesh(mesh.geometry, outline));
  return mesh;
}

// Glass with an inked silhouette: clear where you look straight through it,
// dark and opaque where the surface turns away (the edges of a tube). An
// inverted-hull outline would show through transparent glass; this does not.
export function glassMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { clear: { value: new THREE.Color('#d8f3ff') }, ink: { value: new THREE.Color('#10141a') } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; // the racks' vials are instanced (decant-racks.js)
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * p;
        vViewDir = -mv.xyz;
        vNormal = normalMatrix * n;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 clear;
      uniform vec3 ink;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.5);
        gl_FragColor = vec4(mix(clear, ink, f * 0.8), mix(0.10, 0.85, f));
      }`,
  });
}

// The reset lever: a steel plate, an arm with a red knob, and a small lamp.
// Local frame: plate on y = 0, arm pivots about x, upright = leaning back.
// Hold the knob for 0.6 s to pull it all the way down.
export function makeLever() {
  const root = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.1), toon('#3b4552'));
  plate.position.y = 0.006;
  root.add(inked(plate));
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.014, 0.02);
  root.add(pivot);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8).translate(0, 0.045, 0), toon('#8d99a6'));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 10), toon('#e0503a'));
  knob.position.y = 0.09;
  pivot.add(arm, inked(knob));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), new THREE.MeshBasicMaterial({ color: '#333a40' }));
  lamp.position.set(0, 0.018, -0.035);
  root.add(lamp);
  const UP = -0.45; // leaning back, away from the player
  const DOWN = 1.15;
  pivot.rotation.x = UP;
  const knobWorld = new THREE.Vector3();
  const lever = {
    root,
    state: 'off', // 'off' | 'ready' | 'stuck'
    hold: 0, // 0..1 while held
    held: false,
    spring: 0,
    // Distance from a world-space ray to the knob.
    hits(ray) {
      if (lever.state === 'off') return false;
      knob.getWorldPosition(knobWorld);
      const r = 0.03 * root.scale.x;
      return ray.distanceSqToPoint(knobWorld) < r * r;
    },
    set(state) {
      lever.state = state;
    },
    // Returns true once when the arm reaches the bottom.
    tick(dt, now) {
      let fired = false;
      if (lever.held) {
        lever.hold = Math.min(1, lever.hold + dt / 0.6);
        if (lever.hold >= 1) {
          lever.held = false;
          fired = true;
          lever.spring = 1;
        }
      } else if (lever.hold > 0) {
        lever.hold = Math.max(0, lever.hold - dt / 0.18);
      }
      pivot.rotation.x = UP + (DOWN - UP) * lever.hold;
      // Stuck: every 2.2 s the arm twitches toward the player and the lamp
      // swells, so a dead end points at the way out without any words.
      let swell = 1;
      if (lever.state === 'stuck' && !lever.held && lever.hold === 0) {
        lever.stuckT = (lever.stuckT ?? 0) + dt * 1000;
        const k = (lever.stuckT % 2200) / 300;
        if (k < 1) {
          const s = Math.sin(Math.PI * k);
          pivot.rotation.x += 0.22 * s;
          swell = 1 + 0.45 * s;
        }
      } else lever.stuckT = 1200; // first twitch about a second after getting stuck
      lamp.scale.setScalar(swell);
      const c = lamp.material.color;
      if (lever.state === 'off') c.set('#333a40');
      else if (lever.state === 'stuck') c.set('#3a2a10').lerp(new THREE.Color('#ffb020'), 0.5 + 0.5 * Math.sin((now / 1200) * Math.PI * 2));
      else c.set('#d8e4ea');
      return fired;
    },
  };
  return lever;
}

export function disposeTree(obj) {
  const seen = new Set();
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared && !seen.has(o.geometry)) {
      seen.add(o.geometry);
      o.geometry.dispose();
    }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m === solidMat || m === outline || m.userData?.shared || seen.has(m)) continue;
      seen.add(m);
      m.map?.dispose();
      m.dispose();
    }
  });
}

// A cylinder of radius r stretched between two points (cables, streams).
const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();
export function stretch(mesh, a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length();
  mesh.position.copy(a).addScaledVector(_d, 0.5);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(Y, _d.divideScalar(len));
  mesh.scale.set(r, Math.max(len, 1e-4), r);
}
export const unitCylinder = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 8);
  g.userData.shared = true;
  return g;
})();
