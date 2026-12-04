// The creature itself: a sculpted head and torso (smooth, vertex-coloured
// forms pushed out of a sphere, not stacked boxes), arms, boots, the sheet
// over the legs, the straps and chains that hold it down.
//
// Model space as in monster.js: x along the slab (crown to the west), y up,
// z across (+z south), the slab top at Y0. monster.js scales the whole thing up.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, toonVC, outlineMaterial, gradientMap, softGradientMap } from './geom.js';
import { rng } from '/shared/rng.js';

export const Y0 = 0.9;

// Corpse grey-green, and a second, yellower tone for the borrowed left forearm.
const SKIN = '#4f5a4c';
const SKIN_SHADE = '#323c33';
const SKIN_LIGHT = '#6a7562';
const SKIN_BLOTCH = '#3c463e';
const SKIN_BRUISE = '#4a4048';
const SKIN2 = '#6a6240';
const SKIN2_SHADE = '#433f30';
// The right forearm and hand: a third donor, waxy and dusky, the blood
// pooled toward the hand that hangs off the slab, with dark nails.
const SKIN3 = '#625a42';
const SKIN3_SHADE = '#423f2e';
const SKIN3_LIVOR = '#463c32';
const SKIN3_BRUISE = '#3a3240';
const NAIL = '#2c2622';
const LIPS = '#262420';
const HAIR = '#1f1a16';
const HAIR_LIGHT = '#3b342c';
const HAIR_STREAK = '#5e5850';
const STITCH = '#0e0c0b';
const SCAR = '#4a2e2a';
const SHEET = '#9a9078';
const SHEET_DARK = '#857c66';
const OAK_DARK = '#2e1f12';
const IRON = '#34373c';
const IRON_DARK = '#1d1f23';
const LEATHER = '#4a2c1c';
const BRASS = '#a8843a';
const COPPER = '#a6643a';
const COPPER_DARK = '#6e3f24';
const BOOT = '#3e2e24';
const BOOT_DARK = '#221812';
const SOLE = '#1c1612';
const SCLERA = '#a49c7e';

// Skin and sculpted forms get a soft ramp: the hall's hard three-step toon
// bands cut a curved face into flat pale panels.
const softVC = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: softGradientMap });

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const sm = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const gauss = (dx, sx, dz, sz) => Math.exp(-((dx / sx) ** 2) - (dz / sz) ** 2);
const lerpPts = (x, pts) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
};
// Smooth blotches, -1..1.
const blot = (x, y, z, f) => Math.sin(x * f + y * 0.7 * f + 1.3) * Math.sin(z * 1.3 * f - x * 0.4 * f + 0.4) * Math.sin(y * 1.1 * f + z * 0.6 * f + 2.1);

// ---- Sculpting ------------------------------------------------------------------
// A unit sphere (poles on x) pushed into a superellipsoid with half sizes `a`
// and squareness `e` (1 round, toward 0 boxy), then `shape(p)` moves each point
// and returns a relief value that `tint(p, relief, color)` uses to colour it.
function sculpt({ a, e, shape = () => 0, tint, bake, ws = 56, hs = 44 }) {
  let g = new THREE.SphereGeometry(1, ws, hs).rotateZ(-Math.PI / 2);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  const se = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    p.set(se(p.x, e[0]) * a[0], se(p.y, e[1]) * a[1], se(p.z, e[2]) * a[2]);
    const relief = shape(p) || 0;
    tint(p, relief, c);
    pos.setXYZ(i, p.x, p.y, p.z);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Baked shading from the shape (cavities, the undersides of the brow and nose).
  if (bake) {
    const nor = g.attributes.normal;
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      n.fromBufferAttribute(nor, i);
      c.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
      bake(p, n, c);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
  }
  return g.toNonIndexed();
}
// A plain rounded form in one colour (for kit.add).
function blob(a, e = [0.6, 0.6, 0.6], seg = 14, shape) {
  const g = sculpt({ a, e, shape, tint: (p, r, c) => c.set('#ffffff'), ws: seg + 4, hs: seg });
  g.deleteAttribute('color');
  return g;
}
// Put a ready-coloured geometry into a kit (moved by matrix m, if given).
function put(k, g, m) {
  if (m) g.applyMatrix4(m);
  k.parts.push(g);
}

const C = (hex) => new THREE.Color(hex);
const SK = { base: C(SKIN), shade: C(SKIN_SHADE), light: C(SKIN_LIGHT), blotch: C(SKIN_BLOTCH), bruise: C(SKIN_BRUISE) };
function skinTint(p, relief, c, f = 26) {
  c.copy(SK.base);
  if (relief < 0) c.lerp(SK.shade, Math.min(1, -relief / 0.025));
  else c.lerp(SK.light, Math.min(0.9, relief / 0.03));
  const b = blot(p.x, p.y, p.z, f);
  if (b > 0.25) c.lerp(SK.blotch, Math.min(0.7, (b - 0.25) * 1.6));
  const q = blot(p.z + 3, p.x, p.y - 1, f * 0.7);
  if (q > 0.45) c.lerp(SK.bruise, Math.min(0.5, (q - 0.45) * 1.5));
  // Shadowed underside.
  if (p.y < 0) c.lerp(SK.shade, Math.min(0.6, -p.y * 3));
}

