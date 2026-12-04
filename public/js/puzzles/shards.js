// Shard Table, in the world. The broken glassware lies in shards on the light
// table. Drag a shard into the dashed outline; it settles flush and flashes
// when it fits. On the rotated tier a click (or the wheel) turns a shard 90°.
// Dragging is local; only drops go to the server, which decides the snap.
import * as THREE from 'three';
import { SCALE as K, SNAP, pointInPoly } from '/shared/puzzles/shards.js';
import { Tweens, ease, lerp } from './kit3d.js';

const S = 0.00124; // metres per board unit
const TOP = 0.914; // just above the glass
const STEP = 0.0006; // stacking height per shard
const LIFT = 0.012; // kept low so a held shard draws close to where it really is
const PX = 2; // texture pixels per board unit

const toLocal = (bx, by, y = TOP) => new THREE.Vector3((bx - 500) * S, y, (by - 280) * S);

function bbox(poly) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  return { x0: Math.min(...xs) - 4, y0: Math.min(...ys) - 4, x1: Math.max(...xs) + 4, y1: Math.max(...ys) + 4 };
}

const path = (g, poly) => {
  g.beginPath();
  poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
};

// Paint one shard (or the whole vessel when poly is the shape) into a canvas.
function paintGlass(poly, shape, edges = true) {
  const b = bbox(poly);
  const c = document.createElement('canvas');
  c.width = Math.ceil((b.x1 - b.x0) * PX);
  c.height = Math.ceil((b.y1 - b.y0) * PX);
  const g = c.getContext('2d');
  g.scale(PX, PX);
  g.translate(-b.x0, -b.y0);
  g.save();
  path(g, poly);
  g.clip();
  path(g, shape);
  g.clip();
  g.fillStyle = 'rgba(92, 122, 84, 0.78)'; // smoky green bottle glass
  g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  // Diagonal highlight band.
  g.fillStyle = 'rgba(255, 246, 220, 0.22)';
  g.beginPath();
  g.moveTo(150 * K, 30 * K);
  g.lineTo(170 * K, 30 * K);
  g.lineTo(120 * K, 250 * K);
  g.lineTo(100 * K, 250 * K);
  g.closePath();
  g.fill();
  // Dried green residue below a wavy tide line, so top and bottom pieces differ.
  g.save();
  g.beginPath();
  g.moveTo(0, 400 * K);
  for (let x = 0; x <= 200; x += 4) g.lineTo(x * K, (150 + 6 * Math.sin(x / 28)) * K);
  g.lineTo(200 * K, 400 * K);
  g.closePath();
  g.fillStyle = 'rgba(150, 120, 50, 0.4)'; // a dried amber tincture
  g.fill();
  g.restore();
  g.beginPath();
  for (let x = 0; x <= 200; x += 4) g.lineTo(x * K, (150 + 6 * Math.sin(x / 28)) * K);
  g.lineWidth = 2.5;
  g.strokeStyle = 'rgba(200, 160, 80, 0.75)';
  g.stroke();
  // A frosted hazard label (a pictogram, no words).
  g.beginPath();
  g.roundRect(102 * K, 160 * K, 38 * K, 48 * K, 6);
  g.fillStyle = 'rgba(214, 200, 166, 0.8)';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(40, 30, 20, 0.6)';
  g.stroke();
  g.beginPath();
  g.moveTo(121 * K, 168 * K);
  g.lineTo(134 * K, 192 * K);
  g.lineTo(108 * K, 192 * K);
  g.closePath();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(140, 50, 30, 0.95)';
  g.stroke();
  g.beginPath();
  g.arc(121 * K, 186 * K, 2.5, 0, Math.PI * 2);
  g.fillStyle = 'rgba(140, 50, 30, 0.95)';
  g.fill();
  g.fillRect(119.8 * K, 174 * K, 2.4 * K, 8 * K);
  // A few scratches on the right-hand side.
  g.strokeStyle = 'rgba(255, 246, 220, 0.35)';
  g.lineWidth = 1.5;
  for (const [x0, y0, x1, y1] of [
    [150, 60, 178, 92],
    [160, 205, 186, 196],
    [136, 118, 150, 140],
  ]) {
    g.beginPath();
    g.moveTo(x0 * K, y0 * K);
    g.lineTo(x1 * K, y1 * K);
    g.stroke();
  }
  // Graduations.
  g.strokeStyle = 'rgba(232, 222, 196, 0.85)';
  g.fillStyle = 'rgba(232, 222, 196, 0.85)';
  g.lineWidth = 3;
  g.font = '700 17px Georgia, "Times New Roman", serif';
  for (let y = 120; y <= 230; y += 22) {
    g.beginPath();
    g.moveTo(30 * K, y * K);
    g.lineTo(70 * K, y * K);
    g.stroke();
    g.fillText(String((250 - y) * 2), 76 * K, y * K + 6);
  }
  // Rim of the vessel, then the break line of this shard.
  path(g, shape);
  g.lineWidth = 9;
  g.strokeStyle = '#e8eccf';
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = '#2a3226';
  g.stroke();
  if (edges) {
    path(g, poly);
    // A bright broken edge, so each piece reads on the dark slate.
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(236, 240, 214, 0.9)';
    g.stroke();
  }
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, b };
}

