// Patch Panel, in the world. Plugs sit in sockets on the cabinet's pegboard,
// joined by thin cables. Click a plug to pull it out, click another to swap
// them. Every cable is the same plain cotton, always; where two cross, the
// crossing sparks, glows and scorches the board behind it, and the load gauge
// climbs. The board is clean when none cross.
// Swaps show at once and are confirmed by the server.
//
// Cables hang with a slight sag, all with the same curvature, so the drawn
// curves cross exactly when the straight runs the rules use do (two parabolas
// with the same curvature differ by a straight line, so they cross at most
// once, and the sag is kept smaller than any plug's gap to a foreign cable).
// Where two cables cross, the upper one lifts off the lower so it's clear
// which is on top.
import * as THREE from 'three';
import { segmentsCross } from '/shared/puzzles/patchpanel.js';
import { patchCabinetKit, CABLE, BRASS } from '../props.js';
import { ease, solid, inked, toon } from './kit3d.js';

const SCALE = 1 / 900; // metres per board unit
const FACE_Z = 0.297; // 2 mm proud of the pegboard
const PLUG_LEN = 0.035;
const PULL = 0.05;
const HIT_R = 40; // board units (~4.5 cm)
const PLUG_R = 0.018;
// One colour for every cable, crossed or not (heat shows at the crossing itself).
const OK = new THREE.Color(CABLE);
const WHITE = new THREE.Color('#ffffff');
const CABLE_R = 0.0035; // half the old thickness
const INK_W = 0.0016;
const SAG_MAX = 11; // board units of drop at the middle of the widest possible span
const SAG_K0 = SAG_MAX / 330 ** 2; // drop = k * (x - x0) * (x1 - x), board units
const LIFT = 0.011; // metres the upper cable rises at a crossing
const DIP = 0.003; // and the lower one settles
const LIFT_W = 26; // board units, half-width of the lift bump
const RING = '#a8843a'; // brass socket rings
const HOVER = '#ffd23f';

let cabinetGeo = null;

let sparkTex = null;
function sparkTexture() {
  if (sparkTex) return sparkTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 ? 9 : i % 4 ? 22 : 29;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.closePath();
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 28);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.35, '#fff1a8');
  grd.addColorStop(1, '#ff8a2a');
  g.fillStyle = grd;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#1a1420';
  g.stroke();
  sparkTex = new THREE.CanvasTexture(c);
  sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
}
// A soft radial blob (white), for the heat glow and, tinted dark, the scorch.
let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  blobTex.colorSpace = THREE.SRGBColorSpace;
  return blobTex;
}

// How many other cables each cable crosses, and the crossing pairs.
function heatOf(holes, edges, at) {
  const count = new Array(edges.length).fill(0);
  const pairs = [];
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segmentsCross(holes[at[a]], holes[at[b]], holes[at[c]], holes[at[d]])) {
        count[i]++;
        count[j]++;
        pairs.push([i, j]);
      }
    }
  }
  return { count, pairs, n: pairs.length };
}

// A sagging cable in board units: the straight run plus a drop that only
// depends on horizontal position (a vertical cable hangs straight).
function sagAt(A, B, k, t) {
  const x = A.x + (B.x - A.x) * t;
  const y = A.y + (B.y - A.y) * t;
  const x0 = Math.min(A.x, B.x);
  const x1 = Math.max(A.x, B.x);
  return { x, y: y + k * (x - x0) * (x1 - x) };
}

// The largest common sag that keeps every curve on the same side of every
// plug it doesn't end at, so the picture never disagrees with the rules.
function safeSag(holes, edges, at) {
  let k = SAG_K0;
  for (const [a, b] of edges) {
    const A = holes[at[a]];
    const B = holes[at[b]];
    const x0 = Math.min(A.x, B.x);
    const x1 = Math.max(A.x, B.x);
    if (x1 - x0 < 1) continue;
    for (let h = 0; h < holes.length; h++) {
      if (h === at[a] || h === at[b]) continue;
      const P = holes[h];
      if (P.x <= x0 || P.x >= x1) continue;
      const lineY = A.y + ((B.y - A.y) * (P.x - A.x)) / (B.x - A.x);
      const shape = (P.x - x0) * (x1 - P.x);
      k = Math.min(k, (0.7 * Math.abs(P.y - lineY)) / shape);
    }
  }
  return k;
}

