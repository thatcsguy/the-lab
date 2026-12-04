// Procedural cartoon janitor: toon shading, ink outlines, a jointed skeleton
// (hips, knees, shoulders, elbows, neck) and a small pose-blending animator for
// idle, walk/run, backpedal, jump and emotes. Faces -Z like every Object3D.
import * as THREE from 'three';

const EMOTE_TEXT = { wave: '👋', cheer: '🎉', shrug: '🤷' };
const EMOTE_MS = 2200;

const SKIN_TONES = [0xf6d2b5, 0xe8b894, 0xc98e66, 0x9c6644, 0x6e4630, 0xf1c9a5];
const HAIR_TONES = [0x2b1d14, 0x5a3a22, 0xc9a16b, 0x1c1c1c, 0x8a3b1e];

// ---- Shared materials -------------------------------------------------------

// Three-step ramp gives the flat cel-shaded look.
const gradientMap = (() => {
  const data = new Uint8Array([140, 140, 140, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
})();

// The crew wear work clothes, not toy colours: every avatar colour is knocked
// back a little (same hue, less saturation, a touch darker) to sit in the hall.
const hsl = { h: 0, s: 0, l: 0 };
// Faded, sooty cloth: the crew colour survives, but as a dye on canvas.
const CANVAS = new THREE.Color('#5e5444');
function workworn(color) {
  const c = new THREE.Color(color);
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s * 0.4, hsl.l * 0.7, THREE.SRGBColorSpace).lerp(CANVAS, 0.2);
}
const toonCache = new Map();
function toon(color) {
  const key = new THREE.Color(color).getHexString();
  if (!toonCache.has(key)) toonCache.set(key, new THREE.MeshToonMaterial({ color: workworn(color), gradientMap }));
  return toonCache.get(key);
}

// Inverted-hull outline: draw back faces pushed out along the normal, in ink.
const OUTLINE = 0.012;
const outlineMat = new THREE.MeshBasicMaterial({ color: 0x16131c, side: THREE.BackSide });
outlineMat.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `vec3 transformed = position + normal * ${OUTLINE.toFixed(4)};`,
  );
};

// ---- Geometry helpers -------------------------------------------------------

const geoCache = new Map();
function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

