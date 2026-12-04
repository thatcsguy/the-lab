// Every one of the Doctor's books, drawn with one instanced box and one big
// texture atlas (front cover, spine, back and page edges per book), so all
// 300-odd of them cost two draw calls wherever they are: lying in piles,
// stacked in someone's arms or standing on a shelf.
//
// The book you're holding up to read is drawn separately (the "hero") with a
// full-size cover, so the small print is legible.
//
// Loose and carried books are drawn LOOSE_SCALE times true size, with a
// brightness floor, so a pile reads from across a dark room; on a shelf and
// in the close-ups (which pose books through overrides) they are true size.
//
// State per book, as the server sends it:
//   [0, x, y, z, ry]   lying flat        [1, playerId, k]   k-th in a stack
//   [2, case, slot]    on a shelf
import * as THREE from 'three';
import { gradientMap, addLift } from './geom.js';
import { BUILT } from '/shared/lab-layout.js';
import { BOOKS, SERIES } from '/shared/library/catalogue.js';
import { caseSlots, slotLocal, CASE_DIMS, LOOSE_SCALE, PILE_R } from '/shared/library/shelf.js';
import { paintCover, paintSpine, paintPlain } from './book-art.js';

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const HELD_LIFT = 0.72; // of the loose books' brightness floor

// Atlas cells: cover | spine (up to SPINE_W, drawn at the book's own aspect) | back + pages.
const COVER_W = 140;
const CELL_H = 210;
const SPINE_W = 64;
const CELL_W = COVER_W + SPINE_W + 10;
const COLS = Math.floor(4096 / CELL_W);
const ROWS = Math.ceil(BOOKS.length / COLS);
const AW = COLS * CELL_W;
const AH = ROWS * CELL_H;

export const LIE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2); // cover up
export const FACE_ME = new THREE.Quaternion().setFromAxisAngle(UP, -Math.PI / 2); // cover toward +z

export const CASE_SLOTS = BUILT.bookcases.map((c) => caseSlots(c));
const caseM = BUILT.bookcases.map((c) => new THREE.Matrix4().compose(new THREE.Vector3(c.x, 0, c.z), new THREE.Quaternion().setFromAxisAngle(UP, c.ry), new THREE.Vector3(1, 1, 1)));
const caseQ = BUILT.bookcases.map((c) => new THREE.Quaternion().setFromAxisAngle(UP, c.ry));
export const caseMatrix = (c) => caseM[c];

function spinePx(b) {
  const B = BOOKS[b];
  return Math.max(12, Math.min(SPINE_W, Math.round((CELL_H * B.t) / B.h)));
}

function buildAtlas() {
  const c = document.createElement('canvas');
  c.width = AW;
  c.height = AH;
  const g = c.getContext('2d');
  for (const B of BOOKS) {
    const x = (B.id % COLS) * CELL_W;
    const y = Math.floor(B.id / COLS) * CELL_H;
    paintCover(g, B.id, x, y, COVER_W, CELL_H);
    paintSpine(g, B.id, x + COVER_W, y, spinePx(B.id), CELL_H);
    paintPlain(g, B.id, x + COVER_W + SPINE_W, y, 10, CELL_H);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function bookGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  // Faces in BoxGeometry order: +x cover, -x back, +y / -y page edges, +z spine, -z fore-edge.
  const code = [0, 1, 2, 2, 3, 2];
  const face = new Float32Array(g.attributes.position.count);
  for (let i = 0; i < face.length; i++) face[i] = code[Math.floor(i / 4)];
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 1));
  return g;
}

function bookMaterial(map) {
  const m = new THREE.MeshToonMaterial({ map, gradientMap });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFace;\nattribute vec3 aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec2 px;
          vec2 q = clamp(uv, 0.006, 0.994);
          if (aFace < 0.5) px = aCell.xy + vec2(q.x * ${COVER_W.toFixed(1)}, (1.0 - q.y) * ${CELL_H.toFixed(1)});
          else if (aFace < 1.5) px = aCell.xy + vec2(${(COVER_W + SPINE_W + 5).toFixed(1)}, 50.0);
          else if (aFace < 2.5) px = aCell.xy + vec2(${(COVER_W + SPINE_W + 1).toFixed(1)} + q.x * 8.0, 110.0 + q.y * 90.0);
          else px = aCell.xy + vec2(${COVER_W.toFixed(1)} + q.x * aCell.z, (1.0 - q.y) * ${CELL_H.toFixed(1)});
          vMapUv = vec2(px.x / ${AW.toFixed(1)}, 1.0 - px.y / ${AH.toFixed(1)});
        }`,
      );
    // A lower floor than the bottles': big parchment-edged books need less help.
    addLift(sh, 0.38);
  };
  return m;
}

// An ink outline that stays the same width on thin and thick books alike.
function outlineMat(width = 0.005) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { w: { value: width } },
    vertexShader: `uniform float w;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec4 wp = m * vec4(position, 1.0);
        wp.xyz += normalize(mat3(m) * normal) * w;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.086, 0.075, 0.11, 1.0); }',
  });
}

