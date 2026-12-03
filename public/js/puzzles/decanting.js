// Decanting Rack, in the world. Click a vial to lift it, click another to pour:
// the vial is carried over, tips, and a stream of its top colour runs into the
// target while the levels change. Colours only; unknown layers are murky.
// No undo: the lever restarts the rack (anything seen stays seen).
import * as THREE from 'three';
import { PALETTE } from '/shared/puzzles/palette.js';
import { canPourView } from '/shared/puzzles/decanting.js';
import { Kit } from '../geom.js';
import { Tweens, ease, clamp01, lerp, solid, glassMaterial, inked, toon, stretch, unitCylinder } from './kit3d.js';

const PITCH = 0.13;
const BOARD_Y = 1.0; // top of the rack's base board
const R_GLASS = 0.045;
const R_LIQ = 0.038;
const TUBE = 0.3; // straight part of the tube
const LAYER_H = 0.07;
const RIM_Y = BOARD_Y + TUBE + R_GLASS; // vial origin is the centre of its rim
const LIFT = 0.06;
const CARRY_Y = 0.16; // above the rims while carrying
const CARRY_Z = 0.1; // in front of the other vials
const MURK = new THREE.Color('#27302c');
const WHITE = new THREE.Color('#ffffff');
const COLORS = PALETTE.map((p) => new THREE.Color(p.hex));

// Pour timeline (ms).
const T_CARRY = 220;
const T_TILT = 150;
const T_START = 60;
const T_LAYER = 200;
const T_STOP = 60;
const T_UNTILT = 120;
const T_RETURN = 260;

const colorOf = (c) => (c < 0 ? MURK : COLORS[c]);
const isComplete = (cols, cap) => cols.length === cap && cols[0] >= 0 && cols.every((c) => c === cols[0]);

function rackGeometry(w) {
  const WOOD = '#9a6a3f';
  const WOOD_DARK = '#6e4a2b';
  return new Kit()
    .box(w, 0.05, 0.22, WOOD, { y: BOARD_Y - 0.05 })
    .box(w, 0.32, 0.03, WOOD_DARK, { y: BOARD_Y, z: -0.08 })
    .box(0.035, 0.36, 0.22, WOOD_DARK, { x: -w / 2, y: BOARD_Y - 0.05 })
    .box(0.035, 0.36, 0.22, WOOD_DARK, { x: w / 2, y: BOARD_Y - 0.05 })
    .box(w, 0.018, 0.016, WOOD, { y: BOARD_Y, z: 0.075 })
    .build();
}