// Where two sagging cables cross: params along each and the board point.
const SAMPLES = 24;
function curveCross(A, B, C, D, k) {
  let pa = sagAt(A, B, k, 0);
  for (let i = 1; i <= SAMPLES; i++) {
    const pb = sagAt(A, B, k, i / SAMPLES);
    let pc = sagAt(C, D, k, 0);
    for (let j = 1; j <= SAMPLES; j++) {
      const pd = sagAt(C, D, k, j / SAMPLES);
      const den = (pb.x - pa.x) * (pd.y - pc.y) - (pb.y - pa.y) * (pd.x - pc.x);
      if (den) {
        const u = ((pc.x - pa.x) * (pd.y - pc.y) - (pc.y - pa.y) * (pd.x - pc.x)) / den;
        const v = ((pc.x - pa.x) * (pb.y - pa.y) - (pc.y - pa.y) * (pb.x - pa.x)) / den;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
          return { t1: (i - 1 + u) / SAMPLES, t2: (j - 1 + v) / SAMPLES, p: { x: pa.x + (pb.x - pa.x) * u, y: pa.y + (pb.y - pa.y) * u } };
        }
      }
      pc = pd;
    }
    pa = pb;
  }
  return null;
}

// The 3D curve a cable's tube is swept along, in station space.
class CableCurve extends THREE.Curve {
  constructor() {
    super();
    this.A = { x: 0, y: 0 };
    this.B = { x: 0, y: 0 };
    this.zA = 0;
    this.zB = 0;
    this.k = 0;
    this.bumps = []; // { t, h } with h in metres
    this.len = 1;
  }
  getPoint(t, out = new THREE.Vector3()) {
    const p = sagAt(this.A, this.B, this.k, t);
    let z = this.zA + (this.zB - this.zA) * t;
    for (const b of this.bumps) {
      const d = ((t - b.t) * this.len) / LIFT_W;
      z += b.h * Math.exp(-d * d);
    }
    return out.set((p.x - 360) * SCALE, 1.2 + (230 - p.y) * SCALE, z);
  }
}