// The tray: blackened slate in the pool of a candle lamp, a faint chalk grid.
function paintTable() {
  const c = document.createElement('canvas');
  c.width = 1000;
  c.height = 560;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(470, 250, 30, 500, 280, 620);
  grd.addColorStop(0, '#4a3f33');
  grd.addColorStop(0.45, '#2c2723');
  grd.addColorStop(1, '#121110');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1000, 560);
  // Mottled slate.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '120,110,95'},${0.04 + rnd() * 0.05})`;
    g.beginPath();
    g.ellipse(rnd() * 1000, rnd() * 560, 10 + rnd() * 60, 6 + rnd() * 30, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  for (let x = 0; x <= 1000; x += 40) {
    g.fillStyle = x % 200 === 0 ? 'rgba(220,210,185,0.1)' : 'rgba(220,210,185,0.045)';
    g.fillRect(x, 0, 1.5, 560);
  }
  for (let y = 0; y <= 560; y += 40) {
    g.fillStyle = y % 200 === 0 ? 'rgba(220,210,185,0.1)' : 'rgba(220,210,185,0.045)';
    g.fillRect(0, y, 1000, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// A diagonal white band for the solved sheen.
function paintSheen() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

const hash = (i) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function paintOutline(shape) {
  const b = bbox(shape);
  b.x0 -= 20;
  b.y0 -= 20;
  b.x1 += 20;
  b.y1 += 20;
  const c = document.createElement('canvas');
  c.width = Math.ceil((b.x1 - b.x0) * PX);
  c.height = Math.ceil((b.y1 - b.y0) * PX);
  const g = c.getContext('2d');
  g.scale(PX, PX);
  g.translate(-b.x0, -b.y0);
  path(g, shape);
  g.fillStyle = 'rgba(230, 220, 195, 0.06)';
  g.fill();
  g.setLineDash([12, 9]);
  g.lineWidth = 3.5;
  g.strokeStyle = 'rgba(228, 218, 192, 0.8)'; // chalk
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, b };
}

// A flat quad in the xz plane covering board box b, offset so (ox, oy) is its origin.
function quad(b, ox, oy, mat) {
  const w = (b.x1 - b.x0) * S;
  const h = (b.y1 - b.y0) * S;
  const geo = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
  geo.translate(((b.x0 + b.x1) / 2 - ox) * S, 0, ((b.y0 + b.y1) / 2 - oy) * S);
  return new THREE.Mesh(geo, mat);
}

export default {
  mount({ group, view: v0, send }) {
    let view = v0;
    const T = view.target;
    const tweens = new Tweens();
    const shape = view.shape;

    // The backlit table surface.
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(1000 * S, 560 * S).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: paintTable() }),
    );
    table.position.set(0, TOP - 0.0012, 0);
    group.add(table);

    // The dashed outline of the vessel, offset to where it goes.
    const ol = paintOutline(shape);
    const outlineMat = new THREE.MeshBasicMaterial({ map: ol.tex, transparent: true, depthWrite: false });
    const outlineMesh = quad(ol.b, 0, 0, outlineMat);
    outlineMesh.position.copy(toLocal(T.x, T.y, TOP - 0.0005));
    outlineMesh.renderOrder = 1;
    group.add(outlineMesh);

    const pieces = view.pieces.map((pc, i) => {
      const { tex, b } = paintGlass(pc.poly, shape);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      const mesh = quad(b, pc.cx, pc.cy, mat);
      // White flash on top (additive, so it reads white rather than saturated cyan).
      const flashMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const flashMesh = new THREE.Mesh(mesh.geometry, flashMat);
      flashMesh.position.y = 0.0002;
      mesh.add(flashMesh);
      const shadowMat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false });
      const shadow = new THREE.Mesh(mesh.geometry, shadowMat);
      const pivot = new THREE.Group();
      pivot.add(mesh);
      group.add(pivot, shadow);
      const q = view.pos[i];
      return {
        i, pc, pivot, mesh, mat, flashMat, flashMesh, shadow, shadowMat,
        x: q.x, y: q.y, rot: q.rot, rotVis: q.rot, lock: q.lock,
        lift: 0, liftTo: 0, flash: 0, wob: 0, dragging: false, sent: null, slide: null,
        tilt: q.lock ? 0 : (hash(i) - 0.5) * 14,
      };
    });
    let order = pieces.map((p) => p.i);
    const sortLocked = () => (order = [...order.filter((i) => pieces[i].lock), ...order.filter((i) => !pieces[i].lock)]);
    sortLocked();

    // The whole vessel, faded in over the pieces when it's solved.
    const whole = paintGlass(shape, shape, false);
    const wholeMat = new THREE.MeshBasicMaterial({ map: whole.tex, transparent: true, opacity: 0, depthWrite: false });
    const wholeMesh = quad(whole.b, 0, 0, wholeMat);
    wholeMesh.position.copy(toLocal(T.x, T.y, TOP + 0.0008 + pieces.length * STEP + 0.0004));
    wholeMesh.renderOrder = 200;
    wholeMesh.visible = false;
    const sheenTex = paintSheen();
    const sheenMat = new THREE.MeshBasicMaterial({ map: sheenTex, alphaMap: whole.tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const sheen = new THREE.Mesh(wholeMesh.geometry, sheenMat);
    sheen.position.y = 0.0003;
    sheen.renderOrder = 201;
    wholeMesh.add(sheen);
    group.add(wholeMesh);

    let drag = null; // { P, off, start, moved, turned }
    let hover = -1;
    let wheelAcc = 0;
    let wheelUntil = 0;
    let clock = 0;

    function boardAt(hit) {
      const pt = hit.local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP), new THREE.Vector3());
      if (!pt) return null;
      return { x: pt.x / S + 500, y: pt.z / S + 280 };
    }

    // Topmost loose shard under a board point; thin slivers are easier to
    // pick up because a near miss falls back to the closest centre.
    function pieceAt(b) {
      if (!b) return -1;
      for (let k = order.length - 1; k >= 0; k--) {
        const P = pieces[order[k]];
        if (P.lock) continue;
        const { cx, cy, poly } = P.pc;
        const dx = b.x - (P.x + cx);
        const dy = b.y - (P.y + cy);
        const a = (P.rot * Math.PI) / 180;
        const lx = cx + dx * Math.cos(a) + dy * Math.sin(a);
        const ly = cy - dx * Math.sin(a) + dy * Math.cos(a);
        if (pointInPoly(lx, ly, poly) && pointInPoly(lx, ly, shape)) return P.i;
      }
      let best = -1;
      let bd = 26;
      for (const P of pieces) {
        if (P.lock) continue;
        const d = Math.hypot(b.x - (P.x + P.pc.cx), b.y - (P.y + P.pc.cy));
        if (d < bd) {
          bd = d;
          best = P.i;
        }
      }
      return best;
    }

    function toTop(i) {
      order = [...order.filter((j) => j !== i), i];
      sortLocked();
    }

    function place(P) {
      const { cx, cy } = P.pc;
      const k = order.indexOf(P.i);
      const y = TOP + 0.0008 + k * STEP;
      const up = Math.max(0, P.lift / LIFT);
      P.pivot.position.copy(toLocal(P.x + cx, P.y + cy, y + P.lift));
      P.pivot.rotation.y = (-(P.rotVis + P.wob + P.tilt) * Math.PI) / 180;
      P.pivot.scale.setScalar(1 + 0.03 * Math.min(1, up));
      P.mesh.renderOrder = 10 + k;
      P.flashMesh.renderOrder = 10 + k;
      P.flashMat.opacity = Math.max(0, P.flash) * 0.6;
      P.mat.color.setScalar(1 + (hover === P.i && !P.dragging ? 0.06 : 0));
      // Loose glass lies on the table and throws a soft blue shadow; fused glass sits flush.
      P.shadow.visible = !P.lock && P.pivot.visible;
      if (P.shadow.visible) {
        const off = 2 + Math.min(1, up) * 9;
        P.shadow.position.copy(toLocal(P.x + cx + off, P.y + cy + off, TOP + 0.0004));
        P.shadow.rotation.y = P.pivot.rotation.y;
        P.shadowMat.opacity = 0.12 + 0.14 * Math.min(1, up);
        P.shadow.renderOrder = 9;
      }
    }

    function clampCentre(P) {
      const { cx, cy } = P.pc;
      P.x = Math.max(10, Math.min(990, P.x + cx)) - cx;
      P.y = Math.max(10, Math.min(550, P.y + cy)) - cy;
    }

    function flash(P, delay = 0) {
      tweens.add(300, (k) => (P.flash = Math.sin(k * Math.PI)), null, ease.linear, delay);
    }

    function drop(P) {
      P.sent = { x: Math.round(P.x * 10) / 10, y: Math.round(P.y * 10) / 10, rot: P.rot };
      send({ op: 'drop', i: P.i, ...P.sent });
    }

    function turn(P, dir = 1) {
      P.rot = (((P.rot + 90 * dir) % 360) + 360) % 360;
      P.tilt = 0;
    }

    const nearHome = (P) => Math.abs(P.x - T.x) < SNAP && Math.abs(P.y - T.y) < SNAP;

    function slideTo(P, q, ms, e, done) {
      if (P.slide) tweens.cancel(P.slide);
      const from = { x: P.x, y: P.y };
      P.slide = tweens.add(ms, (k) => ((P.x = lerp(from.x, q.x, k)), (P.y = lerp(from.y, q.y, k))), () => ((P.slide = null), done?.()), e);
    }

    function endDrag() {
      if (!drag) return;
      drag.P.dragging = false;
      drag.P.liftTo = 0;
      drag = null;
    }

    return {
      frame() {
        return { target: [0, 0.9, 0.02], elev: (65 * Math.PI) / 180, w: 1.36, h: 0.7, lever: [0.64, 0.92, 0.4] };
      },
      update(v, msg) {
        const restarted = v.restarts > view.restarts;
        view = v;
        v.pos.forEach((q, i) => {
          const P = pieces[i];
          if (q.lock && !P.lock) {
            // A snap wins even if the shard was grabbed again in the meantime.
            if (P.dragging) endDrag();
            P.lock = true;
            P.rot = q.rot;
            P.tilt = 0;
            P.sent = null;
            slideTo(P, q, 120, ease.outCubic, () => flash(P));
            return;
          }
          if (P.dragging && !restarted) return;
          if (restarted) {
            if (P.dragging) endDrag();
            P.sent = null;
            P.lock = q.lock;
            P.rot = q.rot;
            slideTo(P, q, 300, ease.inOutCubic);
            return;
          }
          // Ignore replies about older drops until the server has caught up with ours.
          if (P.sent) {
            if (q.x === P.sent.x && q.y === P.sent.y && q.rot === P.sent.rot) P.sent = null;
            else return;
          }
          if (P.x !== q.x || P.y !== q.y || P.rot !== q.rot) Object.assign(P, { x: q.x, y: q.y, rot: q.rot, lock: q.lock });
        });
        sortLocked();
      },
      tick(dt) {
        clock += dt * 1000;
        tweens.tick(dt);
        for (const P of pieces) {
          P.lift += (P.liftTo - P.lift) * (1 - Math.exp(-dt * 25));
          // Turn the short way round to the target angle.
          const d = ((((P.rot - P.rotVis) % 360) + 540) % 360) - 180;
          P.rotVis += d * (1 - Math.exp(-dt * 18));
          if (Math.abs(d) < 0.2) P.rotVis = P.rot;
          if (hover === P.i && !P.dragging && !P.lock && !view.solved) P.liftTo = 0.003;
          else if (!P.dragging) P.liftTo = 0;
          place(P);
        }
      },
      down(hit) {
        if (view.solved) return;
        const b = boardAt(hit);
        const i = pieceAt(b);
        if (i < 0) return;
        const P = pieces[i];
        if (P.slide) {
          tweens.cancel(P.slide);
          P.slide = null;
        }
        toTop(i);
        P.dragging = true;
        P.liftTo = LIFT;
        P.tilt = 0;
        drag = { P, off: { x: P.x - b.x, y: P.y - b.y }, start: b, moved: 0, turned: false };
      },
      move(hit) {
        const b = boardAt(hit);
        if (!drag) {
          hover = pieceAt(b);
          return;
        }
        if (!b) return;
        const { P, off, start } = drag;
        drag.moved = Math.max(drag.moved, Math.hypot(b.x - start.x, b.y - start.y));
        P.x = b.x + off.x;
        P.y = b.y + off.y;
        clampCentre(P);
        // Over its home and the right way up: it dips towards the slot.
        P.liftTo = nearHome(P) && P.rot === 0 ? 0.004 : LIFT;
      },
      up() {
        if (!drag) return;
        const { P, moved, turned } = drag;
        endDrag();
        if (moved < 4 && !turned) {
          if (!view.rotate) return; // a plain click on an upright tier does nothing
          turn(P);
        }
        drop(P);
        // In the right place but turned: it rocks and won't sit.
        if (view.rotate && P.rot !== 0 && nearHome(P)) {
          tweens.add(260, (k) => (P.wob = Math.sin(k * Math.PI * 3) * 9 * (1 - k)), () => (P.wob = 0));
        }
      },
      wheel(hit, ev) {
        if (!view.rotate || view.solved) return;
        const P = drag ? drag.P : pieces[pieceAt(boardAt(hit))];
        if (!P || P.lock) return;
        ev.preventDefault?.();
        if (clock < wheelUntil) return;
        wheelAcc += ev.deltaY;
        if (Math.abs(wheelAcc) < 60) return;
        turn(P, Math.sign(wheelAcc));
        wheelAcc = 0;
        wheelUntil = clock + 140;
        if (drag) drag.turned = true;
        else drop(P);
      },
      busy() {
        return tweens.busy || !!drag;
      },
      flourish() {
        hover = -1;
        wholeMesh.visible = true;
        tweens.add(300, (k) => {
          wholeMat.opacity = k;
          outlineMat.opacity = 1 - k;
        }, null, ease.inOutQuad);
        tweens.add(250, (k) => pieces.forEach((P) => (P.mat.opacity = 1 - k)), () => pieces.forEach((P) => (P.pivot.visible = false)), ease.linear, 100);
        tweens.add(500, (k) => {
          sheenMat.opacity = Math.sin(k * Math.PI);
          sheenTex.offset.x = 0.6 - k * 1.2;
        }, null, ease.inOutQuad, 350);
      },
      cursor() {
        if (drag) return 'grabbing';
        return hover >= 0 && !view.solved ? 'grab' : 'default';
      },
      destroy() {},
    };
  },
};