function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.45, outer);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---- The hero: the one book you're holding up, with a full-size cover. ---------------

function buildHero(scene) {
  const coverC = document.createElement('canvas');
  coverC.width = 600;
  coverC.height = 900;
  const spineC = document.createElement('canvas');
  spineC.height = 900;
  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const coverT = tex(coverC);
  const plainBack = new THREE.MeshToonMaterial({ gradientMap, color: '#888' });
  const pages = new THREE.MeshToonMaterial({ gradientMap, color: '#b8a47c' });
  const coverM = new THREE.MeshToonMaterial({ gradientMap, map: coverT });
  const spineM = new THREE.MeshToonMaterial({ gradientMap });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [coverM, plainBack, pages, pages, spineM, pages]);
  const ol = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: 0x16131c, side: THREE.BackSide }));
  ol.scale.setScalar(1.0);
  mesh.add(ol);
  mesh.visible = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  let shown = -1;
  return {
    mesh,
    get book() {
      return shown;
    },
    show(b) {
      if (b < 0) {
        shown = -1;
        mesh.visible = false;
        return;
      }
      if (b !== shown) {
        const B = BOOKS[b];
        const g = coverC.getContext('2d');
        g.clearRect(0, 0, 600, 900);
        paintCover(g, b, 0, 0, 600, 900);
        coverT.needsUpdate = true;
        spineC.width = Math.max(40, Math.round((900 * B.t) / B.h));
        paintSpine(spineC.getContext('2d'), b, 0, 0, spineC.width, 900);
        spineM.map?.dispose();
        spineM.map = tex(spineC);
        spineM.needsUpdate = true;
        plainBack.color.set(SERIES[B.series].look.bg).multiplyScalar(0.88);
        mesh.scale.set(B.t, B.h, B.d);
        ol.scale.set(1 + 0.008 / B.t, 1 + 0.008 / B.h, 1 + 0.008 / B.d);
        shown = b;
      }
      mesh.visible = true;
    },
  };
}