const sphere = (r, ws = 20, hs = 14) => geo(`s${r}`, () => new THREE.SphereGeometry(r, ws, hs));
const capsule = (r, len) => geo(`c${r}-${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 14));

// A mesh plus its outline, as one object.
function part(geometry, material, { outline = true, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.set(sx, sy, sz);
  g.add(new THREE.Mesh(geometry, material));
  if (outline) g.add(new THREE.Mesh(geometry, outlineMat));
  return g;
}

function pivot(parent, x, y, z) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  parent.add(p);
  return p;
}

function hash(str) {
  let h = 2166136261;
  for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ---- Model ------------------------------------------------------------------

function buildBody(color, seed) {
  // The crew colour is a dye: the cap, the neckerchief and a little of it in
  // the canvas coveralls, which are mostly the colour of old sacking.
  const crew = new THREE.Color(color);
  const suit = new THREE.Color('#6a5f4c').lerp(crew, 0.22);
  const suitDark = suit.clone().offsetHSL(0, 0, -0.1);
  // Skin pulled a fifth of the way toward the sacking, so it is not the
  // loudest colour on the figure.
  const skin = new THREE.Color(SKIN_TONES[seed % SKIN_TONES.length]).lerp(new THREE.Color('#6a5f4c'), 0.2);
  const hair = HAIR_TONES[(seed >> 4) % HAIR_TONES.length];

  const M = {
    suit: toon(suit),
    suitDark: toon(suitDark),
    skin: toon(skin),
    skinShade: toon(new THREE.Color(skin).offsetHSL(0, 0.05, -0.08)),
    hair: toon(hair),
    crew: toon(crew),
    crewDark: toon(crew.clone().offsetHSL(0, 0, -0.12)),
    apron: toon(0x4a3626),
    glove: toon(0x5a4230),
    boot: toon(0x1e1a18),
    belt: toon(0x3a2c22),
    buckle: toon(0x8a7a5a),
    white: new THREE.MeshToonMaterial({ color: 0xcfc6b0, gradientMap }),
    glint: new THREE.MeshBasicMaterial({ color: 0xe8e0d0 }),
    ink: new THREE.MeshBasicMaterial({ color: 0x16131c }),
    lens: new THREE.MeshToonMaterial({ color: 0x6f9a8c, emissive: 0x1a3a32, gradientMap }),
    mouth: new THREE.MeshBasicMaterial({ color: 0x5a2230 }),
  };

  const J = {}; // joints, animated by the pose blender
  const root = new THREE.Group();

  // Hips: everything hangs off this so the whole body can bob.
  J.hips = pivot(root, 0, 0.82, 0);
  J.hips.add(part(sphere(0.17), M.suitDark, { sy: 0.72, sz: 0.82 }));

  // A small lantern hooked on the belt (the warm light that follows you).
  {
    const lan = pivot(J.hips, 0.215, 0.0, -0.04);
    lan.add(part(geo('lanCage', () => new THREE.CylinderGeometry(0.045, 0.05, 0.11, 6, 1, true)), M.boot, { y: -0.08 }));
    lan.add(part(geo('lanCap', () => new THREE.ConeGeometry(0.055, 0.05, 6)), M.boot, { y: -0.005 }));
    lan.add(part(geo('lanGlow', () => new THREE.SphereGeometry(0.03, 10, 8)), new THREE.MeshBasicMaterial({ color: 0xffc070 }), { y: -0.08, outline: false }));
  }

  // Legs.
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'L' : 'R';
    const hip = pivot(J.hips, side * 0.1, -0.02, 0);
    hip.add(part(capsule(0.08, 0.2), M.suitDark, { y: -0.17 }));
    const knee = pivot(hip, 0, -0.36, 0);
    knee.add(part(sphere(0.074, 14, 10), M.suitDark, {}));
    knee.add(part(capsule(0.07, 0.18), M.suitDark, { y: -0.13 }));
    // Boot: a chunky rounded toe plus a heel.
    knee.add(part(sphere(0.1), M.boot, { y: -0.38, z: -0.05, sx: 0.85, sy: 0.6, sz: 1.35 }));
    knee.add(part(capsule(0.075, 0.02), M.boot, { y: -0.31, z: 0.01 }));
    J['hip' + name] = hip;
    J['knee' + name] = knee;
  }

  // Torso (spine pivot at the hips).
  J.spine = pivot(J.hips, 0, 0.02, 0);
  const torso = geo('torso', () => {
    const pts = [
      [0, -0.03], [0.15, -0.02], [0.19, 0.06], [0.2, 0.18], [0.215, 0.3],
      [0.21, 0.4], [0.17, 0.48], [0.09, 0.535], [0, 0.545],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(24), 28);
  });
  J.spine.add(part(torso, M.suit, { sz: 0.8 }));
  // Bib pocket and straps make it read as coveralls.
  J.spine.add(part(new THREE.BoxGeometry(0.16, 0.12, 0.03), M.suitDark, { y: 0.3, z: -0.165, outline: false }));
  for (const side of [-1, 1]) {
    J.spine.add(part(sphere(0.02, 10, 8), M.buckle, { x: side * 0.07, y: 0.37, z: -0.165, outline: false }));
  }
  // Belt.
  const belt = part(geo('belt', () => new THREE.TorusGeometry(0.192, 0.03, 8, 28)), M.belt, { y: 0.06, sz: 0.82 });
  belt.rotation.x = Math.PI / 2;
  J.spine.add(belt);
  J.spine.add(part(new THREE.BoxGeometry(0.07, 0.055, 0.02), M.buckle, { y: 0.06, z: -0.17, outline: false }));
  // A stained leather apron over the front, and a neckerchief in the crew colour.
  {
    const apron = part(geo('apron', () => new THREE.CylinderGeometry(0.225, 0.245, 0.62, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76)), M.apron, { y: 0.06, sz: 0.84 });
    apron.children[0].material = M.apron.clone();
    apron.children[0].material.side = THREE.DoubleSide;
    J.spine.add(apron);
    const kerchief = part(geo('kerchief', () => new THREE.TorusGeometry(0.1, 0.038, 8, 20)), M.crew, { y: 0.5, sz: 0.9 });
    kerchief.rotation.x = Math.PI / 2;
    J.spine.add(kerchief);
    J.spine.add(part(geo('knot', () => new THREE.ConeGeometry(0.06, 0.12, 4)), M.crewDark, { y: 0.42, z: -0.12, sz: 0.4 }));
  }

  // Arms.
  for (const side of [-1, 1]) {
    const name = side < 0 ? 'L' : 'R';
    const shoulder = pivot(J.spine, side * 0.215, 0.42, 0);
    shoulder.add(part(sphere(0.075), M.suit, {}));
    shoulder.add(part(capsule(0.066, 0.15), M.suit, { y: -0.13 }));
    const elbow = pivot(shoulder, 0, -0.27, 0);
    elbow.add(part(sphere(0.058, 12, 10), M.skin, {}));
    elbow.add(part(capsule(0.056, 0.12), M.skin, { y: -0.1 }));
    // Rubber glove with a cuff and a thumb.
    elbow.add(part(capsule(0.066, 0.02), M.glove, { y: -0.17 }));
    elbow.add(part(sphere(0.085), M.glove, { y: -0.27, sx: 0.9, sz: 0.8 }));
    elbow.add(part(sphere(0.036, 10, 8), M.glove, { x: -side * 0.06, y: -0.24, z: -0.04 }));
    J['shoulder' + name] = shoulder;
    J['elbow' + name] = elbow;
  }

  // Head.
  J.neck = pivot(J.spine, 0, 0.5, 0);
  J.neck.add(part(capsule(0.07, 0.04), M.skin, { y: 0.03 }));
  J.head = pivot(J.neck, 0, 0.06, 0);
  const H = new THREE.Group();
  H.scale.setScalar(0.86); // a less toy-like head
  J.head.add(H);
  const R = 0.27;
  const cy = R * 0.92; // head centre
  H.add(part(sphere(R, 32, 24), M.skin, { y: cy }));
  for (const side of [-1, 1]) {
    H.add(part(sphere(0.06, 12, 10), M.skinShade, { x: side * 0.262, y: cy - 0.02, sz: 0.6 }));
  }
  H.add(part(sphere(0.045, 14, 10), M.skinShade, { y: cy - 0.06, z: -0.265 }));

  // Eyes: big, glossy, slightly oval.
  const eyes = new THREE.Group();
  eyes.position.set(0, cy - 0.05, 0);
  H.add(eyes);
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.097, 0, -0.232);
    eye.rotation.y = side * -0.3;
    eye.scale.setScalar(0.85);
    eye.add(part(sphere(0.066, 18, 14), M.white, { sy: 1.3, sz: 0.55 }));
    eye.add(part(sphere(0.028, 14, 12), M.ink, { z: -0.03, y: -0.006, sy: 1.15, sz: 0.5, outline: false }));
    eye.add(part(sphere(0.008, 8, 6), M.glint, { x: 0.01, y: 0.012, z: -0.046, outline: false }));
    eyes.add(eye);
    const brow = part(capsule(0.013, 0.07), M.hair, { x: side * 0.1, y: cy + 0.05, z: -0.252, outline: false });
    brow.rotation.z = Math.PI / 2 + side * 0.12;
    H.add(brow);
  }
  J.eyes = eyes;

  // Smile.
  const smile = new THREE.Mesh(geo('smile', () => new THREE.TorusGeometry(0.068, 0.013, 6, 18, Math.PI)), M.mouth);
  smile.position.set(0, cy - 0.155, -0.22);
  smile.rotation.set(-0.45, 0, Math.PI);
  H.add(smile);

  // Hair poking out under the cap at the sides and back.
  for (const side of [-1, 1]) {
    H.add(part(sphere(0.08, 12, 10), M.hair, { x: side * 0.215, y: cy + 0.07, z: 0.05, sx: 0.6 }));
  }
  // The back of the skull is hair from the cap down to the collar (the follow
  // camera always sees it), with a ragged edge at the nape.
  H.add(part(geo('hairBack', () => new THREE.SphereGeometry(R + 0.012, 28, 16, 0.12, Math.PI - 0.24, 0, Math.PI * 0.8)), M.hair, { y: cy }));
  for (let i = 0; i < 7; i++) {
    const a = 0.35 + (i / 6) * (Math.PI - 0.7);
    const yy = cy - R * 0.74 - (i % 2) * 0.025;
    H.add(part(sphere(0.05, 10, 8), M.hair, { x: -Math.cos(a) * R * 0.62, y: yy, z: Math.sin(a) * R * 0.62, sy: 1.3, outline: false }));
  }

  // Cap: dome + brim + button, in the player's colour.
  const capR = R + 0.016;
  const capY = cy + 0.07;
  const capSy = 0.85;
  const dome = geo('capDome', () => new THREE.SphereGeometry(capR, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2));
  H.add(part(dome, M.crew, { y: capY, sy: capSy }));
  const brim = part(geo('brim', () => new THREE.CylinderGeometry(0.15, 0.16, 0.024, 28)), M.crewDark, {
    y: capY + 0.02,
    z: -0.2,
    sz: 0.95,
  });
  brim.rotation.x = 0.5; // tipped up so the eyes show from behind and above
  H.add(brim);
  H.add(part(sphere(0.028, 10, 8), M.crewDark, { y: capY + capR * capSy }));

  // Lab goggles strapped around the cap.
  const gy = 0.09; // height above the cap rim
  const ringR = Math.sqrt(capR * capR - (gy / capSy) ** 2) + 0.006;
  const strap = new THREE.Mesh(geo('strap', () => new THREE.TorusGeometry(ringR, 0.016, 6, 40)), M.boot);
  strap.position.y = capY + gy;
  strap.rotation.x = Math.PI / 2;
  H.add(strap);
  for (const side of [-1, 1]) {
    const lens = part(geo('lens', () => new THREE.CylinderGeometry(0.058, 0.058, 0.045, 20)), M.lens, {
      x: side * 0.085,
      y: capY + gy,
      z: -Math.sqrt(ringR * ringR - 0.085 * 0.085) - 0.005,
    });
    lens.rotation.set(Math.PI / 2, side * 0.32, 0, 'YXZ');
    H.add(lens);
  }

  return { root, J };
}

// ---- Poses ------------------------------------------------------------------

// A pose is joint -> [rx, ry, rz]; unspecified joints relax to 0.
const JOINTS = ['hips', 'spine', 'neck', 'head', 'hipL', 'hipR', 'kneeL', 'kneeR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR'];

function blankPose() {
  const p = {};
  for (const j of JOINTS) p[j] = [0, 0, 0];
  p.bob = 0;
  return p;
}

// ---- Public API -------------------------------------------------------------

export function createAvatar(name, color, { showTag = true } = {}) {
  const seed = hash(name);
  const { root: model, J } = buildBody(color, seed);
  const root = new THREE.Group();
  root.add(model);

  const shadow = new THREE.Mesh(
    geo('shadow', () => new THREE.CircleGeometry(0.32, 24)),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = -1;
  root.add(shadow);

  // Where a carried item sits: in both hands, in front of the chest.
  const handAnchor = new THREE.Object3D();
  handAnchor.position.set(0, 1.0, -0.34);
  root.add(handAnchor);

  const tag = textSprite(name, 0.3, 'rgba(22,33,29,0.88)');
  tag.position.y = 2.2;
  if (showTag) root.add(tag);

  let bubble = null;
  let emote = null; // { kind, until, start }
  let walkPhase = 0;
  let blinkAt = 1500 + (seed % 3000);
  const current = blankPose();

  function setTarget(target, k) {
    for (const j of JOINTS) {
      const c = current[j];
      const t = target[j];
      for (let i = 0; i < 3; i++) c[i] += (t[i] - c[i]) * k;
    }
    current.bob += (target.bob - current.bob) * k;
    for (const j of JOINTS) J[j].rotation.set(current[j][0], current[j][1], current[j][2]);
    J.hips.position.y = 0.82 + current.bob;
  }

  return {
    root,
    handAnchor,

    showEmote(kind, now) {
      if (bubble) root.remove(bubble);
      bubble = textSprite(EMOTE_TEXT[kind] || '?', 0.45, 'rgba(0,0,0,0)');
      bubble.position.y = 2.55;
      root.add(bubble);
      emote = { kind, start: now, until: now + EMOTE_MS };
    },

    // motion: { speed (m/s), backwards (bool), airborne (bool), groundOffset (m below root) }
    animate(dt, motion, now) {
      const { speed = 0, backwards = false, airborne = false, groundOffset = 0, working = false, carrying = false } = motion;
      const t = now / 1000;
      const p = blankPose();
      const amt = Math.min(1, speed / 4.5);

      if (airborne) {
        p.hipL = [0.7, 0, 0];
        p.hipR = [-0.25, 0, 0];
        p.kneeL = [-1.1, 0, 0];
        p.kneeR = [-0.5, 0, 0];
        p.shoulderL = [0.4, 0, -0.9];
        p.shoulderR = [-0.3, 0, 0.9];
        p.elbowL = [0.5, 0, 0];
        p.elbowR = [0.5, 0, 0];
        p.spine = [-0.08, 0, 0];
      } else if (speed > 0.2) {
        const dir = backwards ? -1 : 1;
        walkPhase += dt * (4 + speed * 1.6) * dir;
        const s = Math.sin(walkPhase);
        const c = Math.cos(walkPhase);
        const swing = 0.35 + 0.35 * amt;
        p.hipL = [s * swing, 0, 0];
        p.hipR = [-s * swing, 0, 0];
        p.kneeL = [-Math.max(0, c) * (0.4 + 0.7 * amt), 0, 0];
        p.kneeR = [-Math.max(0, -c) * (0.4 + 0.7 * amt), 0, 0];
        p.shoulderL = [-s * swing * 0.9, 0, -0.08];
        p.shoulderR = [s * swing * 0.9, 0, 0.08];
        p.elbowL = [0.35 + 0.3 * amt, 0, 0];
        p.elbowR = [0.35 + 0.3 * amt, 0, 0];
        p.spine = [-0.1 * amt * dir, s * 0.1, 0];
        p.head = [0.06 * amt * dir, -s * 0.08, 0];
        p.bob = Math.abs(c) * 0.045 * (0.5 + amt) - 0.02;
      } else if (working) {
        // Busy at a station: hands forward, fiddling, head down.
        const a = Math.sin(t * 7 + seed);
        const b = Math.sin(t * 5.3 + seed * 0.7);
        p.shoulderL = [1.05 + a * 0.12, 0, -0.18];
        p.shoulderR = [1.05 - b * 0.12, 0, 0.18];
        p.elbowL = [0.55 + b * 0.15, 0, 0];
        p.elbowR = [0.55 + a * 0.15, 0, 0];
        p.spine = [0.12, Math.sin(t * 0.7 + seed) * 0.06, 0];
        p.head = [0.35, Math.sin(t * 0.9 + seed) * 0.15, 0];
        p.bob = Math.sin(t * 2) * 0.005;
      } else {
        // Idle: breathe and sway a little.
        const b = Math.sin(t * 1.8);
        p.spine = [b * 0.015, 0, 0];
        p.shoulderL = [0.02, 0, -0.1 - b * 0.02];
        p.shoulderR = [0.02, 0, 0.1 + b * 0.02];
        p.elbowL = [0.15, 0, 0];
        p.elbowR = [0.15, 0, 0];
        p.head = [0, Math.sin(t * 0.4 + seed) * 0.12, 0];
        p.bob = b * 0.006;
      }

      // Carrying something: both hands out in front, whatever the legs do.
      if (carrying && !airborne) {
        const sway = speed > 0.2 ? Math.sin(walkPhase) * 0.05 : Math.sin(t * 1.8) * 0.02;
        p.shoulderL = [0.95 + sway, 0, 0.42];
        p.shoulderR = [0.95 - sway, 0, -0.42];
        p.elbowL = [0.75, 0, 0];
        p.elbowR = [0.75, 0, 0];
        p.head = [0.18, 0, 0];
      }

      if (emote) {
        const e = (now - emote.start) / 1000;
        if (now > emote.until) emote = null;
        else if (emote.kind === 'wave') {
          p.shoulderR = [0, 0, 2.7];
          p.elbowR = [0, 0, 0.25 + Math.sin(e * 12) * 0.4];
          p.head = [0, -0.15, -0.1];
        } else if (emote.kind === 'cheer') {
          const hop = Math.abs(Math.sin(e * 7));
          p.shoulderL = [0, 0, -2.75];
          p.shoulderR = [0, 0, 2.75];
          p.elbowL = [0, 0, -0.3];
          p.elbowR = [0, 0, 0.3];
          p.head = [-0.25, 0, 0];
          if (!airborne && speed < 0.2) p.bob = hop * 0.12;
        } else if (emote.kind === 'shrug') {
          p.shoulderL = [0.1, 0, -0.55];
          p.shoulderR = [0.1, 0, 0.55];
          p.elbowL = [1.3, -0.6, 0];
          p.elbowR = [1.3, 0.6, 0];
          p.head = [0.1, 0, 0.22];
          p.spine = [0, 0, -0.05];
        }
      }

      setTarget(p, 1 - Math.exp(-dt * 14));

      // Blink every few seconds.
      if (now > blinkAt) {
        J.eyes.scale.y = 0.1;
        if (now > blinkAt + 110) {
          J.eyes.scale.y = 1;
          blinkAt = now + 2200 + Math.random() * 3000;
        }
      }

      // Shadow stays on the ground and shrinks while in the air.
      shadow.position.y = -groundOffset + 0.012;
      const sh = Math.max(0.4, 1 - groundOffset * 0.4);
      shadow.scale.setScalar(sh);
      shadow.material.opacity = 0.3 * sh;

      if (bubble && now > (emote?.until ?? 0)) {
        root.remove(bubble);
        bubble.material.map.dispose();
        bubble = null;
      }
    },

    dispose() {
      tag.material.map.dispose();
      bubble?.material.map.dispose();
      shadow.material.dispose();
    },
  };
}

function textSprite(text, height, bg = 'rgba(16,14,24,0.6)') {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '600 44px system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 36;
  canvas.width = w;
  canvas.height = 64;
  ctx.font = font;
  ctx.fillStyle = bg;
  const r = 18;
  ctx.beginPath();
  ctx.roundRect(0, 4, w, 56, r);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.scale.set((w / 64) * height, height, 1);
  return sprite;
}
