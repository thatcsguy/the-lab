// Fuse Box, in the world. The cabinet hangs on the wall with its door folded
// right back. The board is a grid of square light-up buttons in brass bezels:
// tap one and it toggles itself and the buttons it is wired to.
//
// Normal boxes (wired to their orthogonal neighbours) show nothing on hover:
// the plus rule is on the header and you learn it by pressing. Chaotic boxes
// are wired differently on every box, so hovering a button outlines every
// button it would toggle.
//
// Presses show at once (the rules are tiny and deterministic) and the server's
// answer is checked against them.
import * as THREE from 'three';
import { fuseCabinetKit, fusePictoKit, fuseDimsOf, fuseGrid, fuseBoardKit, fuseLever, FUSE_COL } from '../props.js';
import { Kit } from '../geom.js';
import { ease, solid, Tweens } from './kit3d.js';

const OFF = new THREE.Color(FUSE_COL.smoke);
const LIT = new THREE.Color(FUSE_COL.lit);
const HOT = new THREE.Color('#fff6dc');
const RING = new THREE.Color('#ffd23f'); // outline on the buttons a hovered button would toggle
const RING_ME = new THREE.Color('#fff2c8'); // and on the hovered button itself
const DEPTH = 0.006; // button travel is half of this

const cabinetGeo = { false: null, true: null };
const pictoGeo = { false: null, true: null };
const boardGeo = {}; // by `${big}${n}`
const pictoMat = new THREE.MeshBasicMaterial({ vertexColors: true });
pictoMat.userData.shared = true; // module-wide: never disposed with a box

// One per mounted box: it goes when the box's Group is disposed.
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A flat square frame (outer side `o`, inner side `i`) in the xy plane.
function frameGeometry(o, i) {
  const s = new THREE.Shape();
  s.moveTo(-o / 2, -o / 2).lineTo(o / 2, -o / 2).lineTo(o / 2, o / 2).lineTo(-o / 2, o / 2).closePath();
  const h = new THREE.Path();
  h.moveTo(-i / 2, -i / 2).lineTo(-i / 2, i / 2).lineTo(i / 2, i / 2).lineTo(i / 2, -i / 2).closePath();
  s.holes.push(h);
  return new THREE.ShapeGeometry(s);
}

