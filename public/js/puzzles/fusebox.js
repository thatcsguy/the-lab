// Fuse Box, in the world. The cabinet hangs on the wall with its door folded
// right back. Each cell of the board is a module: a lamp at the top and a
// toggle switch below it on its own raised plate. Flicking a switch sends a
// spark down its copper traces and flips its own lamp and the lamps it is
// wired to. A raised lever uncovers a bright window on its plate, so the board
// always shows which switches you have thrown.
//
// Hover the switch half of a cell: its traces light up, sparks run along them
// and the lamps it would flip pulse toward their new state. Hover the lamp
// half: the traces coming in to that lamp light up in blue, with the switches
// that feed it. On a chaotic box the traces of every raised switch stay lit,
// so you can see what is feeding what.
//
// Presses show at once (the rules are tiny and deterministic) and the server's
// answer is checked against them.
import * as THREE from 'three';
import { fuseCabinetKit, fusePictoKit, fuseDimsOf, fuseGrid, fuseLever, FUSE_COL } from '../props.js';
import { Kit, outlineMaterial } from '../geom.js';
import { ease, solid, toon, Tweens } from './kit3d.js';

const OFF = new THREE.Color(FUSE_COL.smoke);
const LIT = new THREE.Color(FUSE_COL.lit);
const HOT = new THREE.Color('#fff6dc');
const GOOD = new THREE.Color('#ffe9b0'); // white-gold bezels once it is fixed
const CHROME = new THREE.Color(FUSE_COL.bezel); // (brass, now)
const GOLD = new THREE.Color('#ffd23f');
const FEED = new THREE.Color('#c4b4ff'); // pale arc-violet: the spark feeding a hovered lamp, and its switches
const TRACE_DIM = new THREE.Color('#9a6234');
const TRACE_HOT = new THREE.Color('#ffe0a0'); // copper heated to white-gold
const TRACE_FEED = new THREE.Color('#e0a060'); // incoming traces: copper, warm but not white
const TIP_UP = new THREE.Color(FUSE_COL.tipUp);
const FLAG_OFF = new THREE.Color(FUSE_COL.flagOff);
const FLAG_ON = new THREE.Color(FUSE_COL.flagOn);
const TIP = new THREE.Color(FUSE_COL.tip);
const UP = 0.5; // toggle angle (about x): up and a little out of the board
const DOWN = Math.PI - 0.5;

const cabinetGeo = { false: null, true: null };
const pictoGeo = { false: null, true: null };
const pictoMat = new THREE.MeshBasicMaterial({ vertexColors: true });
// The toggles are small: a normal outline would swamp them. (Its own program
// cache key, or three.js reuses the first compiled outline's width.)
const thinInk = outlineMaterial(0.0022);
thinInk.customProgramCacheKey = () => 'fusebox-thin-ink';
pictoMat.userData.shared = thinInk.userData.shared = true; // module-wide: never disposed with a box
const thinInked = (mesh) => {
  mesh.add(new THREE.Mesh(mesh.geometry, thinInk));
  return mesh;
};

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