// ---- The head ---------------------------------------------------------------------
// Head space: x from crown (-) to chin (+), y from the back of the skull (-) to
// the face (+), z across. Long, flat-topped, a shelf of a brow over deep sockets.
const HEAD_A = [0.29, 0.2, 0.185];
const HEAD_E = [0.42, 0.72, 0.6];
function headShape(p) {
  const x = p.x;
  // A jaw narrower than the skull, the back of the neck tucked in.
  p.z *= 1 - 0.2 * sm(-0.02, 0.29, x);
  if (p.y < 0) p.y *= 1 - 0.22 * sm(0.0, 0.29, x);
  const front = sm(0.03, 0.15, p.y);
  const z = p.z;
  const az = Math.abs(z);
  let d = 0;
  d += 0.05 * Math.exp(-(((x + 0.078) / 0.03) ** 2)) * Math.exp(-((z / 0.165) ** 6)); // brow shelf
  d += 0.012 * Math.exp(-(((x + 0.12) / 0.05) ** 2)) * Math.exp(-((z / 0.15) ** 4)); // a high, square forehead
  d -= 0.07 * gauss(x + 0.022, 0.034, az - 0.082, 0.042); // sockets
  d += 0.022 * gauss(x - 0.045, 0.03, az - 0.135, 0.035); // cheekbones
  d -= 0.036 * gauss(x - 0.13, 0.05, az - 0.12, 0.038); // hollow cheeks
  d += 0.068 * Math.exp(-((z / 0.03) ** 2)) * sm(-0.07, 0.075, x) * (1 - sm(0.075, 0.1, x)); // nose
  d += 0.018 * gauss(x - 0.082, 0.016, az - 0.026, 0.014); // nostrils
  d -= 0.016 * Math.exp(-(((x - 0.158) / 0.011) ** 2)) * Math.exp(-((z / 0.095) ** 8)); // mouth line
  d += 0.008 * Math.exp(-(((x - 0.176) / 0.012) ** 2)) * Math.exp(-((z / 0.08) ** 6)); // lower lip
  d += 0.02 * gauss(x - 0.25, 0.035, z, 0.075); // square chin
  d -= 0.012 * gauss(x - 0.215, 0.02, az - 0.065, 0.03);
  p.y += d * front;
  // A ridge of a jaw line on each side.
  p.z += Math.sign(z) * 0.012 * gauss(x - 0.2, 0.05, p.y - 0.02, 0.08);
  return d * front;
}
function headTint(p, relief, c) {
  skinTint(p, relief, c, 30);
  // Darker round the sockets and under the brow.
  const az = Math.abs(p.z);
  c.lerp(SK.shade, 0.5 * gauss(p.x + 0.02, 0.05, az - 0.085, 0.06) * sm(0.02, 0.12, p.y));
}
// On the face, anything turned away from straight ahead darkens (the sides of
// the nose, the hollows), and anything facing the chin (under the brow, under
// the nose, the lower lip) goes darker still.
const DEEP = new THREE.Color('#1c231e');
function headBake(p, n, c) {
  const front = sm(0.02, 0.12, p.y);
  if (!front) return;
  const side = 1 - Math.max(0, n.y);
  const under = Math.max(0, n.x - 0.15);
  c.lerp(DEEP, front * Math.min(0.85, side * 0.55 + under * 1.1));
}
// The hair: the same skull grown 4.5% where it is covered, with a ragged fringe.
function hairShape(p) {
  headShape(p);
  const ang = Math.abs(Math.atan2(p.z, p.y)); // 0 = face, pi = back of the head
  // A ragged fringe: a zigzag, plus a few locks hanging lower onto the brow.
  const fringe = -0.162 + 0.03 * Math.abs(Math.sin(p.z * 41 + 0.6)) ** 0.7 + 0.012 * Math.sin(p.z * 23) + 0.034 * Math.max(0, Math.sin(p.z * 17 + 2.2)) ** 6;
  const line = fringe + (0.07 - fringe) * sm(0.8, 2.7, ang);
  const cov = sm(line + 0.01, line - 0.01, p.x);
  p.multiplyScalar(0.92 + 0.13 * cov + 0.045 * cov * hairClump(p, ang));
  if (p.x < -0.2) p.x -= 0.03 * cov * sm(-0.2, -0.3, p.x); // a flat, thick top
  return cov;
}
// Clumps of hair standing proud over the temples and the crown (0..1).
function hairClump(p, ang) {
  return Math.max(0, Math.sin(ang * 4.2 + 0.9) * Math.sin(p.x * 21 + 1.3)) ** 1.5 * sm(0.4, 1.0, ang);
}
function hairTint(p, cov, c) {
  c.set(HAIR);
  const ang = Math.abs(Math.atan2(p.z, p.y));
  const s = Math.sin(p.z * 120 + p.y * 40) * 0.5 + 0.5;
  if (s > 0.72) c.lerp(C(HAIR_LIGHT), 0.7);
  c.lerp(C(HAIR_LIGHT), 0.6 * hairClump(p, ang));
  // A grey streak back from the brow on his left side.
  const st = Math.exp(-(((p.z - 0.07 - 0.02 * Math.sin(p.x * 14)) / 0.024) ** 2));
  c.lerp(C(HAIR_STREAK), Math.min(0.85, st * (0.7 + 0.3 * s)));
}

