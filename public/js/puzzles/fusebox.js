// Fuse Box, in the world. The cabinet hangs on the wall with its door open: a
// grid of chunky toggle switches, each with its own lamp above it. Flicking a
// switch sends a spark down its copper traces and flips its own lamp and the
// lamps it is wired to. Hovering a switch lights up its traces on the board.
// Normal boxes only show the wiring of the switch you point at; the heavy
// chaotic boxes show all of it faintly, all the time.
//
// Presses show at once (the rules are tiny and deterministic) and the server's
// answer is checked against them.
import * as THREE from 'three';
import { fuseCabinetKit, fuseDimsOf, fuseGrid } from '../props.js';
import { ease, solid, inked, toon, Tweens } from './kit3d.js';

const OFF = new THREE.Color('#4a120e');
const LIT = new THREE.Color('#ffc56b');
const HOT = new THREE.Color('#fff6dc');
const GOOD = new THREE.Color('#8dff8a');
const CHROME = new THREE.Color('#b7c1c9');
const GOLD = new THREE.Color('#ffd23f');
const TRACE_DIM = new THREE.Color('#9a6234');
const TRACE_HOT = new THREE.Color('#ffcf73');
const UP = 0.42; // toggle angle (about x) when flipped up
const DOWN = Math.PI - 0.42;