export function buildBooks(scene, { anchorOf }) {
  const N = BOOKS.length;
  const geo = bookGeometry();
  const cell = new Float32Array(N * 3);
  for (const B of BOOKS) {
    cell[B.id * 3] = (B.id % COLS) * CELL_W;
    cell[B.id * 3 + 1] = Math.floor(B.id / COLS) * CELL_H;
    cell[B.id * 3 + 2] = spinePx(B.id);
  }
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 3));
  const lift = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  geo.setAttribute('aLift', lift);
  const mesh = new THREE.InstancedMesh(geo, bookMaterial(buildAtlas()), N);
  const outline = new THREE.InstancedMesh(geo, outlineMat(), N);
  outline.instanceMatrix = mesh.instanceMatrix;
  for (const m of [mesh, outline]) {
    m.frustumCulled = false;
    for (let i = 0; i < N; i++) m.setMatrixAt(i, ZERO);
    scene.add(m);
  }
  const hero = buildHero(scene);

  // Where each book belongs, left in the dust: a clean footprint on the shelf,
  // a paler silhouette on the back panel the book's own height and thickness
  // (readable on rows above eye level too), and a brass tick on the shelf lip
  // that lights for the gap under the pointer.
  const markList = [];
  CASE_SLOTS.forEach((list, c) => {
    if (BUILT.bookcases[c].kind === 'trolley') return;
    list.forEach((sl, s) => markList.push({ c, s }));
  });
  const markIdx = new Map(markList.map((m, i) => [`${m.c}:${m.s}`, i]));
  const n = markList.length;
  const poly = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const layers = [
    // Footprint on the shelf.
    { geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat: new THREE.MeshLambertMaterial({ color: '#ffffff', ...poly }), base: '#9a774e', hot: '#c4a26c' },
    // Silhouette on the back panel.
    { geo: new THREE.PlaneGeometry(1, 1), mat: new THREE.MeshBasicMaterial({ color: '#ffffff', ...poly }), base: '#523d2b', hot: '#8a6c48' },
    // Tick on the shelf lip.
    { geo: new THREE.PlaneGeometry(1, 1), mat: new THREE.MeshBasicMaterial({ color: '#ffffff', ...poly }), base: '#8a6a2c', hot: '#ffe08a' },
  ];
  const matsOf = markList.map(({ c, s }) => {
    const cab = BUILT.bookcases[c];
    const D = CASE_DIMS[cab.kind];
    const sl = CASE_SLOTS[c][s];
    const L = slotLocal(cab, sl, sl.home);
    const B = BOOKS[sl.home];
    const w = Math.max(0.012, sl.w - 0.004);
    const Q = new THREE.Quaternion();
    return [
      new THREE.Matrix4().compose(new THREE.Vector3(L.x, L.y + 0.0015, L.z + 0.004), Q, new THREE.Vector3(w, 1, B.d + 0.008)),
      new THREE.Matrix4().compose(new THREE.Vector3(L.x, L.y + B.h / 2, -D.d / 2 + 0.0305), Q, new THREE.Vector3(w, B.h, 1)),
      new THREE.Matrix4().compose(new THREE.Vector3(L.x, L.y - 0.012, D.d / 2 + 0.0015), Q, new THREE.Vector3(Math.max(0.008, w - 0.006), 0.012, 1)),
    ].map((m) => m.premultiply(caseM[c]));
  });
  for (const [k, Ly] of layers.entries()) {
    Ly.base = new THREE.Color(Ly.base);
    Ly.hot = new THREE.Color(Ly.hot);
    Ly.mesh = new THREE.InstancedMesh(Ly.geo, Ly.mat, n);
    for (let i = 0; i < n; i++) {
      Ly.mesh.setMatrixAt(i, matsOf[i][k]);
      Ly.mesh.setColorAt(i, Ly.base);
    }
    Ly.mesh.frustumCulled = false;
    scene.add(Ly.mesh);
  }
  const occupied = new Map(); // "c:s" -> book
  let hotMark = -1;
  function showMark(c, s) {
    const i = markIdx.get(`${c}:${s}`);
    if (i === undefined) return;
    const full = occupied.has(`${c}:${s}`);
    layers.forEach((Ly, k) => {
      // The lip tick stays: it marks the slot whether or not a book is in it.
      Ly.mesh.setMatrixAt(i, full && k < 2 ? ZERO : matsOf[i][k]);
      Ly.mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // Focus glow under the pile you'd lift from (sized for the loose books).
  const focusMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6 * LOOSE_SCALE, 0.6 * LOOSE_SCALE).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTexture('rgba(255,190,110,0.5)', 'rgba(220,140,60,0.18)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  focusMesh.visible = false;
  focusMesh.renderOrder = 1;
  scene.add(focusMesh);
  let focus = -1;

  // Glints for a book that went home (gold) or at least into the right bookcase (pale).
  const goldTex = glowTexture('rgba(255,250,220,1)', 'rgba(255,200,80,0.55)');
  const paleTex = glowTexture('rgba(255,255,255,0.8)', 'rgba(200,220,255,0.25)');
  const glints = [];

  const books = BOOKS.map((B) => ({
    b: B.id,
    B,
    st: null,
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scale: new THREE.Vector3(B.t, B.h, B.d),
    mul: 1, // drawn size over true size, easing toward mulOf(it)
    anim: null,
    override: null,
    hidden: false,
  }));
  const tp = new THREE.Vector3();
  const tq = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const sv = new THREE.Vector3();
  const stackY = new Map(); // `${pid}:${k}` -> height of the books below

  // Loose and carried books are drawn big; shelved ones and close-up poses true size.
  const mulOf = (it) => (!it.override && (it.st?.[0] === 0 || it.st?.[0] === 1) ? LOOSE_SCALE : 1);

  function slotWorld(c, s, b, out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }) {
    const L = slotLocal(BUILT.bookcases[c], CASE_SLOTS[c][s], b);
    out.pos.set(L.x, L.y + BOOKS[b].h / 2, L.z).applyMatrix4(caseM[c]);
    out.quat.copy(caseQ[c]);
    return out;
  }

  // Where the state says book b should be (world), into tp / tq. False = hidden.
  function target(it) {
    const st = it.st;
    if (it.override) {
      tp.copy(it.override.pos);
      tq.copy(it.override.quat);
      return true;
    }
    if (st[0] === 0) {
      tq.setFromAxisAngle(UP, st[4]).multiply(LIE);
      tp.set(st[1], st[2] + (it.B.t * LOOSE_SCALE) / 2, st[3]);
      return true;
    }
    if (st[0] === 1) {
      const anchor = anchorOf(st[1]);
      if (!anchor) return false;
      anchor.updateWorldMatrix(true, false);
      anchor.matrixWorld.decompose(tp, tq, sv);
      const below = stackY.get(`${st[1]}:${st[2]}`) ?? 0;
      tp.y += -0.22 + below + (it.B.t * LOOSE_SCALE) / 2;
      // Spines out, away from the carrier's chest, each book a little askew.
      tq.multiply(q2.setFromAxisAngle(UP, Math.PI + (st[2] % 2 ? 0.09 : -0.08) + (((it.b * 7) % 5) - 2) * 0.03)).multiply(LIE);
      return true;
    }
    slotWorld(st[1], st[2], it.b, { pos: tp, quat: tq });
    const sl = CASE_SLOTS[st[1]][st[2]];
    if (sl && sl.home !== it.b) {
      const cq = caseQ[st[1]];
      if (it.B.t > sl.w + 0.006) {
        // Too fat for the gap: jammed in at an angle, sticking well out.
        const turn = ((it.b * 13) % 2 ? 1 : -1) * 0.35;
        tp.add(sv.set(0, 0.002, 0.08).applyQuaternion(cq));
        tq.premultiply(q2.setFromAxisAngle(UP, turn));
      } else {
        // Not where it belongs: it never quite seats, standing proud and
        // leaning on its foot.
        const lean = ((it.b * 13) % 2 ? 1 : -1) * 0.07;
        const h2 = it.B.h / 2;
        tp.add(sv.set(-Math.sin(lean) * h2, -(1 - Math.cos(lean)) * h2 + 0.002, 0.035).applyQuaternion(cq));
        tq.multiply(q2.setFromAxisAngle(FWD, lean));
      }
    }
    return true;
  }

  function write(it, visible) {
    if (!visible || it.hidden) mesh.setMatrixAt(it.b, ZERO);
    else mesh.setMatrixAt(it.b, m4.compose(it.pos, it.quat, sv.copy(it.scale).multiplyScalar(it.mul)));
    mesh.instanceMatrix.needsUpdate = true;
    // Carried books sit higher, nearer the lamps: a lower floor keeps the
    // stack from being the brightest thing in frame.
    const l = ((it.mul - 1) / (LOOSE_SCALE - 1)) * (it.st?.[0] === 1 ? HELD_LIFT : 1);
    if (lift.array[it.b] !== l) {
      lift.array[it.b] = l;
      lift.needsUpdate = true;
    }
  }

  function settle(it) {
    it.mul = mulOf(it);
    const vis = target(it);
    it.pos.copy(tp);
    it.quat.copy(tq);
    write(it, vis);
  }

  // Stack heights per player, recomputed when anything is carried or put down.
  function restack() {
    const per = new Map();
    for (const it of books) if (it.st?.[0] === 1) {
      if (!per.has(it.st[1])) per.set(it.st[1], []);
      per.get(it.st[1])[it.st[2]] = it;
    }
    stackY.clear();
    for (const [pid, list] of per) {
      let y = 0;
      list.forEach((it, k) => {
        if (!it) return;
        stackY.set(`${pid}:${k}`, y);
        y += it.B.t * LOOSE_SCALE + 0.002;
      });
    }
  }

  let clock = 0;
  const api = {
    mesh,
    hero,
    books,
    slotWorld,
    // Brighten the footprint of the gap under the pointer (-1 = none).
    hoverMark(c, s) {
      const i = c >= 0 ? markIdx.get(`${c}:${s}`) ?? -1 : -1;
      if (i === hotMark) return;
      for (const Ly of layers) {
        if (hotMark >= 0) Ly.mesh.setColorAt(hotMark, Ly.base);
        if (i >= 0) Ly.mesh.setColorAt(i, Ly.hot);
        Ly.mesh.instanceColor.needsUpdate = true;
      }
      hotMark = i;
    },
    setState(b, st, how = 'glide', from = null) {
      const it = books[b];
      const first = !it.st;
      const wasHeld = it.st?.[0] === 1;
      if (it.st?.[0] === 2 && occupied.get(`${it.st[1]}:${it.st[2]}`) === b) {
        occupied.delete(`${it.st[1]}:${it.st[2]}`);
        showMark(it.st[1], it.st[2]);
      }
      it.st = st;
      if (st[0] === 2) {
        occupied.set(`${st[1]}:${st[2]}`, b);
        showMark(st[1], st[2]);
      }
      if (st[0] === 1 || wasHeld) restack();
      if (st[0] !== 1) it.override = null;
      if (first || how === 'snap') {
        it.anim = null;
        settle(it);
        return;
      }
      const p0 = from?.pos ?? it.pos.clone();
      const q0 = from?.quat ?? it.quat.clone();
      it.anim = { t0: clock, dur: 0.34, p0: p0.clone(), q0: q0.clone(), arc: st[0] === 2 ? 0.02 : 0.15, m0: it.mul };
    },
    // A pose the views control directly (null = back to the state's pose).
    // `glide` eases into it; otherwise it snaps (for things that ride the camera).
    setOverride(b, pos, quat, glide = true) {
      const it = books[b];
      if (!it) return;
      const had = it.override;
      it.override = pos ? { pos: pos.clone(), quat: quat.clone() } : null;
      if (glide && (pos || had)) it.anim = { t0: clock, dur: 0.2, p0: it.pos.clone(), q0: it.quat.clone(), arc: 0, m0: it.mul };
      else if (!glide && pos) {
        it.anim = null;
        it.mul = 1;
        it.pos.copy(pos);
        it.quat.copy(quat);
        write(it, true);
      }
    },
    setHidden(b, on) {
      const it = books[b];
      if (!it || it.hidden === on) return;
      it.hidden = on;
      write(it, !!it.st);
    },
    poseOf(b) {
      return { pos: books[b].pos.clone(), quat: books[b].quat.clone() };
    },
    // The top book of the nearest pile within reach, preferring what's in front of you.
    nearestLoose(x, z, yaw, reach) {
      let best = -1;
      let bs = Infinity;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      for (const it of books) {
        const st = it.st;
        if (!st || st[0] !== 0) continue;
        const dx = st[1] - x;
        const dz = st[3] - z;
        const d = Math.hypot(dx, dz);
        if (d > reach) continue;
        const ahead = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
        const score = d - ahead * 0.5 - st[2] * 0.01;
        if (score < bs) [bs, best] = [score, it.b];
      }
      if (best < 0) return -1;
      // Lift from the top of that pile.
      const s0 = books[best].st;
      let top = best;
      for (const it of books) {
        const st = it.st;
        if (st?.[0] === 0 && Math.hypot(st[1] - s0[1], st[3] - s0[3]) < PILE_R && st[2] > books[top].st[2]) top = it.b;
      }
      return top;
    },
    setFocus(b) {
      focus = b;
      focusMesh.visible = b >= 0;
    },
    glint(b, kind) {
      const it = books[b];
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: kind === 'gold' ? goldTex : paleTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.renderOrder = 4;
      scene.add(s);
      glints.push({ s, it, t: 0, dur: kind === 'gold' ? 0.9 : 0.6, size: kind === 'gold' ? 0.4 : 0.28 });
    },
    update(dt) {
      clock += dt;
      for (const it of books) {
        if (!it.st) continue;
        const held = it.st[0] === 1 && !it.override;
        if (!it.anim && !held) continue;
        const vis = target(it);
        if (it.anim) {
          const A0 = it.anim;
          const k = Math.min(1, (clock - A0.t0) / A0.dur);
          const e = k * k * (3 - 2 * k);
          it.pos.copy(A0.p0).lerp(tp, e);
          it.pos.y += Math.sin(Math.PI * k) * A0.arc;
          it.quat.copy(A0.q0).slerp(tq, e);
          it.mul = A0.m0 + (mulOf(it) - A0.m0) * e;
          if (k >= 1) it.anim = null;
        } else {
          it.pos.copy(tp);
          it.quat.copy(tq);
          it.mul = mulOf(it);
        }
        write(it, vis);
      }
      if (focus >= 0) {
        const it = books[focus];
        focusMesh.position.set(it.pos.x, (it.st?.[0] === 0 ? it.st[2] : 0) + 0.015, it.pos.z);
        const s = 1 + Math.sin(clock * 4) * 0.08;
        focusMesh.scale.set(s, 1, s);
      }
      for (let i = glints.length - 1; i >= 0; i--) {
        const g = glints[i];
        g.t += dt;
        const k = g.t / g.dur;
        if (k >= 1) {
          scene.remove(g.s);
          g.s.material.dispose();
          glints.splice(i, 1);
          continue;
        }
        // Rises along the spine and fades.
        g.s.position.copy(g.it.pos).addScaledVector(UP, (k - 0.5) * g.it.B.h * 0.8);
        const z = new THREE.Vector3(0, 0, 1).applyQuaternion(g.it.quat).multiplyScalar(g.it.B.d / 2 + 0.03);
        g.s.position.add(z);
        const sz = g.size * Math.sin(Math.PI * Math.min(1, k * 1.3));
        g.s.scale.set(sz, sz, 1);
        g.s.material.opacity = 1 - k * 0.6;
      }
    },
  };
  return api;
}