function buildHead() {
  const k = new Kit({ grade: false });
  const fine = new Kit({ grade: false }); // thin details: no outline
  const skull = sculpt({ a: HEAD_A, e: HEAD_E, shape: headShape, tint: headTint, bake: headBake, ws: 72, hs: 60 });
  put(k, skull);
  put(k, sculpt({ a: HEAD_A, e: HEAD_E, shape: hairShape, tint: hairTint, ws: 72, hs: 60 }));
  // Ears, a little ragged, set low.
  for (const s of [-1, 1]) {
    put(k, sculpt({ a: [0.058, 0.032, 0.02], e: [0.8, 0.8, 0.8], tint: (p, r, c) => skinTint(p, -0.01, c) }), new THREE.Matrix4().makeTranslation(0.02, -0.03, s * 0.188));
  }
  // Surface finder on the face (head space).
  const probe = new THREE.Mesh(skull, new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  const faceY = (x, z) => {
    ray.set(V(x, 1, z), V(0, -1, 0));
    const h = ray.intersectObject(probe, false)[0];
    return h ? h.point.y : 0.2;
  };
  const along = (pts, r, col, kit = fine) => kit.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 4, r, 5, false), col);
  const onFace = (x, z, lift = 0.003) => V(x, faceY(x, z) + lift, z);
  // A wide, thin-lipped mouth with cross-stitches at each corner and across it.
  const mouth = [];
  for (let i = 0; i <= 8; i++) {
    const z = -0.092 + (i / 8) * 0.184;
    mouth.push(onFace(0.158 + 0.006 * (z / 0.092) ** 2, z, 0.001));
  }
  along(mouth, 0.0055, LIPS);
  for (const z of [-0.08, -0.04, 0, 0.04, 0.08]) along([onFace(0.146, z - 0.004, 0.004), onFace(0.158, z, 0.006), onFace(0.17, z + 0.004, 0.004)], 0.0028, STITCH);
  // The forehead seam with its staples, and a scar down the left cheek.
  const seam = [];
  for (let i = 0; i <= 10; i++) {
    const z = -0.15 + (i / 10) * 0.28;
    seam.push(onFace(-0.125 + 0.012 * Math.sin(i * 0.9), z, 0.002));
  }
  along(seam, 0.006, SCAR);
  for (let i = 1; i < 10; i += 1.2) {
    const a = seam[Math.floor(i)];
    along([onFace(a.x - 0.012, a.z - 0.003, 0.004), onFace(a.x + 0.012, a.z + 0.003, 0.004)], 0.0032, STITCH);
  }
  const cheek = [onFace(-0.04, -0.158), onFace(0.04, -0.15), onFace(0.12, -0.142), onFace(0.19, -0.122)];
  along(cheek, 0.005, SCAR);
  for (let i = 0; i < 5; i++) {
    const a = new THREE.CatmullRomCurve3(cheek).getPoint((i + 0.5) / 5);
    along([onFace(a.x - 0.004, a.z - 0.012, 0.004), onFace(a.x + 0.004, a.z + 0.012, 0.004)], 0.003, STITCH);
  }
  // Closed lids: a bulge in each socket with a dark lash line.
  const shut = new Kit({ grade: false });
  const open = new Kit({ grade: false });
  const eyeC = [];
  for (const s of [-1, 1]) {
    const ez = s * 0.082;
    const sy = faceY(-0.022, ez);
    eyeC.push(V(-0.022, sy - 0.006, ez));
    shut.add(blob([0.026, 0.017, 0.038], [0.9, 0.9, 0.9]), SKIN_SHADE, { x: -0.022, y: sy - 0.003, z: ez });
    along([V(-0.012, sy + 0.012, ez - 0.034), V(-0.008, sy + 0.015, ez), V(-0.012, sy + 0.012, ez + 0.034)], 0.0035, STITCH, shut);
    // Open: a yellowed eyeball with a dark pupil, the upper lid half down.
    open.add(new THREE.SphereGeometry(0.026, 14, 10), SCLERA, { x: -0.022, y: sy - 0.008, z: ez });
    open.add(blob([0.022, 0.02, 0.038], [0.9, 0.9, 0.9]), SKIN_SHADE, { x: -0.036, y: sy + 0.002, z: ez });
    open.add(blob([0.012, 0.012, 0.034], [0.9, 0.9, 0.9]), SKIN_SHADE, { x: 0.0, y: sy - 0.006, z: ez });
  }
  return { kit: k, fine, shut, open, eyeC, faceY };
}

// ---- The torso -----------------------------------------------------------------------
// Bare from the collarbones to the waist, where the sheet starts.
const CHEST_C = V(-0.46, Y0 + 0.13, 0);
function chestShape(p) {
  const X = p.x + CHEST_C.x;
  p.z *= 1 - 0.16 * sm(-0.55, 0.15, X);
  if (p.y < 0) {
    p.y *= 0.5;
    return -0.01;
  }
  const az = Math.abs(p.z);
  const w = sm(0.04, 0.2, p.y);
  let d = 0;
  d += 0.045 * gauss(X + 0.8, 0.13, az - 0.155, 0.11); // pectorals
  d -= 0.014 * Math.exp(-((p.z / 0.032) ** 2)) * sm(-1.05, -0.95, X) * (1 - sm(-0.6, -0.5, X)); // sternum
  d -= 0.03 * gauss(X + 0.3, 0.16, p.z, 0.17); // a sunken belly
  d += 0.016 * Math.exp(-(((X + 1.0 + (az - 0.05) * 0.18) / 0.028) ** 2)) * (1 - sm(0.26, 0.32, az)); // collarbones
  const rib = sm(-0.7, -0.62, X) * (1 - sm(-0.4, -0.32, X)) * sm(0.1, 0.2, az);
  d += 0.01 * Math.sin((X + 0.6) * 62) * rib; // ribs under the skin
  d -= 0.1 * sm(-0.3, 0.18, X) * sm(0.0, 0.25, p.y); // down toward the hips, under the sheet
  p.y += d * w;
  return d * w;
}

