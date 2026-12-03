// Patch Panel, in the world. Plugs sit in sockets on the cabinet's pegboard,
// joined by taut cables. Click a plug to pull it out, click another to swap
// them. Crossing cables burn red and spark; the board is clean when none cross.
// Swaps show at once and are confirmed by the server.
import * as THREE from 'three';
import { crossings } from '/shared/puzzles/patchpanel.js';
import { patchCabinetKit } from '../props.js';
import { Tweens, ease, lerp, solid, inked, toon, stretch, unitCylinder } from './kit3d.js';

const SCALE = 1 / 900; // metres per board unit
const FACE_Z = 0.297; // 2 mm proud of the pegboard
const PLUG_LEN = 0.035;
const PULL = 0.05;
const HIT_R = 40; // board units (~4.5 cm)
const OK = new THREE.Color('#d8d2c0');
const BAD = new THREE.Color('#ff4d5e');
const GOOD = new THREE.Color('#5fd35f');

let cabinetGeo = null;

let sparkTex = null;
function sparkTexture() {
  if (sparkTex) return sparkTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,220,120,0.8)');
  grd.addColorStop(1, 'rgba(255,120,60,0)');
  g.fillStyle = grd;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 ? 9 : 31;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.fill();
  sparkTex = new THREE.CanvasTexture(c);
  sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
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
    let anim = null; // { moves: [{ p, from, sign }], t0, dur }
    let shownBad = new Set(crossings(view.holes, view.edges, at).bad);
    let wave = null; // solved flourish start time
    const tweens = new Tweens();
    let clock = 0; // ms, advanced by tick (so dev slow motion works)
    const toLocal = (b, z = FACE_Z) => new THREE.Vector3((b.x - 360) * SCALE, 1.2 + (230 - b.y) * SCALE, z);

    if (!cabinetGeo) {
      cabinetGeo = patchCabinetKit().build();
      cabinetGeo.userData.shared = true;
    }
    group.add(solid(cabinetGeo));

    // Sockets.
    const socketGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.008, 18).rotateX(Math.PI / 2);
    const ringGeo = new THREE.TorusGeometry(0.027, 0.004, 6, 20);
    const socketMat = toon('#2a211a');
    const ringMat = toon('#8d99a6');
    for (const h of view.holes) {
      const s = new THREE.Mesh(socketGeo, socketMat);
      s.position.copy(toLocal(h, FACE_Z - 0.002));
      const r = new THREE.Mesh(ringGeo, ringMat);
      r.position.copy(toLocal(h, FACE_Z + 0.002));
      group.add(s, r);
    }

    // Plugs.
    const bodyGeo = new THREE.CylinderGeometry(0.021, 0.021, PLUG_LEN, 16).rotateX(Math.PI / 2).translate(0, 0, PLUG_LEN / 2);
    const dotGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.002, 12).rotateX(Math.PI / 2);
    const dotMat = toon('#16211d');
    const plugs = at.map(() => {
      const g = new THREE.Group();
      const mat = toon('#f4efe2');
      const body = inked(new THREE.Mesh(bodyGeo, mat));
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.z = PLUG_LEN + 0.001;
      g.add(body, dot);
      group.add(g);
      return { g, mat, pos: { x: 0, y: 0 }, out: 0, outTo: 0 };
    });

    // Cables.
    const cables = view.edges.map((e, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: OK.clone(), transparent: true });
      const m = new THREE.Mesh(unitCylinder, mat);
      group.add(m);
      return { m, mat, z: PLUG_LEN + 0.003 + (i % 3) * 0.006 };
    });

    // Sparks at crossings.
    const sparkMat = new THREE.SpriteMaterial({ map: sparkTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    sparkMat.userData.shared = true; // disposed in destroy(), keeping the cached texture
    const sparks = [];
    const sparkGroup = new THREE.Group();
    group.add(sparkGroup);

    // Status lamp, bottom left of the pegboard.
    const lamp = inked(new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), new THREE.MeshBasicMaterial({ color: BAD.clone() })));
    lamp.position.set(-0.34, 0.885, FACE_Z + 0.01);
    group.add(lamp);

    function targetPos(p) {
      return view.holes[at[p]];
    }

    function positions(now) {
      for (let p = 0; p < at.length; p++) plugs[p].pos = { ...targetPos(p) };
      if (!anim) return;
      const k = Math.min(1, (now - anim.t0) / anim.dur);
      const e = ease.inOutQuad(k);
      for (const { p, from, sign } of anim.moves) {
        const to = targetPos(p);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        const arc = Math.sin(e * Math.PI) * Math.min(60, len * 0.25) * sign;
        plugs[p].pos = { x: from.x + dx * e + (-dy / len) * arc, y: from.y + dy * e + (dx / len) * arc };
        plugs[p].bulge = Math.sin(e * Math.PI) * 0.06;
      }
      if (k >= 1) {
        for (const { p } of anim.moves) plugs[p].bulge = 0;
        anim = null;
        shownBad = new Set(crossings(view.holes, view.edges, at).bad);
      }
    }

    function animate(moves, dur = 220) {
      anim = { moves, t0: clock, dur };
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
      if (sel >= 0) plugs[sel].outTo = 0;
      sel = i;
      if (i >= 0) plugs[i].outTo = PULL;
    }

    function click(i) {
      if (view.solved || anim) return;
      if (i < 0 || sel === i) return setSel(-1);
      if (sel < 0) return setSel(i);
      const a = sel;
      const b = i;
      setSel(-1);
      animate([
        { p: a, from: { ...view.holes[at[a]] }, sign: 1 },
        { p: b, from: { ...view.holes[at[b]] }, sign: -1 },
      ]);
      [at[a], at[b]] = [at[b], at[a]];
      pending++;
      send({ op: 'swap', a, b });
    }

    function draw(now) {
      positions(now);
      const focus = sel >= 0 ? sel : hover;
      const solved = view.solved;
      plugs.forEach((P, i) => {
        const L = toLocal(P.pos);
        P.g.position.set(L.x, L.y, FACE_Z + P.out + (P.bulge ?? 0));
        P.mat.color.set(i === sel ? '#ffd23f' : i === hover && !solved ? '#fff8e6' : '#f4efe2');
      });
      cables.forEach((C, i) => {
        const [a, b] = view.edges[i];
        const A = plugs[a].g.position.clone();
        const B = plugs[b].g.position.clone();
        A.z += C.z;
        B.z += C.z;
        stretch(C.m, A, B, 0.006);
        const mine = focus < 0 || a === focus || b === focus;
        let col = shownBad.has(i) ? BAD : OK;
        if (wave != null) {
          const mid = (plugs[a].pos.x + plugs[b].pos.x) / 2;
          if (now - wave > (mid / 720) * 400) col = GOOD;
        } else if (solved) col = GOOD;
        C.mat.color.copy(col);
        C.mat.opacity = mine || solved ? 1 : 0.35;
        C.m.renderOrder = mine ? 1 : 0;
      });
      // Sparks: one per crossing, live ones flicker.
      let used = 0;
      if (!anim && !solved) {
        const E = view.edges;
        for (let i = 0; i < E.length; i++) {
          if (!shownBad.has(i)) continue;
          for (let j = i + 1; j < E.length; j++) {
            if (!shownBad.has(j)) continue;
            const [a, b] = E[i];
            const [c, d] = E[j];
            if (a === c || a === d || b === c || b === d) continue;
            if (!crossings(view.holes, [E[i], E[j]], at).n) continue;
            const p = intersection(plugs[a].pos, plugs[b].pos, plugs[c].pos, plugs[d].pos);
            if (!p) continue;
            let s = sparks[used];
            if (!s) {
              s = new THREE.Sprite(sparkMat);
              sparks.push(s);
              sparkGroup.add(s);
            }
            used++;
            s.visible = true;
            const mine = focus >= 0 && (a === focus || b === focus || c === focus || d === focus);
            const quiet = focus >= 0 && !mine;
            s.position.copy(toLocal(p, FACE_Z + PLUG_LEN + 0.02));
            const flick = 0.75 + 0.25 * Math.sin(now / 40 + i * 7 + j * 3);
            s.scale.setScalar(quiet ? 0.018 : 0.045 * flick * (mine ? 1.25 : 1));
            s.material.rotation = now / 300 + i;
          }
        }
      }
      for (let k = used; k < sparks.length; k++) sparks[k].visible = false;
      const n = crossings(view.holes, view.edges, at).n;
      lamp.material.color.copy(solved || !n ? GOOD : BAD);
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
            const moves = v.at.map((h, p) => ({ p, from: { ...plugs[p].pos }, sign: p % 2 ? 1 : -1 })).filter(({ p }) => v.at[p] !== at[p]);
            at = v.at.slice();
            animate(moves, 300);
          }
          if (restarted) setSel(-1);
        }
        if (!anim) shownBad = new Set(crossings(view.holes, view.edges, at).bad);
      },
      tick(dt) {
        clock += dt * 1000;
        const now = clock;
        tweens.tick(dt);
        for (const P of plugs) P.out += (P.outTo - P.out) * (1 - Math.exp(-dt * 20));
        draw(now);
      },
      down(hit) {
        click(plugAt(hit));
      },
      move(hit) {
        hover = plugAt(hit);
      },
      up() {},
      busy() {
        return !!anim || plugs.some((P) => Math.abs(P.out - P.outTo) > 0.002);
      },
      flourish() {
        setSel(-1);
        hover = -1;
        wave = clock;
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