const cabinetGeo = { false: null, true: null };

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
    const shown = v0.lit.slice(); // what the lamps show (they catch up as sparks arrive)
    let pending = 0;
    let hover = -1;
    let clock = 0;
    let wave = null; // solved flourish start
    const events = []; // { at, j } lamp flips waiting for their spark
    const tw = new Tweens();

    if (!cabinetGeo[big]) {
      cabinetGeo[big] = fuseCabinetKit(big).build();
      cabinetGeo[big].userData.shared = true;
    }
    group.add(solid(cabinetGeo[big]));

    // ---- Traces: copper strips on the board from a switch to each lamp it drives.
    const traceGeo = new THREE.PlaneGeometry(1, 1);
    const traces = []; // per switch: [{ mesh, mat, a, b, j }]
    for (let i = 0; i < T; i++) {
      const S = G.sw(i);
      const list = [];
      for (const j of [i, ...view.links[i]]) {
        const L = G.lamp(j);
        const a = new THREE.Vector3(S.x, S.y, Z + 0.0015 + (i % 4) * 0.0004);
        const b = new THREE.Vector3(L.x, L.y, a.z);
        const mat = new THREE.MeshBasicMaterial({ color: TRACE_DIM.clone(), transparent: true, opacity: 0, depthWrite: false });
        const mesh = new THREE.Mesh(traceGeo, mat);
        const len = a.distanceTo(b);
        mesh.position.copy(a).lerp(b, 0.5);
        mesh.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
        mesh.scale.set(len, big ? 0.011 : 0.008, 1);
        mesh.visible = false;
        group.add(mesh);
        list.push({ mesh, mat, a, b, j, op: 0 });
      }
      traces.push(list);
    }

    // ---- Lamps: a dome in a chrome bezel, and a soft glow when lit.
    const domeGeo = new THREE.SphereGeometry(p * 0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
    const bezelGeo = new THREE.TorusGeometry(p * 0.17, p * 0.03, 6, 20);
    const glowTex = glowTexture();
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: LIT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const lamps = [];
    for (let i = 0; i < T; i++) {
      const L = G.lamp(i);
      const mat = new THREE.MeshBasicMaterial({ color: (shown[i] ? LIT : OFF).clone() });
      const dome = new THREE.Mesh(domeGeo, mat);
      dome.position.set(L.x, L.y, Z + 0.004);
      dome.scale.z = 0.8;
      const bmat = new THREE.MeshBasicMaterial({ color: CHROME.clone() });
      const bezel = new THREE.Mesh(bezelGeo, bmat);
      bezel.position.set(L.x, L.y, Z + 0.004);
      const glow = new THREE.Sprite(glowMat.clone());
      glow.position.set(L.x, L.y, Z + 0.03);
      glow.renderOrder = 5;
      group.add(dome, bezel, glow);
      lamps.push({ dome, mat, bezel, bmat, glow, pop: 0, flash: 0, k: shown[i] ? 1 : 0 });
    }

    // ---- Switches: steel plate, chrome collar, a black toggle with a cream tip.
    const plateGeo = new THREE.BoxGeometry(p * 0.42, p * 0.5, 0.008);
    const collarGeo = new THREE.CylinderGeometry(p * 0.1, p * 0.11, 0.018, 14).rotateX(Math.PI / 2);
    const leverGeo = new THREE.CylinderGeometry(p * 0.04, p * 0.055, p * 0.34, 10).translate(0, p * 0.17, 0);
    const tipGeo = new THREE.SphereGeometry(p * 0.065, 12, 8);
    const plateMat = toon('#a9b3ba');
    const collarMat = toon('#d5dde2');
    const leverMat = toon('#24282c');
    const switches = [];
    for (let i = 0; i < T; i++) {
      const S = G.sw(i);
      const plate = inked(new THREE.Mesh(plateGeo, plateMat));
      plate.position.set(S.x, S.y, Z + 0.004);
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.set(S.x, S.y, Z + 0.017);
      const pivot = new THREE.Group();
      pivot.position.set(S.x, S.y, Z + 0.024);
      const tipMat = toon('#ece4cf');
      const lever = inked(new THREE.Mesh(leverGeo, leverMat));
      const tip = inked(new THREE.Mesh(tipGeo, tipMat));
      tip.position.y = p * 0.34;
      pivot.add(lever, tip);
      pivot.rotation.x = flips[i] ? UP : DOWN;
      group.add(plate, collar, pivot);
      switches.push({ pivot, tipMat, ang: pivot.rotation.x });
    }

    // ---- Sparks: beads of light that run along a trace.
    const beadMat = new THREE.SpriteMaterial({ map: glowTex, color: '#fff0b8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const beads = [];
    const beadPool = [];
    function bead(a, b, t0, dur, size, hoverBead = false) {
      let s = beadPool.pop();
      if (!s) {
        s = new THREE.Sprite(beadMat);
        s.renderOrder = 6;
        group.add(s);
      }
      s.visible = true;
      beads.push({ s, a, b, t0, dur, size, hoverBead });
    }

    const pressCenter = new THREE.Vector3();
    function press(i) {
      lit[i] ^= 1;
      for (const j of view.links[i]) lit[j] ^= 1;
      flips[i] ^= 1;
      const sw = switches[i];
      const from = sw.pivot.rotation.x;
      const to = flips[i] ? UP : DOWN;
      tw.add(130, (k) => (sw.pivot.rotation.x = from + (to - from) * k), null, ease.outBack);
      // A spark runs down each trace; the lamp flips when it gets there.
      for (const t of traces[i]) {
        const dur = 70 + t.a.distanceTo(t.b) * 900;
        bead(t.a, t.b, clock + 40, dur, p * 0.95);
        events.push({ at: clock + 40 + dur, j: t.j });
        t.flash = 1;
      }
      pressCenter.set(G.sw(i).x, G.sw(i).y, 0);
    }

    function snapTo(v) {
      lit = v.lit.slice();
      events.length = 0;
      for (let i = 0; i < T; i++) {
        if (flips[i] !== v.flips[i]) {
          const sw = switches[i];
          const from = sw.pivot.rotation.x;
          const to = v.flips[i] ? UP : DOWN;
          tw.add(220, (k) => (sw.pivot.rotation.x = from + (to - from) * k), null, ease.inOutCubic, (i % n) * 25);
        }
        if (shown[i] !== lit[i]) events.push({ at: clock + 60 + i * 22, j: i, set: lit[i] });
      }
      flips = v.flips.slice();
    }

    function cellAt(hit) {
      const pt = hit.local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(Z + 0.02)), new THREE.Vector3());
      if (!pt) return -1;
      return G.at(pt.x, pt.y + p * 0.05);
    }

    function draw(dt) {
      // Lamp flips whose spark has arrived.
      for (let k = events.length - 1; k >= 0; k--) {
        const e = events[k];
        if (clock < e.at) continue;
        events.splice(k, 1);
        const want = e.set ?? shown[e.j] ^ 1;
        if (want !== shown[e.j]) {
          shown[e.j] = want;
          lamps[e.j].pop = 1;
          lamps[e.j].flash = 1;
        }
      }
      const affected = new Set(hover >= 0 && !view.solved ? [hover, ...view.links[hover]] : []);
      const kc = 1 - Math.exp(-dt * 14);
      lamps.forEach((L, i) => {
        L.k += ((shown[i] ? 1 : 0) - L.k) * (1 - Math.exp(-dt * 25));
        L.mat.color.copy(OFF).lerp(LIT, L.k);
        let glow = L.k;
        if (wave != null) {
          const C = G.lamp(i);
          const dd = Math.hypot(C.x - pressCenter.x, C.y - pressCenter.y);
          const w = (clock - wave - dd * 1400) / 260;
          if (w > 0 && w < 1) {
            const f = Math.sin(w * Math.PI);
            L.mat.color.lerp(HOT, f);
            glow += f * 1.2;
            L.pop = Math.max(L.pop, f * 0.6);
          }
        }
        if (L.flash > 0) {
          L.mat.color.lerp(HOT, L.flash);
          glow += L.flash * 0.8;
          L.flash = Math.max(0, L.flash - dt / 0.22);
        }
        const s = 1 + 0.45 * ease.outCubic(L.pop);
        L.pop = Math.max(0, L.pop - dt / 0.2);
        L.dome.scale.set(s, s, 0.8 * s);
        L.glow.scale.setScalar(p * (0.75 + 0.35 * glow) * (glow > 0.01 ? 1 : 0));
        L.glow.material.opacity = Math.min(1, glow * 0.9);
        L.glow.visible = glow > 0.01;
        const bcol = wave != null && clock - wave > 400 ? GOOD : affected.has(i) ? GOLD : CHROME;
        L.bmat.color.lerp(bcol, kc);
      });
      switches.forEach((S, i) => S.tipMat.color.set(i === hover && !view.solved ? '#ffd23f' : '#ece4cf'));
      // Traces: the hovered switch's are bright; a chaotic board shows the rest faintly.
      traces.forEach((list, i) => {
        for (const t of list) {
          const on = i === hover && !view.solved;
          let to = on ? 1 : view.chaotic && wave == null ? 0.38 : 0;
          if (t.flash > 0) {
            to = Math.max(to, t.flash);
            t.flash = Math.max(0, t.flash - dt / 0.35);
          }
          t.op += (to - t.op) * kc;
          t.mesh.visible = t.op > 0.01;
          t.mat.opacity = t.op;
          t.mat.color.copy(TRACE_DIM).lerp(TRACE_HOT, on || t.flash > 0 ? 1 : 0);
          t.mesh.renderOrder = on ? 2 : 1;
        }
      });
      // Idle sparks loop down the hovered switch's traces so you see where they go.
      if (hover >= 0 && !view.solved && !beads.some((b) => b.hoverBead) && pending === 0) {
        for (const t of traces[hover]) if (t.j !== hover) bead(t.a, t.b, clock + 120, 520, p * 0.5, true);
      }
      for (let k = beads.length - 1; k >= 0; k--) {
        const B = beads[k];
        const u = (clock - B.t0) / B.dur;
        if (u >= 1 || (B.hoverBead && hover < 0)) {
          B.s.visible = false;
          beadPool.push(B.s);
          beads.splice(k, 1);
          continue;
        }
        B.s.visible = u >= 0;
        B.s.position.copy(B.a).lerp(B.b, Math.max(0, u));
        B.s.position.z += 0.006;
        B.s.scale.setScalar(B.size * (0.8 + 0.4 * Math.sin(u * Math.PI)));
      }
    }

    return {
      frame() {
        const { w, y0, h, wallZ } = D;
        return big
          ? { target: [0.14, y0 + h * 0.5, 0], elev: 0.08, w: 1.3, h: 1.22, lever: [w / 2 + 0.2, y0 + 0.22, wallZ], leverRot: [Math.PI / 2, 0, 0] }
          : { target: [0.1, y0 + h * 0.5 - 0.02, 0], elev: 0.08, w: 0.9, h: 0.9, lever: [w / 2 + 0.13, y0 + 0.18, wallZ], leverRot: [Math.PI / 2, 0, 0] };
      },
      update(v, msg) {
        const restarted = v.restarts > view.restarts;
        view = v;
        if (msg.ack !== undefined || msg.err) pending = Math.max(0, pending - 1);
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
        if (view.solved) return;
        const i = cellAt(hit);
        if (i < 0) return;
        press(i);
        pending++;
        send({ op: 'press', i });
      },
      move(hit) {
        const h = cellAt(hit);
        if (h !== hover) {
          for (const B of beads) if (B.hoverBead) B.t0 = -1e9;
          hover = h;
        }
      },
      leave() {
        hover = -1;
      },
      up(hit, ev) {
        if (ev?.pointerType === 'touch') hover = -1;
      },
      busy() {
        return tw.busy || events.length > 0 || beads.some((b) => !b.hoverBead) || lamps.some((L) => L.pop > 0.05);
      },
      flourish() {
        hover = -1;
        wave = clock;
      },
      // Leave the fixed box on the wall instead of swapping in the stock prop.
      settle() {
        tw.finishAll();
        for (const B of beads) B.s.visible = false;
        lamps.forEach((L, i) => {
          shown[i] = 1;
          L.k = 1;
          L.mat.color.copy(LIT);
          L.bmat.color.copy(GOOD);
          L.dome.scale.set(1, 1, 0.8);
          L.glow.scale.setScalar(p * 1.1);
          L.glow.material.opacity = 0.9;
          L.glow.visible = true;
        });
        for (const list of traces) for (const t of list) t.mesh.visible = false;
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