// ---- Limbs ---------------------------------------------------------------------------
function rod(a, b, r0, r1 = r0, seg = 12) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 3);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
// Give a plain geometry per-vertex colour: shade(p, c) sets c from the
// vertex's own (untransformed) position. Ready for put().
function colored(g, shade) {
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    shade(p.fromBufferAttribute(pos, i), c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
// A limb segment from a to b: a rounded, slightly bulging form, not a pipe.
// `shade(t, p, c)`, if given, colours it along its length (t 0 at a, 1 at b;
// p in the segment's own frame, x along it).
function limb(k, a, b, r0, r1, col, shade) {
  const len = a.distanceTo(b);
  const g = blob([len / 2 + Math.min(r0, r1) * 0.5, 1, 1], [0.8, 0.9, 0.9], 16, (p) => {
    const t = clamp01(p.x / len + 0.5);
    const r = (r0 + (r1 - r0) * t) * (1 + 0.12 * Math.sin(t * Math.PI));
    p.y *= r;
    p.z *= r;
  });
  if (shade) colored(g, (p, c) => shade(clamp01(p.x / len + 0.5), p, c));
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  if (shade) put(k, g);
  else k.add(g, col);
}
// The donor forearm: mottled wax, a bruise just below the stitched cuff on
// the side you see, darker toward the hanging hand.
function donorTint(t, p, c) {
  c.set(SKIN3);
  const b = blot(p.x, p.y, p.z, 34);
  if (b > 0.2) c.lerp(C(SKIN3_SHADE), Math.min(0.6, (b - 0.2) * 1.5));
  c.lerp(C(SKIN3_LIVOR), 0.55 * sm(0.35, 1.0, t));
  const bruise = Math.exp(-(((t - 0.24) / 0.08) ** 2)) * sm(-0.02, 0.06, p.z) * sm(-0.06, 0.02, p.y);
  c.lerp(C(SKIN3_BRUISE), Math.min(0.75, bruise));
}
function stitchRing(k, at, axis, r) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), axis);
  k.add(new THREE.TorusGeometry(r, 0.008, 4, 22).applyQuaternion(q).translate(at.x, at.y, at.z), STITCH);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const p = V(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(q).add(at);
    k.add(new THREE.CylinderGeometry(0.004, 0.004, 0.045, 4).rotateX(Math.PI / 2).applyQuaternion(q).translate(p.x, p.y, p.z), STITCH);
  }
}
// A big hand at the wrist, pointing along `dir`, palm facing -`up`. `curl`: 0.2 open, 1.6 a fist.
function hand(k, wr, dir, up, curl, col, S = 1.3) {
  const side = new THREE.Vector3().crossVectors(up, dir).normalize();
  const nUp = new THREE.Vector3().crossVectors(dir, side).normalize();
  const basis = new THREE.Matrix4().makeBasis(side, nUp, dir).multiply(new THREE.Matrix4().makeScale(S, S, S));
  const at = (g, x, y, z) => g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z)).applyMatrix4(basis).translate(wr.x, wr.y, wr.z);
  k.add(at(blob([0.085, 0.04, 0.1], [0.5, 0.7, 0.6]), 0, 0, 0.1), col);
  const base = C(col);
  const nail = C(NAIL);
  for (let i = 0; i < 4; i++) {
    const x = -0.06 + i * 0.04;
    const len = [0.1, 0.12, 0.115, 0.09][i];
    const c = curl * (1 + i * 0.05);
    // Two knuckled segments: a crease at each knuckle, a dark nail at the tip.
    const crease = (z, h) => (p, cc) => cc.copy(base).multiplyScalar(1 - 0.32 * Math.exp(-(((p.z - z) / h) ** 2)));
    const s1 = colored(blob([0.021, 0.021, len * 0.3], [0.7, 0.7, 0.7]), crease(-len * 0.3, len * 0.07));
    s1.translate(0, 0, len * 0.27).applyMatrix4(new THREE.Matrix4().makeRotationX(c * 0.6));
    put(k, at(s1, x, -0.004, 0.19));
    const tip = V(0, 0, len * 0.55).applyAxisAngle(V(1, 0, 0), c * 0.6);
    const s2 = colored(blob([0.019, 0.019, len * 0.28], [0.7, 0.7, 0.7]), (p, cc) => {
      crease(-len * 0.28, len * 0.07)(p, cc);
      const u = p.z / (len * 0.28);
      cc.lerp(nail, 0.8 * sm(0.45, 0.7, u) * sm(-0.004, 0.006, p.y));
    });
    s2.translate(0, 0, len * 0.25).applyMatrix4(new THREE.Matrix4().makeRotationX(c * 1.2));
    put(k, at(s2, x, -0.004 + tip.y, 0.19 + tip.z));
  }
  const th = blob([0.022, 0.024, 0.055], [0.7, 0.7, 0.7]).translate(0, 0, 0.05).applyMatrix4(new THREE.Matrix4().makeRotationY(0.7 - curl * 0.3));
  k.add(at(th, 0.08, -0.01, 0.06), col);
}
// A chain of n links from a to b, sagging by `sag`.
export function chain(k, a, b, n, sag) {
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const p = a.clone().lerp(b, u);
    p.y -= Math.sin(u * Math.PI) * sag;
    const dir = b.clone().sub(a).normalize();
    const g = new THREE.TorusGeometry(0.03, 0.009, 4, 10).scale(1, 1.6, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir));
    if (i % 2) g.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(dir, Math.PI / 2));
    k.add(g.translate(p.x, p.y, p.z), IRON_DARK);
  }
}
function bar(a, b, w, t, up = V(0, 1, 0)) {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(w, t, len);
  const fwd = b.clone().sub(a).normalize();
  const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
  const nUp = new THREE.Vector3().crossVectors(fwd, side).normalize();
  g.applyMatrix4(new THREE.Matrix4().makeBasis(side, nUp, fwd));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// ---- The sheet's shape over the hips and legs -------------------------------------------
const torsoW = (x) => lerpPts(x, [[-0.4, 0.3], [-0.2, 0.3], [0.12, 0.33], [0.32, 0.3]]);
const torsoT = (x) => lerpPts(x, [[-0.4, 0.3], [-0.2, 0.33], [0.12, 0.33], [0.32, 0.3]]);
const legR = (x) => lerpPts(x, [[0.1, 0.17], [0.7, 0.135], [0.8, 0.14], [1.3, 0.105], [1.45, 0.1]]);
const legZ = (x) => lerpPts(x, [[0.1, 0.16], [1.45, 0.2]]);
function bodyTop(x, z) {
  let h = -1;
  if (x >= -0.4 && x <= 0.32) {
    const w = torsoW(x);
    if (Math.abs(z) < w) h = torsoT(x) * Math.sqrt(1 - (z / w) ** 2);
  }
  if (x >= 0.1 && x <= 1.45) {
    const r = legR(x);
    const lz = legZ(x);
    for (const s of [-1, 1]) {
      const d = Math.abs(z - s * lz);
      if (d < r) h = Math.max(h, r + Math.sqrt(r * r - d * d));
    }
  }
  return h;
}
const SHEET_X0 = -0.14;
const SHEET_X1 = 1.38;
const SHEET_W = 1.3;
const bodySamples = (() => {
  const out = [];
  for (let x = -0.4; x <= 1.45; x += 0.04) for (let z = -0.42; z <= 0.42; z += 0.04) {
    const h = bodyTop(x, z);
    if (h > 0) out.push([x, z, h]);
  }
  return out;
})();
function drape(x, z) {
  let best = 0;
  for (const [px, pz, h] of bodySamples) {
    const v = h - 1.15 * Math.hypot(x - px, z - pz);
    if (v > best) best = v;
  }
  const edge = 1 - sm(0.46, SHEET_W / 2, Math.abs(z));
  const fold = 0.006 * Math.sin(x * 19 + z * 5) * Math.sin(z * 13 + 1.3) + 0.004 * Math.sin(x * 41 - z * 9);
  return 0.012 + Math.max(0, best * (0.25 + 0.75 * edge) + fold * Math.min(1, best * 8));
}

// ---- Build ----------------------------------------------------------------------------
// Returns the groups monster.js animates. `EDGE` is the half width of the slab
// top in model units (the straps wrap over it).
export function buildBody({ poolTexture, EDGE = 0.78 }) {
  const outline = outlineMaterial(0.012);
  const addKit = (kit, parent, ol = outline) => {
    const g = kit.build();
    const m = new THREE.Mesh(g, softVC);
    parent.add(m);
    if (ol) parent.add(new THREE.Mesh(g, ol));
    return m;
  };
  const tmpMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const ray = new THREE.Raycaster();
  const topAt = (meshes, x, z, floor = Y0) => {
    ray.set(V(x, 5, z), V(0, -1, 0));
    const h = ray.intersectObjects(meshes, false)[0];
    return h ? Math.max(floor, h.point.y) : floor;
  };

  const body = new THREE.Group(); // jolts while the current runs
  const sk = new Kit({ grade: false }); // static: legs, boots, block, pad, waist/shin straps
  const skFine = new Kit({ grade: false });

  // The torso: a group hinged at the hips, so it can sit up.
  const HIP = V(0.1, Y0 + 0.12, 0);
  const torso = new THREE.Group();
  torso.position.copy(HIP);
  body.add(torso);
  const toT = new THREE.Matrix4().makeTranslation(-HIP.x, -HIP.y, -HIP.z); // model -> torso space

  // Chest: its own group (it breathes), pivoting on the slab.
  const chest = new THREE.Group();
  chest.position.set(-HIP.x, Y0 - HIP.y, -HIP.z);
  torso.add(chest);
  const ck = new Kit({ grade: false });
  const chestGeo = sculpt({ a: [0.66, 0.27, 0.37], e: [0.5, 0.62, 0.5], shape: chestShape, tint: (p, r, c) => skinTint(p, r, c, 14), ws: 64, hs: 56 });
  chestGeo.translate(CHEST_C.x, CHEST_C.y - Y0, CHEST_C.z);
  put(ck, chestGeo);
  const chestProbe = new THREE.Mesh(chestGeo.clone().translate(0, Y0, 0), tmpMat);
  // Shoulders (deltoids) and the neck.
  for (const s of [-1, 1]) ck.add(blob([0.2, 0.17, 0.19], [0.8, 0.8, 0.8]), SKIN, { x: -0.98, y: 0.19, z: s * 0.34 });
  limb(ck, V(-1.0, 0.24, 0), V(-1.36, 0.25, 0.02), 0.16, 0.15, SKIN);
  // Neck bolts.
  for (const s of [-1, 1]) {
    ck.add(blob([0.06, 0.06, 0.02], [0.4, 0.4, 0.8]), IRON_DARK, { x: -1.18, y: 0.25, z: s * 0.155 });
    ck.add(rod(V(-1.18, 0.25, s * 0.15), V(-1.18, 0.29, s * 0.4), 0.048, 0.048, 10), '#5a5e64');
    ck.add(rod(V(-1.18, 0.287, s * 0.385), V(-1.18, 0.293, s * 0.425), 0.075, 0.075, 6), '#3a3e44');
  }
  const chestTop = (x, z) => topAt([chestProbe], x, z);
  // The electrode plate on the sternum.
  const PLATE = V(-0.8, chestTop(-0.8, 0) + 0.015, 0);
  {
    const py = PLATE.y - Y0;
    ck.add(rod(V(PLATE.x, py - 0.03, 0), V(PLATE.x, py, 0), 0.11, 0.115, 18), COPPER);
    ck.torus(0.1, 0.008, COPPER_DARK, { x: PLATE.x, y: py + 0.002, z: 0, rx: Math.PI / 2 }, Math.PI * 2, 18);
    ck.cyl(0.02, 0.025, 0.06, BRASS, { x: PLATE.x, y: py, z: 0 }, 8);
    ck.sphere(0.03, BRASS, { x: PLATE.x, y: py + 0.065, z: 0 }, 8, 6);
  }
  // The Y incision and the stitches across it, laid on the skin.
  {
    const f = new Kit({ grade: false });
    const on = (x, z) => V(x, chestTop(x, z) - Y0 + 0.004, z);
    const line = (pts, n) => {
      const curve = new THREE.CatmullRomCurve3(pts);
      f.add(new THREE.TubeGeometry(curve, 24, 0.0065, 4, false), STITCH);
      for (let j = 1; j < n; j++) {
        const u = j / n;
        const p = curve.getPoint(u);
        const t = curve.getTangent(u);
        const sd = V(-t.z, 0, t.x).normalize().multiplyScalar(0.022);
        f.add(new THREE.TubeGeometry(new THREE.LineCurve3(on(p.x - sd.x, p.z - sd.z), on(p.x + sd.x, p.z + sd.z)), 1, 0.004, 4, false), STITCH);
      }
    };
    for (const s of [-1, 1]) line([on(-1.05, s * 0.27), on(-0.98, s * 0.13), on(-0.92, s * 0.02)], 6);
    line([on(-0.68, 0), on(-0.5, 0.005), on(-0.3, -0.005), on(-0.12, 0)], 10);
    // A seam round the right shoulder (a different donor).
    line([on(-0.92, 0.22), on(-0.86, 0.3), on(-0.9, 0.36)], 4);
    addKit(f, chest, null);
  }
  addKit(ck, chest);

  // The head: hinged at the top of the neck, lolling south while it sleeps.
  const NECK = V(-1.34, Y0 + 0.22, 0.02);
  const headPivot = new THREE.Group();
  headPivot.position.copy(NECK).applyMatrix4(toT);
  headPivot.rotation.order = 'ZXY';
  headPivot.rotation.x = 0.5;
  torso.add(headPivot);
  const HEAD_S = 1.2;
  const head = new THREE.Group();
  head.position.set(-0.2, 0.08, 0);
  head.scale.setScalar(HEAD_S);
  headPivot.add(head);
  const H = buildHead();
  addKit(H.kit, head, outlineMaterial(0.008));
  addKit(H.fine, head, null);
  const shut = addKit(H.shut, head, null);
  const open = new THREE.Group();
  addKit(H.open, open, null);
  head.add(open);
  open.visible = false;
  // Pupils, a dull amber iris, a faint glow: hidden until it wakes.
  const irisMat = new THREE.MeshBasicMaterial({ color: 0x8a5a1a });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050403 });
  const glowMat = new THREE.SpriteMaterial({ map: poolTexture(), color: 0xff9a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const c of H.eyeC) {
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.012, 14).rotateX(-Math.PI / 2), irisMat);
    iris.position.set(c.x + 0.004, c.y + 0.0265, c.z);
    open.add(iris);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 10).rotateX(-Math.PI / 2), pupilMat);
    pupil.position.set(c.x + 0.004, c.y + 0.027, c.z);
    open.add(pupil);
    const g = new THREE.Sprite(glowMat);
    g.position.set(c.x, c.y + 0.03, c.z);
    g.scale.setScalar(0.09);
    open.add(g);
  }

  // The left arm lies along the north side, manacled. Upper arm in his own
  // grey; the forearm and hand are someone else's.
  const armOn = (x, z, r) => Y0 + Math.max(drape(x, z), 0.01) + r * 0.85;
  const lk = new Kit({ grade: false });
  const sh = V(-0.97, Y0 + 0.2, -0.43);
  const el = V(-0.4, armOn(-0.4, -0.52, 0.12), -0.52);
  const wr = V(0.16, armOn(0.16, -0.48, 0.09), -0.48);
  limb(lk, sh, el, 0.145, 0.12, SKIN);
  lk.add(blob([0.12, 0.11, 0.12], [0.85, 0.85, 0.85]), SKIN, { x: el.x, y: el.y, z: el.z });
  limb(lk, el, wr, 0.118, 0.088, SKIN2);
  stitchRing(lk, el.clone().lerp(wr, 0.08), wr.clone().sub(el).normalize(), 0.122);
  hand(lk, wr, V(1, -0.05, 0.08).normalize(), V(0, 1, 0), 0.35, SKIN2);
  lk.add(new THREE.TorusGeometry(0.1, 0.026, 6, 16).rotateY(Math.PI / 2).translate(wr.x - 0.03, wr.y, wr.z), IRON);
  const armMesh = addKit(lk, torso);
  armMesh.geometry.applyMatrix4(toT);
  // (The outline shares the geometry.)
  const armProbe = new THREE.Mesh(lk.build(), tmpMat);
  // The chain from the manacle to an eye-bolt on the slab's north edge (it
  // snaps when he sits up), and the broken stub left on the wrist.
  const chainK = new Kit({ grade: false });
  chain(chainK, V(wr.x, wr.y - 0.06, wr.z - 0.1), V(0.3, Y0 - 0.08, -EDGE - 0.02), 7, 0.05);
  const chainMesh = addKit(chainK, body);
  const stubK = new Kit({ grade: false });
  chain(stubK, V(wr.x - 0.02, wr.y - 0.06, wr.z - 0.1), V(wr.x + 0.02, wr.y - 0.32, wr.z - 0.16), 3, 0.0);
  const stub = addKit(stubK, torso);
  stub.geometry.applyMatrix4(toT);
  stub.visible = false;

  // The right arm hangs off the south edge: its own groups (it rises when it wakes).
  const shoulder = new THREE.Group();
  shoulder.position.copy(V(-0.97, Y0 + 0.2, 0.37)).applyMatrix4(toT);
  torso.add(shoulder);
  const elbow = new THREE.Group();
  const EL = V(0.12, -0.17, 0.6);
  elbow.position.copy(EL);
  shoulder.add(elbow);
  {
    const k = new Kit({ grade: false });
    limb(k, V(0, 0, 0), EL, 0.15, 0.12, SKIN);
    k.add(blob([0.12, 0.115, 0.12], [0.85, 0.85, 0.85]), SKIN, { x: EL.x, y: EL.y, z: EL.z });
    stitchRing(k, EL.clone().multiplyScalar(0.16), EL.clone().normalize(), 0.15);
    addKit(k, shoulder);
    const WR = V(0.08, -0.54, 0.07);
    const f = new Kit({ grade: false });
    limb(f, V(0, 0, 0), WR, 0.12, 0.09, SKIN3, donorTint);
    stitchRing(f, WR.clone().multiplyScalar(0.12), WR.clone().normalize(), 0.122);
    addKit(f, elbow);
    // The hand carries on from the forearm's darkened wrist.
    const HAND3 = C(SKIN3).lerp(C(SKIN3_LIVOR), 0.55);
    const limp = new Kit({ grade: false });
    hand(limp, WR, WR.clone().normalize(), V(0, 0, 1), 0.55, HAND3);
    const fist = new Kit({ grade: false });
    hand(fist, WR, WR.clone().normalize(), V(0, 0, 1), 1.55, HAND3);
    var limpHand = addKit(limp, elbow);
    var fistHand = addKit(fist, elbow);
    fistHand.visible = false;
    // The outlines follow their hands.
    limpHand.userData.ol = elbow.children[elbow.children.length - 3];
    fistHand.userData.ol = elbow.children[elbow.children.length - 1];
    fistHand.userData.ol.visible = false;
  }

  // ---- Static: block, legs under the sheet, boots, straps -----------------------------
  sk.add(blob([0.15, 0.045, 0.24], [0.3, 0.5, 0.3]), OAK_DARK, { x: -1.5, y: Y0 + 0.04 }); // head block
  sk.box(0.55, 0.035, 0.62, SHEET_DARK, { x: -1.48, y: Y0 + 0.08 }); // folded pad
  for (const s of [-1, 1]) {
    const bz = s * 0.19;
    sk.at({ x: 1.42, y: Y0, z: bz, rx: s * 0.32 }, (k) => {
      k.add(rod(V(-0.32, 0.13, 0), V(0.02, 0.14, 0), 0.13, 0.14, 12), BOOT);
      k.add(blob([0.11, 0.25, 0.11], [0.5, 0.5, 0.5]), BOOT, { x: 0.08, y: 0.24 });
      k.add(blob([0.05, 0.29, 0.125], [0.35, 0.35, 0.4]), SOLE, { x: 0.22, y: 0.26 });
      k.add(blob([0.12, 0.07, 0.12], [0.6, 0.6, 0.6]), BOOT_DARK, { x: 0.09, y: 0.44 });
      for (let j = 0; j < 4; j++) k.add(rod(V(-0.035, 0.2 + j * 0.06, -0.07), V(-0.035, 0.2 + j * 0.06, 0.07), 0.006, 0.006, 4), '#3a3430');
    });
  }
  // Straps: over the chest (snaps), the waist and the shins, buckled south.
  const strapPts = (x, top) => {
    const pts = [];
    for (let k = 0; k <= 30; k++) {
      const z = -EDGE + (k / 30) * EDGE * 2;
      pts.push(V(x, top(x, z) + 0.012, z));
    }
    pts.unshift(V(x, Y0 - 0.12, -EDGE));
    pts.push(V(x, Y0 - 0.12, EDGE));
    return pts;
  };
  const strap = (k, pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const side = Math.abs(a.z) > EDGE - 0.01 && Math.abs(b.z) > EDGE - 0.01;
      k.add(bar(a, b, 0.11, 0.018, side ? V(0, 0, Math.sign(a.z)) : V(0, 1, 0)), LEATHER);
    }
    const bp = pts.find((p) => p.z > EDGE * 0.6);
    k.box(0.15, 0.025, 0.1, BRASS, { x: bp.x, y: bp.y - 0.008, z: bp.z, rx: -0.5 });
    k.box(0.09, 0.03, 0.06, LEATHER, { x: bp.x, y: bp.y - 0.004, z: bp.z, rx: -0.5 });
  };
  const sheetTop = (x, z) => (Math.abs(z) < SHEET_W / 2 ? Y0 + drape(x, z) : Y0);
  const wristTop = (x, z, r, y) => (Math.abs(z - wr.z) < r ? y + Math.sqrt(r * r - (z - wr.z) ** 2) : 0);
  strap(sk, strapPts(0.04, (x, z) => Math.max(sheetTop(x, z), wristTop(x, z, 0.1, wr.y - 0.02))));
  strap(sk, strapPts(1.02, sheetTop));
  const csk = new Kit({ grade: false });
  strap(csk, strapPts(-0.5, (x, z) => topAt([chestProbe, armProbe], x, z)));
  const chestStrap = addKit(csk, body);
  // Snapped: two torn ends hanging off the slab edges.
  const tk = new Kit({ grade: false });
  for (const s of [-1, 1]) {
    tk.add(bar(V(-0.5, Y0 - 0.12, s * EDGE), V(-0.5, Y0 + 0.004, s * EDGE), 0.11, 0.018, V(0, 0, s)), LEATHER);
    tk.add(bar(V(-0.5, Y0 + 0.012, s * EDGE), V(-0.44, Y0 + 0.012, s * (EDGE - 0.22)), 0.11, 0.018), LEATHER);
  }
  const torn = addKit(tk, body);
  torn.visible = false;
  // The open, empty manacle on the south edge.
  sk.add(new THREE.TorusGeometry(0.1, 0.025, 6, 14, Math.PI * 1.4).rotateX(0.4).translate(-0.72, Y0 - 0.32, EDGE + 0.06), IRON);
  chain(sk, V(-0.72, Y0 - 0.08, EDGE + 0.02), V(-0.72, Y0 - 0.22, EDGE + 0.06), 3, 0.05);
  // Sheet hems.
  for (const hx of [SHEET_X0 + 0.01, SHEET_X1 - 0.01]) {
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const z = -SHEET_W / 2 + (k / 16) * SHEET_W;
      pts.push([hx, Y0 + drape(hx, z) + 0.008, z]);
    }
    sk.tube(pts, 0.022, SHEET_DARK, {}, 32);
  }
  addKit(sk, body);
  addKit(skFine, body, null);

  // The sheet: waist to shins.
  const sheetGeo = new THREE.PlaneGeometry(SHEET_X1 - SHEET_X0, SHEET_W, 30, 18);
  sheetGeo.rotateX(-Math.PI / 2);
  sheetGeo.translate((SHEET_X0 + SHEET_X1) / 2, 0, 0);
  const sp = sheetGeo.attributes.position;
  const sheetBase = new Float32Array(sp.count);
  const sheetHeave = new Float32Array(sp.count);
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = Y0 + drape(x, sp.getZ(i));
    sp.setY(i, y);
    sheetBase[i] = y;
    sheetHeave[i] = (y - Y0) * Math.exp(-(((x + 0.1) / 0.3) ** 2));
  }
  sheetGeo.computeVertexNormals();
  const sheet = new THREE.Mesh(sheetGeo, new THREE.MeshToonMaterial({ color: SHEET, map: stainTexture(), gradientMap, side: THREE.DoubleSide }));
  body.add(sheet);

  return {
    body, torso, chest, headPivot, head, shut, open, glowMat, irisMat, shoulder, elbow, limpHand, fistHand,
    chestStrap, torn, chainMesh, stub, sheet, sheetGeo, sheetBase, sheetHeave,
    PLATE, HIP,
    BOLTS: [-1, 1].map((s) => V(-1.18, Y0 + 0.29, s * 0.42)),
  };
}

// Old stains on the sheet (the colour multiplies the sheet's own).
function stainTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  const r = rng(1931);
  for (let i = 0; i < 30; i++) {
    const x = r() * c.width;
    const y = r() * c.height;
    const rad = 14 + r() * 70;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    const rust = r() < 0.35;
    grd.addColorStop(0, rust ? 'rgba(90,30,24,0.5)' : 'rgba(120,100,50,0.4)');
    grd.addColorStop(0.7, rust ? 'rgba(90,30,24,0.2)' : 'rgba(120,100,50,0.14)');
    grd.addColorStop(1, 'rgba(120,100,50,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(x, y, rad, rad * (0.5 + r() * 0.5), r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(70,60,40,0.22)';
  g.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo((i * c.width) / 4 + (r() - 0.5) * 20, 0);
    g.lineTo((i * c.width) / 4 + (r() - 0.5) * 20, c.height);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