export default {
  mount({ group, view: v0, send }) {
    let view = v0;
    let at = v0.at.slice();
    let pending = 0;
    let sel = -1;
    let hover = -1;
    let anims = []; // per-plug flights: { p, from, sign, t0, dur }
    let heat = heatOf(view.holes, view.edges, at); // what the board shows (updated when plugs land)
    let wave = null; // solved flourish start time
    let done = false; // the solved wave has finished
    let clock = 0; // ms, advanced by tick (so dev slow motion works)
    const sparkBorn = new Map(); // "i,j" -> clock when that crossing appeared
    const toLocal = (b, z = FACE_Z) => new THREE.Vector3((b.x - 360) * SCALE, 1.2 + (230 - b.y) * SCALE, z);

    if (!cabinetGeo) {
      cabinetGeo = patchCabinetKit().build();
      cabinetGeo.userData.shared = true;
    }
    group.add(solid(cabinetGeo));

    // Sockets, each with its own ring so hover can light it.
    const socketGeo = new THREE.CylinderGeometry(PLUG_R + 0.004, PLUG_R + 0.004, 0.008, 18).rotateX(Math.PI / 2);
    const ringGeo = new THREE.TorusGeometry(PLUG_R + 0.005, 0.004, 6, 20);
    const socketMat = toon('#2a211a');
    const rings = view.holes.map((h) => {
      const s = new THREE.Mesh(socketGeo, socketMat);
      s.position.copy(toLocal(h, FACE_Z - 0.002));
      const mat = toon(RING);
      const r = new THREE.Mesh(ringGeo, mat);
      r.position.copy(toLocal(h, FACE_Z + 0.002));
      group.add(s, r);
      return mat;
    });

    // Plugs: a brass body with a dark terminal post the cables clip onto.
    const bodyGeo = new THREE.CylinderGeometry(PLUG_R, PLUG_R, PLUG_LEN, 16).rotateX(Math.PI / 2).translate(0, 0, PLUG_LEN / 2);
    const postGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.024, 12).rotateX(Math.PI / 2);
    const postMat = toon('#16211d');
    const plugs = at.map(() => {
      const g = new THREE.Group();
      const mat = toon(BRASS);
      const body = inked(new THREE.Mesh(bodyGeo, mat));
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.z = PLUG_LEN + 0.011;
      g.add(body, post);
      group.add(g);
      return { g, mat, pos: { x: 0, y: 0 }, out: 0, outTo: 0, bulge: 0, pushed: false };
    });

    // Cables: thin sagging tubes with an ink shell like everything else in
    // the room, rebuilt only when their shape changes.
    const cables = view.edges.map(() => {
      const mat = new THREE.MeshBasicMaterial({ color: OK.clone(), transparent: true });
      const inkMat = new THREE.MeshBasicMaterial({ color: '#1a1420', side: THREE.BackSide, transparent: true });
      const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      const ink = new THREE.Mesh(new THREE.BufferGeometry(), inkMat);
      group.add(ink, m);
      return { m, ink, mat, inkMat, curve: new CableCurve(), key: '', lifts: [], amp: 0, op: 1, flash: 0 };
    });
    let sagK = safeSag(view.holes, view.edges, at);
    let sagShown = sagK;
    let crossPts = []; // [{ i, j, t1, t2, p }] for the board as it stands

    function rebuild(C) {
      const c = C.curve;
      const len = Math.hypot(c.B.x - c.A.x, c.B.y - c.A.y);
      c.len = Math.max(1, len);
      const segs = Math.max(8, Math.min(64, Math.round(len / 9)));
      C.m.geometry.dispose();
      C.ink.geometry.dispose();
      C.m.geometry = new THREE.TubeGeometry(c, segs, CABLE_R, 6, false);
      C.ink.geometry = new THREE.TubeGeometry(c, segs, CABLE_R + INK_W, 6, false);
    }

    // Which cable rides over which at each crossing. The later cable of the
    // pair goes on top, so the order is stable as you work.
    function findCrossings() {
      crossPts = [];
      for (const C of cables) C.lifts = [];
      for (const [i, j] of heat.pairs) {
        const [a, b] = view.edges[i];
        const [c, d] = view.edges[j];
        const X = curveCross(plugs[a].pos, plugs[b].pos, plugs[c].pos, plugs[d].pos, sagShown);
        if (!X) continue;
        crossPts.push({ i, j, ...X });
        cables[j].lifts.push({ t: X.t2, h: LIFT });
        cables[i].lifts.push({ t: X.t1, h: -DIP });
      }
    }

    // Sparks at crossings.
    const sparkMat = new THREE.SpriteMaterial({ map: sparkTexture(), transparent: true, depthWrite: false });
    sparkMat.userData.shared = true; // disposed in destroy(), keeping the cached texture
    const sparks = [];
    // Each crossing also glows hot and leaves a scorch on the board behind it.
    const heatMat = new THREE.SpriteMaterial({ map: blobTexture(), color: 0xff7a2a, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
    const scorchMat = new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false });
    heatMat.userData.shared = scorchMat.userData.shared = true;
    const scorchGeo = new THREE.PlaneGeometry(1, 1);
    const heats = [];
    const sparkGroup = new THREE.Group();
    group.add(sparkGroup);

    // Load gauge, bottom left: an analog needle, green (clean) on the left, red on the right.
    const gauge = new THREE.Group();
    gauge.position.set(-0.3, 0.895, FACE_Z + 0.004);
    const face = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 28).rotateX(Math.PI / 2), toon('#cbbf9e')));
    const deg = Math.PI / 180;
    const green = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8, 135 * deg, 30 * deg), new THREE.MeshBasicMaterial({ color: '#5e7a46' }));
    const red = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8, 15 * deg, 30 * deg), new THREE.MeshBasicMaterial({ color: '#9a3328' }));
    green.position.z = red.position.z = 0.0035;
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.036, 0.002).translate(0, 0.016, 0), new THREE.MeshBasicMaterial({ color: '#16211d' }));
    needle.position.z = 0.0045;
    const hub = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), new THREE.MeshBasicMaterial({ color: '#16211d' }));
    hub.position.z = 0.005;
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.005, 6, 28), toon(BRASS));
    bezel.position.z = 0.003;
    gauge.add(face, bezel, green, red, needle, hub);
    group.add(gauge);
    const load = (n) => n / Math.max(view.start ?? n, n, 1);
    let needleAng = -60 + 120 * load(heat.n);
    let needleKick = 0;

    function targetPos(p) {
      return view.holes[at[p]];
    }

    function positions() {
      for (let p = 0; p < at.length; p++) plugs[p].pos = { ...targetPos(p) };
      for (const A of anims) {
        const k = Math.max(0, Math.min(1, (clock - A.t0) / A.dur));
        const e = ease.inOutQuad(k);
        const to = targetPos(A.p);
        const dx = to.x - A.from.x;
        const dy = to.y - A.from.y;
        const len = Math.hypot(dx, dy) || 1;
        const arc = Math.sin(e * Math.PI) * Math.min(60, len * 0.25) * A.sign;
        plugs[A.p].pos = { x: A.from.x + dx * e + (-dy / len) * arc, y: A.from.y + dy * e + (dx / len) * arc };
        plugs[A.p].bulge = Math.sin(e * Math.PI) * 0.06;
        if (k >= 1) {
          plugs[A.p].bulge = 0;
          plugs[A.p].out = -0.006; // seats with a little overshoot
          A.done = true;
        }
      }
      const landed = anims.length && anims.every((A) => A.done);
      anims = anims.filter((A) => !A.done);
      if (landed) land();
    }

    // Plugs have landed: the board shows the new crossings.
    function land() {
      const before = heat.count;
      const old = new Set(heat.pairs.map(([i, j]) => `${i},${j}`));
      heat = heatOf(view.holes, view.edges, at);
      sagK = safeSag(view.holes, view.edges, at);
      heat.count.forEach((c, i) => {
        if (before[i] > 0 && c === 0) cables[i].flash = 1;
      });
      for (const [i, j] of heat.pairs) if (!old.has(`${i},${j}`)) sparkBorn.set(`${i},${j}`, clock);
      needleKick = 6 * Math.sign(heat.n - before.reduce((a, b) => a + b, 0) / 2 || 0);
    }

    function finishFlights() {
      for (const A of anims) A.t0 = -1e9;
      positions();
    }

    function animate(moves, dur = 220) {
      moves.forEach((m, k) => anims.push({ ...m, t0: clock + k * 40, dur }));
    }

    function plugAt(hit) {
      const pt = hit.local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(FACE_Z + PLUG_LEN)), new THREE.Vector3());
      if (!pt) return -1;
      const bx = pt.x / SCALE + 360;
      const by = 230 - (pt.y - 1.2) / SCALE;
      let best = -1;
      let bd = HIT_R;
      plugs.forEach((P, i) => {
        const d = Math.hypot(P.pos.x - bx, P.pos.y - by);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      return best;
    }

    function setSel(i) {
      sel = i;
    }

    function click(i) {
      if (view.solved) return;
      if (i < 0 || sel === i) return setSel(-1);
      if (sel < 0) return setSel(i);
      const a = sel;
      const b = i;
      setSel(-1);
      if (anims.length) finishFlights();
      animate([
        { p: a, from: { ...view.holes[at[a]] }, sign: 1 },
        { p: b, from: { ...view.holes[at[b]] }, sign: -1 },
      ]);
      [at[a], at[b]] = [at[b], at[a]];
      pending++;
      send({ op: 'swap', a, b });
    }

    function draw(dt) {
      positions();
      const focus = new Set([sel, sel >= 0 ? hover : -1, sel < 0 ? hover : -1].filter((x) => x >= 0));
      const held = sel >= 0;
      plugs.forEach((P, i) => {
        P.outTo = i === sel ? PULL : i === hover && !view.solved ? 0.008 : 0;
        const L = toLocal(P.pos);
        P.g.position.set(L.x, L.y, FACE_Z + P.out + P.bulge);
        P.mat.color.set(i === sel ? '#ffe08a' : BRASS);
        // The solved wave pushes each plug in as it passes.
        if (wave != null && !P.pushed && clock - wave > (P.pos.x / 720) * 400) {
          P.pushed = true;
          P.out = -0.004;
        }
      });
      rings.forEach((m, h) => m.color.set(hover >= 0 && at[hover] === h && !anims.length ? HOVER : RING));
      const kc = 1 - Math.exp(-dt * 12);
      // While plugs fly, the cables lie flat; once they land the sag settles
      // to what's safe for the new board and the crossings lift.
      const flying = anims.length > 0;
      sagShown += ((flying ? Math.min(sagShown, sagK) : sagK) - sagShown) * kc;
      if (!flying) findCrossings();
      cables.forEach((C, i) => {
        const [a, b] = view.edges[i];
        const c = C.curve;
        C.amp += ((flying || wave != null ? 0 : 1) - C.amp) * kc;
        if (C.amp < 0.01 && flying) C.amp = 0;
        c.A = plugs[a].pos;
        c.B = plugs[b].pos;
        c.zA = plugs[a].g.position.z + PLUG_LEN + 0.003;
        c.zB = plugs[b].g.position.z + PLUG_LEN + 0.003;
        c.k = sagShown;
        if (!flying) c.bumps = C.lifts.map((L) => ({ t: L.t, h: L.h * C.amp }));
        else for (const B of c.bumps) B.h *= 1 - kc;
        const key = [c.A.x, c.A.y, c.B.x, c.B.y, c.zA, c.zB, c.k * 1e6, ...c.bumps.flatMap((B) => [B.t, B.h * 1e4])].map((v) => v.toFixed(2)).join(',');
        if (key !== C.key) {
          C.key = key;
          rebuild(C);
        }
        const mine = !focus.size || focus.has(a) || focus.has(b);
        // Solved: a flash runs across the board and every cable is left cold.
        const waved = wave != null && (done || clock - wave > ((plugs[a].pos.x + plugs[b].pos.x) / 2 / 720) * 400);
        if (waved && !C.waved) {
          C.waved = true;
          C.flash = 0.8;
        }
        C.mat.color.copy(OK);
        if (C.flash > 0) {
          C.mat.color.lerp(WHITE, C.flash);
          C.flash = Math.max(0, C.flash - dt / 0.18);
        }
        const opTo = mine || wave != null ? 1 : held ? 0.3 : 0.55;
        C.op += (opTo - C.op) * kc;
        C.mat.opacity = C.op;
        C.inkMat.opacity = C.op;
        C.m.renderOrder = C.ink.renderOrder = mine ? 1 : 0;
      });
      // Sparks: one per crossing; new ones flare and settle.
      let used = 0;
      if (!anims.length && wave == null) {
        for (const { i, j, p } of crossPts) {
          const [a, b] = view.edges[i];
          const [c, d] = view.edges[j];
          let s = sparks[used];
          if (!s) {
            s = new THREE.Sprite(sparkMat);
            s.renderOrder = 10; // after the cables: the sprite writes no depth
            sparks.push(s);
            sparkGroup.add(s);
          }
          used++;
          s.visible = true;
          const isMine = focus.has(a) || focus.has(b) || focus.has(c) || focus.has(d);
          const quiet = focus.size && !isMine;
          s.position.copy(toLocal(p, FACE_Z + PLUG_LEN + 0.03 + LIFT));
          const born = sparkBorn.get(`${i},${j}`);
          const flare = born != null && clock - born < 150 ? 2 - (clock - born) / 150 : 1;
          const flick = 0.85 + 0.15 * Math.sin(clock / 45 + i * 7 + j * 3);
          s.scale.setScalar((quiet ? 0.02 : isMine ? 0.05 : 0.038) * flick * flare); // small enough to see the cables through
          let h = heats[used - 1];
          if (!h) {
            h = { glow: new THREE.Sprite(heatMat), scorch: new THREE.Mesh(scorchGeo, scorchMat) };
            h.glow.renderOrder = 9;
            h.scorch.renderOrder = -1;
            heats.push(h);
            sparkGroup.add(h.glow, h.scorch);
          }
          h.glow.visible = h.scorch.visible = true;
          h.glow.position.copy(toLocal(p, FACE_Z + 0.02 + LIFT));
          h.glow.scale.setScalar((quiet ? 0.05 : 0.085) * (0.8 + 0.2 * Math.sin(clock / 70 + i * 3 + j)) * flare);
          h.scorch.position.copy(toLocal(p, FACE_Z + 0.0008));
          h.scorch.scale.setScalar(0.075);
        }
      }
      for (let k = used; k < sparks.length; k++) sparks[k].visible = false;
      for (let k = used; k < heats.length; k++) heats[k].glow.visible = heats[k].scorch.visible = false;
      // Gauge needle: a damped spring towards the current load.
      const target = wave != null ? -60 : -60 + 120 * load(heat.n);
      needleAng += (target + needleKick - needleAng) * (1 - Math.exp(-dt * 10));
      needleKick *= Math.exp(-dt * 8);
      needle.rotation.z = -needleAng * deg;
    }

    return {
      frame() {
        return { target: [0, 1.18, 0.29], elev: (3 * Math.PI) / 180, w: 0.92, h: 0.7, lever: [0.34, 0.87, FACE_Z], leverRot: [Math.PI / 2, 0, 0] };
      },
      update(v, msg) {
        const restarted = v.restarts > view.restarts;
        view = v;
        if (msg.ack !== undefined || msg.err) pending = Math.max(0, pending - 1);
        if (restarted || msg.err || pending === 0) {
          const changed = v.at.some((h, p) => h !== at[p]);
          if (changed) {
            finishFlights();
            const moves = v.at.map((h, p) => ({ p, from: { ...plugs[p].pos }, sign: p % 2 ? 1 : -1 })).filter(({ p }) => v.at[p] !== at[p]);
            at = v.at.slice();
            animate(moves, 300);
          }
          if (restarted) setSel(-1);
        }
        if (!anims.length) heat = heatOf(view.holes, view.edges, at);
      },
      tick(dt) {
        clock += dt * 1000;
        for (const P of plugs) P.out += (P.outTo - P.out) * (1 - Math.exp(-dt * 20));
        if (wave != null && !done && clock - wave > 450) done = true;
        draw(dt);
      },
      down(hit) {
        click(plugAt(hit));
      },
      move(hit) {
        hover = plugAt(hit);
      },
      leave() {
        hover = -1;
      },
      up(hit, ev) {
        if (ev?.pointerType === 'touch') hover = -1;
      },
      busy() {
        return anims.length > 0 || plugs.some((P) => Math.abs(P.out - P.outTo) > 0.002);
      },
      flourish() {
        setSel(-1);
        hover = -1;
        wave = clock;
      },
      // Leave the solved board on the cabinet instead of swapping in a stock prop.
      settle() {
        sparkGroup.visible = false;
        cables.forEach((C) => {
          C.mat.color.copy(OK);
          C.mat.opacity = C.inkMat.opacity = 1;
        });
        plugs.forEach((P) => P.g.position.setZ(FACE_Z));
        return true;
      },
      cursor() {
        if (view.solved || hover < 0) return 'default';
        return 'pointer';
      },
      destroy() {
        sparkMat.dispose();
        heatMat.dispose();
        scorchMat.dispose();
        scorchGeo.dispose();
      },
    };
  },
};
