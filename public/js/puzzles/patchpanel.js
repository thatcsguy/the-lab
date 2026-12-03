// Patch Panel, in the world. Plugs sit in sockets on the cabinet's pegboard,
// joined by taut cables. Click a plug to pull it out, click another to swap
// them. Crossing cables burn red and spark; the board is clean when none cross.
// Swaps show at once and are confirmed by the server.
import * as THREE from 'three';
import { segmentsCross } from '/shared/puzzles/patchpanel.js';
import { patchCabinetKit } from '../props.js';
import { ease, solid, inked, toon, stretch, unitCylinder } from './kit3d.js';

const SCALE = 1 / 900; // metres per board unit
const FACE_Z = 0.297; // 2 mm proud of the pegboard
const PLUG_LEN = 0.035;
const PULL = 0.05;
const HIT_R = 40; // board units (~4.5 cm)
const OK = new THREE.Color('#d8d2c0');
const WARM = new THREE.Color('#ffb02e'); // exactly one crossing
const BAD = new THREE.Color('#ff4d5e'); // two or more
const WHITE = new THREE.Color('#ffffff');
const CABLE_R = 0.007;
const GOOD = new THREE.Color('#5fd35f');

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

function intersection(a, b, c, d) {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (!den) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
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
    let done = false; // the green wave has finished
    let clock = 0; // ms, advanced by tick (so dev slow motion works)
    const sparkBorn = new Map(); // "i,j" -> clock when that crossing appeared
    const toLocal = (b, z = FACE_Z) => new THREE.Vector3((b.x - 360) * SCALE, 1.2 + (230 - b.y) * SCALE, z);

    if (!cabinetGeo) {
      cabinetGeo = patchCabinetKit().build();
      cabinetGeo.userData.shared = true;
    }
    group.add(solid(cabinetGeo));

    // Sockets, each with its own ring so hover can light it.
    const socketGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.008, 18).rotateX(Math.PI / 2);
    const ringGeo = new THREE.TorusGeometry(0.027, 0.004, 6, 20);
    const socketMat = toon('#2a211a');
    const rings = view.holes.map((h) => {
      const s = new THREE.Mesh(socketGeo, socketMat);
      s.position.copy(toLocal(h, FACE_Z - 0.002));
      const mat = toon('#8d99a6');
      const r = new THREE.Mesh(ringGeo, mat);
      r.position.copy(toLocal(h, FACE_Z + 0.002));
      group.add(s, r);
      return mat;
    });

    // Plugs: a cream body with a dark terminal post the cables clip onto.
    const bodyGeo = new THREE.CylinderGeometry(0.021, 0.021, PLUG_LEN, 16).rotateX(Math.PI / 2).translate(0, 0, PLUG_LEN / 2);
    const postGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.024, 12).rotateX(Math.PI / 2);
    const postMat = toon('#16211d');
    const plugs = at.map(() => {
      const g = new THREE.Group();
      const mat = toon('#f4efe2');
      const body = inked(new THREE.Mesh(bodyGeo, mat));
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.z = PLUG_LEN + 0.011;
      g.add(body, post);
      group.add(g);
      return { g, mat, pos: { x: 0, y: 0 }, out: 0, outTo: 0, bulge: 0, pushed: false };
    });

    // Cables: straight and taut, with an ink shell like everything else in the room.
    const cables = view.edges.map((e, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: OK.clone(), transparent: true });
      const inkMat = new THREE.MeshBasicMaterial({ color: '#1a1420', side: THREE.BackSide, transparent: true });
      const m = new THREE.Mesh(unitCylinder, mat);
      const ink = new THREE.Mesh(unitCylinder, inkMat);
      group.add(ink, m);
      return { m, ink, mat, inkMat, z: PLUG_LEN + 0.003 + (i % 3) * 0.006, op: 1, flash: 0 };
    });

    // Sparks at crossings.
    const sparkMat = new THREE.SpriteMaterial({ map: sparkTexture(), transparent: true, depthWrite: false });
    sparkMat.userData.shared = true; // disposed in destroy(), keeping the cached texture
    const sparks = [];
    const sparkGroup = new THREE.Group();
    group.add(sparkGroup);

    // Load gauge, bottom left: an analog needle, green (clean) on the left, red on the right.
    const gauge = new THREE.Group();
    gauge.position.set(-0.3, 0.895, FACE_Z + 0.004);
    const face = inked(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 28).rotateX(Math.PI / 2), toon('#f4efe2')));
    const deg = Math.PI / 180;
    const green = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8, 135 * deg, 30 * deg), new THREE.MeshBasicMaterial({ color: '#5fd35f' }));
    const red = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8, 15 * deg, 30 * deg), new THREE.MeshBasicMaterial({ color: '#ff4d5e' }));
    green.position.z = red.position.z = 0.0035;
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.036, 0.002).translate(0, 0.016, 0), new THREE.MeshBasicMaterial({ color: '#16211d' }));
    needle.position.z = 0.0045;
    const hub = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), new THREE.MeshBasicMaterial({ color: '#16211d' }));
    hub.position.z = 0.005;
    gauge.add(face, green, red, needle, hub);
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
        P.mat.color.set(i === sel ? '#ffd23f' : '#f4efe2');
        // The green wave pushes each plug in as it passes.
        if (wave != null && !P.pushed && clock - wave > (P.pos.x / 720) * 400) {
          P.pushed = true;
          P.out = -0.004;
        }
      });
      rings.forEach((m, h) => m.color.set(hover >= 0 && at[hover] === h && !anims.length ? '#ffd23f' : '#8d99a6'));
      const kc = 1 - Math.exp(-dt * 12);
      cables.forEach((C, i) => {
        const [a, b] = view.edges[i];
        const A = plugs[a].g.position.clone();
        const B = plugs[b].g.position.clone();
        A.z += C.z;
        B.z += C.z;
        stretch(C.m, A, B, CABLE_R);
        stretch(C.ink, A, B, CABLE_R + 0.0025);
        const mine = !focus.size || focus.has(a) || focus.has(b);
        const c = heat.count[i];
        let col = c === 0 ? OK : c === 1 ? WARM : BAD;
        if (wave != null && (done || clock - wave > (((plugs[a].pos.x + plugs[b].pos.x) / 2 / 720) * 400))) col = GOOD;
        C.mat.color.copy(col);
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
        for (const [i, j] of heat.pairs) {
          const [a, b] = view.edges[i];
          const [c, d] = view.edges[j];
          const p = intersection(plugs[a].pos, plugs[b].pos, plugs[c].pos, plugs[d].pos);
          if (!p) continue;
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
          s.position.copy(toLocal(p, FACE_Z + PLUG_LEN + 0.03));
          const born = sparkBorn.get(`${i},${j}`);
          const flare = born != null && clock - born < 150 ? 2 - (clock - born) / 150 : 1;
          const flick = 0.85 + 0.15 * Math.sin(clock / 45 + i * 7 + j * 3);
          s.scale.setScalar((quiet ? 0.03 : isMine ? 0.075 : 0.06) * flick * flare);
        }
      }
      for (let k = used; k < sparks.length; k++) sparks[k].visible = false;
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
          C.mat.color.copy(GOOD);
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
      },
    };
  },
};