export default {
  mount({ group, view: v0, send }) {
    const n = v0.vials.length;
    const cap = v0.cap;
    const rackW = (n - 1) * PITCH + 0.2;
    const slotX = (i) => (i - (n - 1) / 2) * PITCH;
    const tweens = new Tweens();
    const glass = glassMaterial();
    const rimMat = toon('#dff6ff');
    const shine = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false });

    group.add(solid(rackGeometry(rackW)));

    // Shared geometries for this rack.
    const tubeGeo = new THREE.CylinderGeometry(R_GLASS, R_GLASS, TUBE, 18, 1, true).translate(0, -TUBE / 2, 0);
    const bowlGeo = new THREE.SphereGeometry(R_GLASS, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -TUBE, 0);
    const rimGeo = new THREE.TorusGeometry(R_GLASS + 0.002, 0.006, 6, 20).rotateX(Math.PI / 2);
    const shineGeo = new THREE.PlaneGeometry(0.008, TUBE * 0.8).translate(0, -TUBE * 0.5, 0);
    const layerGeo = new THREE.CylinderGeometry(R_LIQ, R_LIQ, LAYER_H, 16).translate(0, LAYER_H / 2, 0);
    const discGeo = new THREE.CylinderGeometry(R_LIQ + 0.0006, R_LIQ + 0.0006, 0.003, 16);
    const capGeo = new THREE.SphereGeometry(R_LIQ, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const corkGeo = new THREE.CylinderGeometry(0.047, 0.037, 0.045, 12).translate(0, 0.005, 0);

    const vials = [];
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      g.position.set(slotX(i), RIM_Y, 0);
      const layers = [];
      for (let k = 0; k < cap; k++) {
        const lg = new THREE.Group();
        lg.position.y = -TUBE + k * LAYER_H;
        const mat = new THREE.MeshBasicMaterial({ color: MURK.clone() });
        const discMat = new THREE.MeshBasicMaterial({ color: MURK.clone() });
        const body = new THREE.Mesh(layerGeo, mat);
        const disc = new THREE.Mesh(discGeo, discMat);
        disc.position.y = LAYER_H;
        lg.add(body, disc);
        g.add(lg);
        layers.push({ g: lg, mat, discMat, disc, want: MURK.clone(), shown: false });
      }
      const bottom = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({ color: MURK.clone() }));
      bottom.position.y = -TUBE;
      g.add(bottom);
      const tube = new THREE.Mesh(tubeGeo, glass);
      const bowl = new THREE.Mesh(bowlGeo, glass);
      tube.renderOrder = bowl.renderOrder = 2;
      const rim = inked(new THREE.Mesh(rimGeo, rimMat));
      const hl = new THREE.Mesh(shineGeo, shine);
      hl.position.set(R_GLASS * 0.55, 0, R_GLASS * 0.8);
      hl.renderOrder = 3;
      const cork = inked(new THREE.Mesh(corkGeo, toon('#c79a64')));
      cork.visible = false;
      g.add(tube, bowl, rim, hl, cork);
      group.add(g);
      vials.push({ g, layers, bottom, cork, corked: false, lift: 0, liftTo: 0, shake: -1, flash: 0, pose: null });
    }

    // The stream of liquid during a pour.
    const streamMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const stream = new THREE.Mesh(unitCylinder, streamMat);
    stream.visible = false;
    group.add(stream);
    // Ripple on the target's surface.
    const ripple = new THREE.Mesh(new THREE.RingGeometry(0.6, 1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false }));
    ripple.visible = false;
    group.add(ripple);

    let view = v0;
    let disp = view.vials.map((x) => ({ cols: x.slice(), fill: x.map(() => 1) }));
    let sel = -1;
    let pours = []; // active pour animations
    let hover = -1;

    const level = (d) => d.fill.reduce((a, f) => a + f, 0);

    function setDisplay(vs) {
      disp = vs.map((x) => ({ cols: x.slice(), fill: x.map(() => 1) }));
    }

    function render(dt) {
      const kc = 1 - Math.exp(-dt * 14);
      vials.forEach((V, i) => {
        const d = disp[i];
        V.layers.forEach((L, k) => {
          const present = k < d.cols.length && d.fill[k] > 0.001;
          L.g.visible = present;
          if (!present) {
            L.shown = false;
            return;
          }
          const c = d.cols[k];
          L.want.copy(colorOf(c));
          if (!L.shown) L.mat.color.copy(L.want);
          else L.mat.color.lerp(L.want, kc);
          L.shown = true;
          L.g.scale.y = d.fill[k];
          const top = k === d.cols.length - 1 || d.fill[k + 1] <= 0.001;
          // Dividers between pours; a column of unknown stuff reads as one.
          L.disc.visible = !(c < 0 && !top && d.cols[k + 1] < 0);
          L.discMat.color.copy(L.mat.color).multiplyScalar(top ? 1.18 : 0.72);
          if (V.flash > 0) {
            L.mat.color.lerp(WHITE, V.flash);
            L.discMat.color.lerp(WHITE, V.flash);
          }
        });
        V.bottom.visible = d.cols.length > 0 && d.fill[0] > 0.02;
        if (V.bottom.visible) V.bottom.material.color.copy(V.layers[0].mat.color);
        // Corks drop into finished vials.
        const done = isComplete(d.cols, cap) && d.fill.every((f) => f >= 1) && !pours.some((p) => p.from === i);
        if (done && !V.corked) {
          V.corked = true;
          V.cork.visible = true;
          tweens.add(140, (k) => (V.cork.position.y = lerp(0.09, 0, k)), null, ease.outBack);
        } else if (!done && V.corked) {
          V.corked = false;
          V.cork.visible = false;
        }
      });
    }

    function restPose(i) {
      const V = vials[i];
      return { x: slotX(i), y: RIM_Y + V.lift, z: 0, rz: 0 };
    }

    // ---- Pours -------------------------------------------------------------
    function startPour(from, to) {
      const V = vials[from];
      const p = {
        from,
        to,
        t: 0,
        k: null,
        col: null,
        dir: Math.sign(slotX(to) - slotX(from)),
        start: { ...restPose(from) },
        prev: view.vials.map((x) => x.slice()),
        fill0: disp[from].cols.length,
        transferStarted: false,
        transferDone: false,
      };
      V.liftTo = 0;
      pours.push(p);
    }

    function pourEnd(p) {
      const T4 = p.k ? T_LAYER * p.k : 0;
      const s = p.k ? [T_START, T4, T_STOP] : [0, 0, 0];
      const marks = [T_CARRY, T_TILT, ...s, T_UNTILT, T_RETURN];
      const acc = [];
      marks.reduce((a, m) => (acc.push(a + m), a + m), 0);
      return acc; // cumulative ends of phases 1..7
    }

    function tickPour(p, dtMs) {
      const V = vials[p.from];
      const tx = slotX(p.to);
      const carry = { x: tx - p.dir * 0.05, y: RIM_Y + CARRY_Y, z: CARRY_Z };
      const theta = (rem) => ((100 - 12 * rem) * Math.PI) / 180;
      // Hold at full tilt until the server says how much moved.
      const holdAt = T_CARRY + T_TILT;
      p.t += dtMs;
      if (p.k == null && p.t > holdAt) p.t = holdAt;
      const E = pourEnd(p);
      const t = p.t;
      let pose;
      let streamOn = false;
      let sTop = 1;
      let sBot = 1; // 0..1 along lip -> surface for the stream's ends
      // Out in front of the rack first, then across, so it never passes through a neighbour.
      const part = (k, a, b) => clamp01((k - a) / (b - a));
      if (t <= E[0]) {
        const k = t / T_CARRY;
        pose = {
          x: lerp(p.start.x, carry.x, ease.inOutCubic(part(k, 0.25, 1))),
          y: lerp(p.start.y, carry.y, ease.outCubic(part(k, 0, 0.6))),
          z: lerp(p.start.z, carry.z, ease.outCubic(part(k, 0, 0.35))),
          rz: 0,
        };
      } else if (t <= E[1]) {
        const k = ease.inOutQuad((t - E[0]) / T_TILT);
        pose = { ...carry, rz: -p.dir * theta(p.fill0) * k };
      } else if (t <= E[4]) {
        // Stream on: start, transfer, stop.
        let rem = p.fill0;
        if (p.k) {
          if (!p.transferStarted) beginTransfer(p);
          if (t > E[2]) {
            const u = clamp01((t - E[2]) / (E[3] - E[2]));
            transfer(p, u);
            rem = p.fill0 - u * p.k;
          }
          if (t >= E[3] && !p.transferDone) endTransfer(p);
          if (p.transferDone) rem = p.fill0 - p.k;
          streamOn = true;
          sTop = 0;
          sBot = t < E[2] ? (t - E[1]) / T_START : 1;
          if (t > E[3]) sTop = clamp01((t - E[3]) / T_STOP);
        }
        pose = { ...carry, rz: -p.dir * theta(rem) };
      } else if (t <= E[5]) {
        const k = ease.inOutQuad((t - E[4]) / T_UNTILT);
        pose = { ...carry, rz: -p.dir * theta(p.fill0 - (p.k ?? 0)) * (1 - k) };
      } else {
        const k = Math.min(1, (t - E[5]) / T_RETURN);
        const r = restPose(p.from);
        pose = {
          x: lerp(carry.x, r.x, ease.inOutCubic(part(k, 0, 0.7))),
          y: lerp(carry.y, r.y, ease.inOutCubic(part(k, 0.3, 1))),
          z: lerp(carry.z, r.z, ease.inOutCubic(part(k, 0.65, 1))),
          rz: 0,
        };
      }
      V.pose = pose;
      if (p === pours.at(-1) || streamOn) {
        stream.visible = streamOn;
        ripple.visible = streamOn && sTop < 1;
        if (streamOn) {
          // The lip that faces the target is the low edge of the tipped mouth.
          const lip = new THREE.Vector3(pose.x + p.dir * R_GLASS * Math.cos(pose.rz), pose.y + Math.sin(pose.rz) * p.dir * R_GLASS, pose.z);
          const surf = new THREE.Vector3(tx, RIM_Y - TUBE - R_LIQ * 0.6 + level(disp[p.to]) * LAYER_H, 0);
          const a = lip.clone().lerp(surf, sTop);
          const b = lip.clone().lerp(surf, sBot);
          stretch(stream, a, b, 0.0085);
          streamMat.color.copy(colorOf(p.col));
          const rk = ((t / 100) % 1);
          ripple.position.copy(surf).y += 0.004;
          ripple.scale.setScalar(0.018 + rk * 0.018);
          ripple.material.color.copy(colorOf(p.col)).lerp(WHITE, 0.5);
          ripple.material.opacity = 0.9 * (1 - rk);
        }
      }
      return t >= E[6];
    }

    function beginTransfer(p) {
      p.transferStarted = true;
      const to = p.prev[p.to];
      disp[p.from] = { cols: p.prev[p.from].slice(), fill: p.prev[p.from].map(() => 1) };
      disp[p.to] = { cols: [...to, ...new Array(p.k).fill(p.col)], fill: [...to.map(() => 1), ...new Array(p.k).fill(0)] };
    }

    function transfer(p, u) {
      const src = disp[p.from];
      const dst = disp[p.to];
      const L = p.prev[p.from].length;
      const T = p.prev[p.to].length;
      for (let j = 0; j < p.k; j++) {
        const f = clamp01(u * p.k - j);
        src.fill[L - 1 - j] = 1 - f;
        dst.fill[T + j] = f;
      }
    }

    function endTransfer(p) {
      p.transferDone = true;
      setDisplay(view.vials);
    }

    function finishPour(p) {
      if (p.k == null) return; // can't skip ahead before the reply
      if (!p.transferDone) {
        if (!p.transferStarted && p.k) beginTransfer(p);
        endTransfer(p);
      }
      vials[p.from].pose = null;
      pours = pours.filter((q) => q !== p);
      if (!pours.length) stream.visible = ripple.visible = false;
    }

    // Input is free once every pour has stopped streaming.
    const locked = () => pours.some((p) => p.k == null || p.t < pourEnd(p)[4]);

    function slotAt(hit) {
      const pt = hit.local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
      if (!pt) return -1;
      const i = Math.round(pt.x / PITCH + (n - 1) / 2);
      if (i < 0 || i >= n || Math.abs(pt.x - slotX(i)) > PITCH / 2) return -1;
      if (pt.y < BOARD_Y - 0.06 || pt.y > RIM_Y + LIFT + 0.08) return -1;
      return i;
    }

    function select(i) {
      if (sel >= 0) vials[sel].liftTo = 0;
      sel = i;
      if (i >= 0) {
        // A vial still on its way back is put straight down first.
        for (const p of pours.filter((q) => q.from === i)) finishPour(p);
        vials[i].liftTo = LIFT;
      }
    }

    function click(i) {
      if (view.solved || locked()) return;
      if (i < 0) return select(-1);
      if (sel < 0) {
        if (view.vials[i].length) select(i);
        return;
      }
      if (sel === i) return select(-1);
      const from = sel;
      if (!canPourView(view.vials, cap, from, i)) {
        vials[from].shake = 0;
        select(-1);
        return;
      }
      for (const p of pours.filter((q) => q.from === i || q.to === i || q.to === from)) finishPour(p);
      sel = -1;
      startPour(from, i);
      send({ op: 'pour', from, to: i });
    }

    const api = {
      frame() {
        return { target: [0, 1.24, 0], elev: (18 * Math.PI) / 180, w: rackW + 0.45, h: 0.84, lever: [rackW / 2 + 0.085, 0.95, 0.06] };
      },
      update(v, msg) {
        const prev = view;
        view = v;
        if (msg.ack) {
          const p = pours.find((q) => q.k == null);
          if (p) {
            if (msg.err) {
              p.k = 0;
              setDisplay(v.vials);
            } else {
              p.k = Math.max(0, p.prev[p.from].length - v.vials[p.from].length);
              p.col = v.vials[p.to].at(-1);
            }
            return;
          }
        }
        if (v.restarts > prev.restarts || msg.err) {
          for (const p of pours.slice()) finishPour(p);
          pours = [];
          select(-1);
          setDisplay(v.vials);
          // Refill from the bottom, vial by vial.
          const total = 250 + 40 * (n - 1);
          tweens.add(total, (k) =>
            disp.forEach((d, i) => {
              const local = clamp01((k * total - 40 * i) / 250);
              d.fill.forEach((_, j) => (d.fill[j] = clamp01(local * d.fill.length - j)));
            }),
          );
        }
      },
      tick(dt, now) {
        tweens.tick(dt);
        for (const p of pours.slice()) if (tickPour(p, dt * 1000)) finishPour(p);
        vials.forEach((V, i) => {
          V.lift += (V.liftTo - V.lift) * (1 - Math.exp(-dt * 22));
          const pose = V.pose ?? restPose(i);
          let rz = pose.rz;
          if (V.shake >= 0) {
            V.shake += dt * 1000;
            rz += Math.sin((V.shake / 120) * Math.PI * 2) * 0.12 * (1 - V.shake / 240);
            if (V.shake >= 240) V.shake = -1;
          }
          V.g.position.set(pose.x, pose.y, pose.z);
          V.g.rotation.z = rz;
        });
        render(dt);
      },
      down(hit) {
        click(slotAt(hit));
      },
      move(hit) {
        hover = slotAt(hit);
      },
      up() {},
      busy() {
        return pours.length > 0 || tweens.busy;
      },
      flourish() {
        vials.forEach((V, i) => {
          tweens.add(300, (k) => (V.flash = Math.sin(k * Math.PI) * 0.7), null, ease.linear, i * 60);
        });
      },
      cursor() {
        if (view.solved) return 'default';
        if (hover < 0) return 'default';
        if (sel >= 0) return 'pointer';
        return view.vials[hover]?.length ? 'grab' : 'default';
      },
      destroy() {
        for (const g of [tubeGeo, bowlGeo, rimGeo, shineGeo, layerGeo, discGeo, capGeo, corkGeo]) g.dispose();
      },
    };
    return api;
  },
};
