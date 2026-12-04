// Tiny "kitbash" helpers: describe a prop as a list of coloured primitives and
// merge them into one BufferGeometry with vertex colours. One merged geometry
// per prop layer means one draw call for all instances of it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const tmpColor = new THREE.Color();
const tmpHSL = { h: 0, s: 0, l: 0 };
const GRIT = new THREE.Color('#4a4136');

// The castle grade: everything built from kit parts is knocked back toward a
// sooty, desaturated palette, so a hand-picked bright colour still reads as
// "the red one" but no longer as a toy. Puzzle colours opt out (Kit({ grade: false })).
export function grade(color, out = new THREE.Color()) {
  out.set(color);
  out.getHSL(tmpHSL, THREE.SRGBColorSpace);
  out.setHSL(tmpHSL.h, tmpHSL.s * 0.62, tmpHSL.l * 0.78, THREE.SRGBColorSpace);
  return out.lerp(GRIT, 0.12);
}

// Common transform options: { x, y, z, rx, ry, rz, sx, sy, sz }
function place(g, o = {}) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, o.order ?? 'XYZ'));
  m.compose(new THREE.Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), q, new THREE.Vector3(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
  g.applyMatrix4(m);
  return g;
}

function paint(g, color, graded) {
  const geo = g.index ? g.toNonIndexed() : g;
  if (graded) grade(color, tmpColor);
  else tmpColor.set(color);
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c[i * 3] = tmpColor.r;
    c[i * 3 + 1] = tmpColor.g;
    c[i * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}

export class Kit {
  // { grade: false } keeps colours exactly as given (puzzle colours, glows,
  // white parts tinted per instance).
  constructor({ grade = true } = {}) {
    this.parts = [];
    this.graded = grade;
  }
  add(geometry, color, o) {
    this.parts.push(paint(place(geometry, o), color, this.graded));
    return this;
  }
  // Box sitting on y (its base at o.y unless o.center).
  box(w, h, d, color, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (!o.center) g.translate(0, h / 2, 0);
    return this.add(g, color, o);
  }
  cyl(rTop, rBot, h, color, o = {}, seg = 12) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (!o.center) g.translate(0, h / 2, 0);
    return this.add(g, color, o);
  }
  sphere(r, color, o = {}, ws = 12, hs = 8) {
    return this.add(new THREE.SphereGeometry(r, ws, hs), color, o);
  }
  torus(r, tube, color, o = {}, arc = Math.PI * 2, seg = 16) {
    return this.add(new THREE.TorusGeometry(r, tube, 6, seg, arc), color, o);
  }
  // A tube along a list of points (for cables).
  tube(points, radius, color, o = {}, seg = 24) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(new THREE.TubeGeometry(curve, seg, radius, 5, false), color, o);
  }
  // Flat triangle-ish shard: an extruded polygon lying in the xz plane.
  shard(pts, thick, color, o = {}) {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
    g.rotateX(Math.PI / 2);
    g.translate(0, thick, 0);
    return this.add(g, color, o);
  }
  // Flat disc (puddles), lying on the floor.
  disc(r, color, o = {}, seg = 18) {
    const g = new THREE.CircleGeometry(r, seg);
    g.rotateX(-Math.PI / 2);
    return this.add(g, color, o);
  }
  // Run fn(kit) with the grade switched off (puzzle parts inside a graded prop).
  ungraded(fn) {
    const was = this.graded;
    this.graded = false;
    fn(this);
    this.graded = was;
    return this;
  }
  // Run fn(kit) and move/turn everything it added by o = { x, y, z, ry, ... }.
  at(o, fn) {
    const n = this.parts.length;
    fn(this);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0));
    m.compose(new THREE.Vector3(o.x ?? 0, o.y ?? 0, o.z ?? 0), q, new THREE.Vector3(o.s ?? 1, o.s ?? 1, o.s ?? 1));
    for (let i = n; i < this.parts.length; i++) this.parts[i].applyMatrix4(m);
    return this;
  }
  build() {
    if (!this.parts.length) return new THREE.BufferGeometry();
    const g = mergeGeometries(this.parts, false);
    g.computeBoundingSphere();
    return g;
  }
}

// Shared toon look (matches the avatars): 3-step ramp.
export const gradientMap = (() => {
  const data = new Uint8Array([84, 84, 84, 255, 160, 160, 160, 255, 240, 240, 240, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

export const toonVC = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap });

// A brightness floor for small things you have to find in a dark room. Each
// instance carries aLift (0..1): its lit colour never drops below
// albedo x LIFT x aLift, so a loose book or bottle still reads in shadow, and
// one with aLift 0 (on a shelf, in a close-up) is lit exactly as before.
export const LIFT = 0.62;
export function addLift(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aLift;\nvarying float vLift;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLift = aLift;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vLift;')
    .replace('#include <opaque_fragment>', `outgoingLight = max(outgoingLight, diffuseColor.rgb * ${LIFT.toFixed(3)} * vLift);\n#include <opaque_fragment>`);
}
export function liftMaterial(m) {
  m.onBeforeCompile = addLift;
  return m;
}

// Inverted-hull outline that works with InstancedMesh.
export function outlineMaterial(width = 0.014, color = 0x16131c) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = position + normal * ${width.toFixed(4)};`,
    );
  };
  return m;
}