// Route a trace from switch i to lamp j: a short stem up to the switch's own
// lamp, then lamp to lamp. On a normal box that draws the same plus as the
// rule on the door. On a chaotic box the lamp-to-lamp leg goes straight when
// that is clear of every other lamp and switch, otherwise with one or two
// elbows through the gutters between modules.
function route(G, i, j, chaotic) {
  const n = G.n;
  const p = G.pitch;
  const S = G.sw(i);
  const A = G.lamp(i);
  const L = G.lamp(j);
  if (i === j) return [S, A];
  if (!chaotic) return [S, A, L];
  const blockers = [];
  for (let k = 0; k < n * n; k++) {
    if (k !== j && k !== i) blockers.push({ ...G.lamp(k), r: p * 0.24 });
    if (k !== i) blockers.push({ ...G.sw(k), r: p * 0.2 });
  }
  const clear = (a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1e-9;
    for (const o of blockers) {
      const u = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.y - a.y) * dy) / l2));
      if (Math.hypot(a.x + dx * u - o.x, a.y + dy * u - o.y) < o.r) return false;
    }
    return true;
  };
  if (clear(A, L)) return [S, A, L];
  const gutterPts = (c) => {
    const C = G.cell(c);
    const hx = p * 0.5;
    const hy = G.py * 0.5;
    return [
      { x: C.x + hx, y: C.y },
      { x: C.x - hx, y: C.y },
      { x: C.x, y: C.y + hy },
      { x: C.x, y: C.y - hy },
      { x: C.x + hx, y: C.y + hy },
      { x: C.x - hx, y: C.y + hy },
      { x: C.x + hx, y: C.y - hy },
      { x: C.x - hx, y: C.y - hy },
    ];
  };
  const len = (pts) => pts.reduce((s, q, k) => (k ? s + Math.hypot(q.x - pts[k - 1].x, q.y - pts[k - 1].y) : 0), 0);
  const P = gutterPts(i);
  const Q = gutterPts(j);
  let best = null;
  for (const w of [...P, ...Q]) {
    if (clear(A, w) && clear(w, L)) {
      const pts = [S, A, w, L];
      if (!best || len(pts) < len(best)) best = pts;
    }
  }
  if (best) return best;
  for (const a of P) {
    if (!clear(A, a)) continue;
    for (const b of Q) {
      if (clear(a, b) && clear(b, L)) {
        const pts = [S, A, a, b, L];
        if (!best || len(pts) < len(best)) best = pts;
      }
    }
  }
  return best ?? [S, A, L];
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
    let hoverLamp = false; // pointing at the lamp half of the hovered cell
    let clock = 0;
    let wave = null; // solved flourish start
    const events = []; // { at, j } lamp flips waiting for their spark
    const tw = new Tweens();
    // Who feeds each lamp (its own switch and every switch wired to it).
    const feeds = Array.from({ length: T }, (_, j) => [j]);
    view.links.forEach((l, i) => l.forEach((j) => feeds[j].push(i)));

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

    // ---- Static board: one raised module per cell and its switch plate.
    {
      const k = new Kit({ grade: false }); // matches fuseBoardKit
      for (let i = 0; i < T; i++) {
        const C = G.cell(i);
        const P = G.plate(i);
        const L = G.lamp(i);
        k.box(G.module.w, G.module.h, 0.006, FUSE_COL.module, { x: C.x, y: C.y, z: Z + 0.003, center: true });
        k.cyl(p * 0.26, p * 0.26, 0.001, FUSE_COL.soot, { x: L.x, y: L.y + p * 0.03, z: Z + 0.0068, rx: Math.PI / 2, center: true, sz: 1.25 }, 14);
        k.box(P.w, P.h, 0.006, FUSE_COL.plate, { x: P.x, y: P.y, z: Z + 0.009, center: true });
      }
      group.add(solid(k.build()));
    }

    // ---- Traces: copper strips on the modules from a switch to each lamp it drives.
    const segGeo = new THREE.PlaneGeometry(1, 1);
    const traces = []; // per switch: [{ mat, segs, pts, lens, total, j, op }]
    const incoming = Array.from({ length: T }, () => []); // per lamp: the traces into it
    for (let i = 0; i < T; i++) {
      const list = [];
      for (const j of [i, ...view.links[i]]) {
        // Over the switch plates (a trace may pass a plate), under the domes and toggles.
        const z = Z + 0.0134 + (i % 4) * 0.0002;
        const pts = route(G, i, j, big).map((q) => new THREE.Vector3(q.x, q.y, z));
        const mat = new THREE.MeshBasicMaterial({ color: TRACE_DIM.clone(), transparent: true, opacity: 0, depthWrite: false });
        const segs = [];
        const lens = [];
        for (let s = 1; s < pts.length; s++) {
          const a = pts[s - 1];
          const b = pts[s];
          const l = a.distanceTo(b);
          const mesh = new THREE.Mesh(segGeo, mat);
          mesh.position.copy(a).lerp(b, 0.5);
          mesh.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
          mesh.scale.set(l + (big ? 0.011 : 0.008), big ? 0.011 : 0.008, 1);
          mesh.visible = false;
          group.add(mesh);
          segs.push(mesh);
          lens.push(l);
        }
        const t = { mat, segs, pts, lens, total: lens.reduce((a, b) => a + b, 0), i, j, op: 0, flash: 0 };
        list.push(t);
        incoming[j].push(t);
      }
      traces.push(list);
    }
    // Point at distance u along a trace.
    const along = (t, u, out) => {
      let d = u * t.total;
      for (let s = 0; s < t.lens.length; s++) {
        if (d <= t.lens[s] || s === t.lens.length - 1) return out.copy(t.pts[s]).lerp(t.pts[s + 1], Math.min(1, d / (t.lens[s] || 1)));
        d -= t.lens[s];
      }
      return out;
    };

    // ---- Lamps: a smoked-glass dome in a chrome bezel, and a soft glow when lit.
    const domeGeo = new THREE.SphereGeometry(p * 0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
    const bezelGeo = new THREE.TorusGeometry(p * 0.17, p * 0.03, 6, 20);
    const glowTex = glowTexture();
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: LIT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const lamps = [];
    for (let i = 0; i < T; i++) {
      const L = G.lamp(i);
      const mat = new THREE.MeshBasicMaterial({ color: (shown[i] ? LIT : OFF).clone() });
      const dome = new THREE.Mesh(domeGeo, mat);
      dome.position.set(L.x, L.y, Z + 0.009);
      dome.scale.z = 0.8;
      const bmat = new THREE.MeshBasicMaterial({ color: CHROME.clone() });
      const bezel = new THREE.Mesh(bezelGeo, bmat);
      bezel.position.set(L.x, L.y, Z + 0.009);
      // The glow sits just over the module, behind the toggles (depth tested),
      // so a lit lamp never tints a lever.
      const glow = new THREE.Sprite(glowMat.clone());
      glow.position.set(L.x, L.y, Z + 0.014);
      glow.renderOrder = 3;
      group.add(dome, bezel, glow);
      lamps.push({ dome, mat, bezel, bmat, glow, pop: 0, flash: 0, k: shown[i] ? 1 : 0 });
    }

    // ---- Switches: a window on the plate, a chrome collar, a cream toggle with a red tip.
    const flagGeo = new THREE.PlaneGeometry(1, 1);
    const collarGeo = new THREE.CylinderGeometry(p * 0.1, p * 0.11, 0.018, 14).rotateX(Math.PI / 2);
    const leverGeo = new THREE.CylinderGeometry(p * 0.045, p * 0.06, p * 0.2, 10).translate(0, p * 0.1, 0);
    const tipGeo = new THREE.SphereGeometry(p * 0.075, 12, 8);
    const collarMat = toon('#4a4440');
    const leverMat = toon(FUSE_COL.lever);
    const switches = [];
    for (let i = 0; i < T; i++) {
      const S = G.sw(i);
      const F = G.flag(i);
      const flagMat = new THREE.MeshBasicMaterial({ color: (flips[i] ? FLAG_ON : FLAG_OFF).clone() });
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(F.x, F.y, Z + 0.0125);
      flag.scale.set(F.w, F.h, 1);
      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.set(S.x, S.y, Z + 0.017);
      const pivot = new THREE.Group();
      pivot.position.set(S.x, S.y, Z + 0.026);
      const tipMat = toon(FUSE_COL.tip);
      const lever = thinInked(new THREE.Mesh(leverGeo, leverMat));
      const tip = thinInked(new THREE.Mesh(tipGeo, tipMat));
      tip.position.y = p * 0.2;
      pivot.add(lever, tip);
      pivot.rotation.x = flips[i] ? UP : DOWN;
      group.add(flag, collar, pivot);
      switches.push({ pivot, tipMat, flagMat });
    }

    // ---- Sparks: beads of light that run along a trace.
    const beadMat = new THREE.SpriteMaterial({ map: glowTex, color: '#fff0b8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const feedBeadMat = new THREE.SpriteMaterial({ map: glowTex, color: '#c9b8ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const beads = [];
    const beadPool = [];
    function bead(t, t0, dur, size, kind = null) {
      let s = beadPool.pop();
      if (!s) {
        s = new THREE.Sprite(beadMat);
        s.renderOrder = 6;
        group.add(s);
      }
      s.material = kind === 'feed' ? feedBeadMat : beadMat;
      s.visible = true;
      beads.push({ s, t, t0, dur, size, kind });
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
        const dur = 70 + t.total * 900;
        bead(t, clock + 40, dur, p * 0.95);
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

    const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -(Z + 0.02));
    const hitPt = new THREE.Vector3();
    // { i, lamp } for the cell under the pointer, or null.
    function cellAt(hit) {
      const pt = hit.local.intersectPlane(boardPlane, hitPt);
      if (!pt) return null;
      const i = G.at(pt.x, pt.y + p * 0.04);
      return i < 0 ? null : { i, lamp: G.onLamp(i, pt.y + p * 0.04) };
    }

    const tmpV = new THREE.Vector3();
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
      const live = hover >= 0 && !view.solved && wave == null;
      const outHover = live && !hoverLamp ? hover : -1; // switch half: where it goes
      const inHover = live && hoverLamp ? hover : -1; // lamp half: what feeds it
      const affected = new Set(outHover >= 0 ? [outHover, ...view.links[outHover]] : []);
      const feeders = new Set(inHover >= 0 ? feeds[inHover] : []);
      const kc = 1 - Math.exp(-dt * 14);
      // Hover preview: the lamps a switch would flip pulse toward their new state.
      const pulse = 0.5 - 0.5 * Math.cos(clock / 170);
      lamps.forEach((L, i) => {
        L.k += ((shown[i] ? 1 : 0) - L.k) * (1 - Math.exp(-dt * 25));
        let k = L.k;
        if (affected.has(i) && pending === 0 && events.length === 0) k += ((shown[i] ? 0 : 1) - k) * 0.7 * pulse;
        L.mat.color.copy(OFF).lerp(LIT, k);
        let glow = k;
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
        L.glow.scale.setScalar(p * (0.5 + 0.3 * Math.min(glow, 1.6)));
        L.glow.material.opacity = Math.min(1, glow * 0.85);
        L.glow.visible = glow > 0.01;
        const bcol = wave != null && clock - wave > 400 ? GOOD : affected.has(i) ? GOLD : i === inHover ? FEED : CHROME;
        L.bmat.color.lerp(bcol, kc);
      });
      switches.forEach((S, i) => {
        const up = (DOWN - S.pivot.rotation.x) / (DOWN - UP); // 0 down .. 1 up, follows the lever
        S.flagMat.color.copy(FLAG_OFF).lerp(FLAG_ON, Math.max(0, Math.min(1, up)));
        // Brass knob down, bone once thrown; gold on the hovered switch, violet on its feeders.
        if (i === outHover) S.tipMat.color.copy(GOLD);
        else if (feeders.has(i)) S.tipMat.color.copy(FEED);
        else S.tipMat.color.copy(TIP).lerp(TIP_UP, Math.max(0, Math.min(1, up)));
      });
      // Traces: the hovered switch's (warm) or the hovered lamp's feeds (blue);
      // a chaotic board keeps the traces of raised switches faintly lit.
      for (const list of traces) {
        for (const t of list) {
          const out = t.i === outHover;
          const inn = t.j === inHover;
          const held = view.chaotic && wave == null && flips[t.i] && t.j !== t.i; // a raised switch's wiring
          let to = out || inn ? 1 : held ? 0.7 : 0;
          if (t.flash > 0) {
            to = Math.max(to, t.flash);
            t.flash = Math.max(0, t.flash - dt / 0.35);
          }
          t.op += (to - t.op) * kc;
          const vis = t.op > 0.01;
          for (const m of t.segs) {
            m.visible = vis;
            m.renderOrder = out || inn ? 2 : 1;
          }
          t.mat.opacity = t.op;
          if (inn && !out) t.mat.color.copy(TRACE_FEED);
          else t.mat.color.copy(TRACE_DIM).lerp(TRACE_HOT, out || t.flash > 0 ? 1 : held ? 0.45 : 0);
        }
      }
      // Idle sparks loop along the hovered traces so you see where they go
      // (out of a switch, or in to a lamp).
      if ((outHover >= 0 || inHover >= 0) && !beads.some((b) => b.kind) && pending === 0) {
        if (outHover >= 0) for (const t of traces[outHover]) if (t.j !== outHover) bead(t, clock + 120, 520, p * 0.5, 'hover');
        if (inHover >= 0) for (const t of incoming[inHover]) if (t.i !== inHover) bead(t, clock + 120, 520, p * 0.5, 'feed');
      }
      for (let k = beads.length - 1; k >= 0; k--) {
        const B = beads[k];
        const u = (clock - B.t0) / B.dur;
        if (u >= 1 || (B.kind && hover < 0)) {
          B.s.visible = false;
          beadPool.push(B.s);
          beads.splice(k, 1);
          continue;
        }
        B.s.visible = u >= 0;
        // Feed sparks also run from the switch toward the lamp: power flows that way.
        along(B.t, Math.max(0, u), tmpV);
        B.s.position.copy(tmpV);
        B.s.position.z += 0.006;
        B.s.scale.setScalar(B.size * (0.8 + 0.4 * Math.sin(u * Math.PI)));
      }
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
        const c = cellAt(hit);
        if (!c) return;
        press(c.i);
        pending++;
        send({ op: 'press', i: c.i });
      },
      move(hit) {
        const c = cellAt(hit);
        const h = c ? c.i : -1;
        const hl = !!c?.lamp;
        if (h !== hover || hl !== hoverLamp) {
          for (const B of beads) if (B.kind) B.t0 = -1e9;
          hover = h;
          hoverLamp = hl;
        }
      },
      leave() {
        hover = -1;
      },
      up(hit, ev) {
        if (ev?.pointerType === 'touch') hover = -1;
      },
      busy() {
        return tw.busy || events.length > 0 || beads.some((b) => !b.kind) || lamps.some((L) => L.pop > 0.05);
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
          L.glow.scale.setScalar(p * 0.8);
          L.glow.material.opacity = 0.85;
          L.glow.visible = true;
        });
        for (const list of traces) for (const t of list) for (const m of t.segs) m.visible = false;
        return true;
      },
      cursor() {
        return view.solved || hover < 0 ? 'default' : 'pointer';
      },
      destroy() {
        glowMat.dispose();
        beadMat.dispose();
        feedBeadMat.dispose();
      },
    };
  },
};