export default {
  mount({ group, view: v0, send }) {
    let view = v0;
    const big = !!v0.chaotic;
    const n = v0.n;
    const T = n * n;
    const D = fuseDimsOf(big);
    const G = fuseGrid(big, n);
    const p = G.pitch;
    const Z = G.boardZ;
    let lit = v0.lit.slice(); // what the rules say, with my presses applied
    let flips = v0.flips.slice();
    const shown = v0.lit.slice(); // what the buttons show (they catch up a beat later)
    let pending = 0;
    let hover = -1;
    let clock = 0;
    let wave = null; // solved flourish start
    const events = []; // { at, j } button flips waiting their turn
    const tw = new Tweens();

    if (!cabinetGeo[big]) {
      cabinetGeo[big] = fuseCabinetKit(big).build();
      cabinetGeo[big].userData.shared = true;
    }
    group.add(solid(cabinetGeo[big]));
    if (!pictoGeo[big]) {
      pictoGeo[big] = fusePictoKit(big).build();
      pictoGeo[big].userData.shared = true;
    }
    group.add(new THREE.Mesh(pictoGeo[big], pictoMat));
    // Static board: backing plates, bezels and unlit glass (as on the stand-in prop).
    const bk = `${big}${n}`;
    if (!boardGeo[bk]) {
      boardGeo[bk] = fuseBoardKit(new Kit({ grade: false }), big, n).build();
      boardGeo[bk].userData.shared = true;
    }
    group.add(solid(boardGeo[bk]));

    // ---- Buttons: a square of glass that lights up, and a soft glow when lit.
    const btnGeo = new THREE.BoxGeometry(G.btn, G.btn, DEPTH);
    const ringGeo = frameGeometry(p * 0.97, p * 0.83);
    const glowTex = glowTexture();
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: LIT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const zUp = Z + 0.007 + DEPTH / 2;
    const buttons = [];
    for (let i = 0; i < T; i++) {
      const C = G.cell(i);
      const mat = new THREE.MeshBasicMaterial({ color: (shown[i] ? LIT : OFF).clone() });
      const face = new THREE.Mesh(btnGeo, mat);
      face.position.set(C.x, C.y, zUp);
      const glow = new THREE.Sprite(glowMat.clone());
      glow.position.set(C.x, C.y, Z + 0.016);
      glow.renderOrder = 3;
      const ringMat = new THREE.MeshBasicMaterial({ color: RING.clone(), transparent: true, opacity: 0, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(C.x, C.y, Z + 0.0075);
      ring.visible = false;
      ring.renderOrder = 2;
      group.add(face, glow, ring);
      buttons.push({ face, mat, glow, ring, ringMat, ringOp: 0, pop: 0, flash: 0, push: 0, k: shown[i] ? 1 : 0 });
    }

    const pressCenter = new THREE.Vector3();
    function press(i) {
      lit[i] ^= 1;
      for (const j of view.links[i]) lit[j] ^= 1;
      flips[i] ^= 1;
      buttons[i].push = 1;
      // The pressed button flips at once, the rest a beat later, nearest first.
      const C = G.cell(i);
      for (const j of [i, ...view.links[i]]) {
        const Cj = G.cell(j);
        const d = Math.hypot(Cj.x - C.x, Cj.y - C.y) / p;
        events.push({ at: clock + (j === i ? 0 : 50 + d * 45), j });
      }
      pressCenter.set(C.x, C.y, 0);
    }

    function snapTo(v) {
      lit = v.lit.slice();
      events.length = 0;
      for (let i = 0; i < T; i++) if (shown[i] !== lit[i]) events.push({ at: clock + 60 + i * 22, j: i, set: lit[i] });
      flips = v.flips.slice();
    }

    const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(Z + 0.012));
    const hitPt = new THREE.Vector3();
    // The cell under the pointer, or -1.
    function cellAt(hit) {
      const pt = hit.local.intersectPlane(boardPlane, hitPt);
      return pt ? G.at(pt.x, pt.y) : -1;
    }

    function draw(dt) {
      for (let k = events.length - 1; k >= 0; k--) {
        const e = events[k];
        if (clock < e.at) continue;
        events.splice(k, 1);
        const want = e.set ?? shown[e.j] ^ 1;
        if (want !== shown[e.j]) {
          shown[e.j] = want;
          buttons[e.j].pop = 1;
          buttons[e.j].flash = 1;
        }
      }
      // Chaotic boxes only: outline what the hovered button would toggle.
      const live = big && hover >= 0 && !view.solved && wave == null;
      const affected = new Set(live ? [hover, ...view.links[hover]] : []);
      const kc = 1 - Math.exp(-dt * 14);
      buttons.forEach((B, i) => {
        B.k += ((shown[i] ? 1 : 0) - B.k) * (1 - Math.exp(-dt * 25));
        const k = B.k;
        B.mat.color.copy(OFF).lerp(LIT, k);
        let glow = k;
        if (wave != null) {
          const C = G.cell(i);
          const dd = Math.hypot(C.x - pressCenter.x, C.y - pressCenter.y);
          const w = (clock - wave - dd * 1400) / 260;
          if (w > 0 && w < 1) {
            const f = Math.sin(w * Math.PI);
            B.mat.color.lerp(HOT, f);
            glow += f * 1.2;
            B.pop = Math.max(B.pop, f * 0.6);
          }
        }
        if (B.flash > 0) {
          B.mat.color.lerp(HOT, B.flash * 0.7);
          glow += B.flash * 0.6;
          B.flash = Math.max(0, B.flash - dt / 0.22);
        }
        // Pressed in, then springs back out.
        B.face.position.z = zUp - (DEPTH / 2) * ease.outCubic(B.push);
        B.push = Math.max(0, B.push - dt / 0.14);
        const s = 1 + 0.08 * ease.outCubic(B.pop);
        B.pop = Math.max(0, B.pop - dt / 0.2);
        B.face.scale.set(s, s, 1);
        B.glow.scale.setScalar(p * (0.9 + 0.4 * Math.min(glow, 1.6)));
        B.glow.material.opacity = Math.min(1, glow * 0.55);
        B.glow.visible = glow > 0.01;
        // Outline.
        const to = affected.has(i) ? 1 : 0;
        B.ringOp += (to - B.ringOp) * kc;
        B.ring.visible = B.ringOp > 0.01;
        B.ringMat.opacity = B.ringOp;
        if (to) B.ringMat.color.copy(i === hover ? RING_ME : RING);
      });
    }

    const lever = fuseLever(big);
    return {
      // Door leaf (folded back on the left), board and restart lever, and as
      // little else as possible: the board as big as it will go.
      frame() {
        const { y0, w, doorW } = D;
        const left = -w / 2 - doorW - 0.03;
        const right = lever.at[0] + 0.09 * lever.scale + 0.03;
        const top = big ? y0 + 1.08 : y0 + 0.78;
        const bottom = y0 + 0.02;
        return {
          target: [(left + right) / 2, (top + bottom) / 2, 0],
          elev: 0.08,
          w: right - left,
          h: top - bottom,
          lever: lever.at,
          leverRot: lever.rot,
          leverScale: lever.scale,
        };
      },
      update(v, msg) {
        const restarted = v.restarts > view.restarts;
        view = v;
        // Count down only answers to my presses (a restart is answered too).
        if ((msg.ack !== undefined || msg.err) && !restarted) pending = Math.max(0, pending - 1);
        if (restarted || msg.err || pending === 0) {
          if (v.lit.some((x, i) => x !== lit[i]) || v.flips.some((x, i) => x !== flips[i])) snapTo(v);
        }
      },
      tick(dt) {
        clock += dt * 1000;
        tw.tick(dt);
        draw(dt);
      },
      down(hit) {
        // Fixed already, or about to be (my winning press is still on its way).
        if (view.solved || lit.every(Boolean)) return;
        const i = cellAt(hit);
        if (i < 0) return;
        press(i);
        pending++;
        send({ op: 'press', i });
      },
      move(hit) {
        hover = cellAt(hit);
      },
      leave() {
        hover = -1;
      },
      up(hit, ev) {
        if (ev?.pointerType === 'touch') hover = -1;
      },
      busy() {
        return tw.busy || events.length > 0 || buttons.some((B) => B.pop > 0.05 || B.push > 0);
      },
      flourish() {
        hover = -1;
        wave = clock;
      },
      // Leave the fixed box on the wall instead of swapping in the stock prop.
      settle() {
        tw.finishAll();
        buttons.forEach((B, i) => {
          shown[i] = 1;
          B.k = 1;
          B.mat.color.copy(LIT);
          B.face.scale.set(1, 1, 1);
          B.face.position.z = zUp;
          B.glow.scale.setScalar(p * 1.3);
          B.glow.material.opacity = 0.55;
          B.glow.visible = true;
          B.ring.visible = false;
        });
        return true;
      },
      cursor() {
        return view.solved || hover < 0 ? 'default' : 'pointer';
      },
      destroy() {
        glowMat.dispose();
      },
    };
  },
};
