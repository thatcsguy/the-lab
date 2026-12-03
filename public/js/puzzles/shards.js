// Shard Table, in the world. The broken glassware lies in shards on the light
// table. Drag a shard into the dashed outline; it settles flush and flashes
// when it fits. On the rotated tier a click (or the wheel) turns a shard 90°.
// Dragging is local; only drops go to the server, which decides the snap.
import * as THREE from 'three';
import { SCALE as K, pointInPoly } from '/shared/puzzles/shards.js';
import { Tweens, ease, lerp } from './kit3d.js';

const S = 0.00124; // metres per board unit
const TOP = 0.914; // just above the glass
const STEP = 0.0006; // stacking height per shard
const LIFT = 0.03;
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
  g.fillStyle = 'rgba(120, 186, 212, 0.62)';
  g.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  // Diagonal highlight band.
  g.fillStyle = 'rgba(255, 255, 255, 0.45)';
  g.beginPath();
  g.moveTo(150 * K, 30 * K);
  g.lineTo(170 * K, 30 * K);
  g.lineTo(120 * K, 250 * K);
  g.lineTo(100 * K, 250 * K);
  g.closePath();
  g.fill();
  // Graduations.
  g.strokeStyle = 'rgba(20, 60, 74, 0.85)';
  g.fillStyle = 'rgba(20, 60, 74, 0.85)';
  g.lineWidth = 3;
  g.font = '800 17px ui-rounded, "Nunito", system-ui, sans-serif';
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
  g.strokeStyle = '#eafcff';
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = '#2b6273';
  g.stroke();
  if (edges) {
    path(g, poly);
    g.lineWidth = 3;
    g.strokeStyle = '#1f4b59';
    g.stroke();
  }
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, b };
}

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
  g.fillStyle = 'rgba(40, 90, 110, 0.13)';
  g.fill();
  g.setLineDash([12, 9]);
  g.lineWidth = 3.5;
  g.strokeStyle = 'rgba(30, 75, 92, 0.85)';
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

    // The dashed outline of the vessel, offset to where it goes.
    const ol = paintOutline(shape);
    const outlineMesh = quad(ol.b, 0, 0, new THREE.MeshBasicMaterial({ map: ol.tex, transparent: true, depthWrite: false }));
    outlineMesh.position.copy(toLocal(T.x, T.y, TOP - 0.0005));
    group.add(outlineMesh);

    const pieces = view.pieces.map((pc, i) => {
      const { tex, b } = paintGlass(pc.poly, shape);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      const mesh = quad(b, pc.cx, pc.cy, mat);
      const shadowMat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false });
      const shadow = quad(b, pc.cx, pc.cy, shadowMat);
      shadow.geometry.dispose();
      shadow.geometry = mesh.geometry;
      shadow.visible = false;
      const pivot = new THREE.Group();
      pivot.add(mesh);
      group.add(pivot, shadow);
      const q = view.pos[i];
      return { i, pc, pivot, mesh, mat, shadow, x: q.x, y: q.y, rot: q.rot, rotVis: q.rot, lock: q.lock, lift: 0, liftTo: 0, flash: 0, dragging: false };
    });
    let order = pieces.map((p) => p.i);
    const sortLocked = () => (order = [...order.filter((i) => pieces[i].lock), ...order.filter((i) => !pieces[i].lock)]);
    sortLocked();

    let drag = null; // { p, off, start, moved }
    let hover = -1;

    function boardAt(hit) {
      const pt = hit.local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP), new THREE.Vector3());
      if (!pt) return null;
      return { x: pt.x / S + 500, y: pt.z / S + 280 };
    }

    // Topmost loose shard under a board point.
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
      return -1;
    }

    function toTop(i) {
      order = [...order.filter((j) => j !== i), i];
      sortLocked();
    }

    function place(P) {
      const { cx, cy } = P.pc;
      const k = order.indexOf(P.i);
      const y = TOP + 0.0008 + k * STEP;
      P.pivot.position.copy(toLocal(P.x + cx, P.y + cy, y + P.lift));
      P.pivot.rotation.y = (-P.rotVis * Math.PI) / 180;
      P.mesh.renderOrder = 10 + k;
      P.mat.color.setScalar(1 + P.flash);
      P.shadow.visible = P.lift > 0.002;
      if (P.shadow.visible) {
        P.shadow.position.copy(toLocal(P.x + cx + 8, P.y + cy + 8, TOP + 0.0004));
        P.shadow.rotation.y = P.pivot.rotation.y;
        P.shadow.renderOrder = 9;
      }
    }

    function clampCentre(P) {
      const { cx, cy } = P.pc;
      P.x = Math.max(10, Math.min(990, P.x + cx)) - cx;
      P.y = Math.max(10, Math.min(550, P.y + cy)) - cy;
    }

    function flash(P, delay = 0) {
      tweens.add(300, (k) => (P.flash = Math.sin(k * Math.PI) * 1.1), null, ease.linear, delay);
    }

    function drop(P) {
      send({ op: 'drop', i: P.i, x: Math.round(P.x * 10) / 10, y: Math.round(P.y * 10) / 10, rot: P.rot });
    }

    function turn(P) {
      P.rot = (P.rot + 90) % 360;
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
          if (P.dragging) return;
          const wasLocked = P.lock;
          if (q.lock && !wasLocked) {
            // Settles flush into the outline and flashes.
            const from = { x: P.x, y: P.y };
            P.lock = true;
            P.rot = q.rot;
            tweens.add(120, (k) => ((P.x = lerp(from.x, q.x, k)), (P.y = lerp(from.y, q.y, k))), () => flash(P), ease.outCubic);
          } else if (restarted || P.x !== q.x || P.y !== q.y || P.rot !== q.rot) {
            const from = { x: P.x, y: P.y };
            P.lock = q.lock;
            P.rot = q.rot;
            if (restarted) tweens.add(300, (k) => ((P.x = lerp(from.x, q.x, k)), (P.y = lerp(from.y, q.y, k))), null, ease.inOutCubic);
            else Object.assign(P, { x: q.x, y: q.y });
          }
        });
        sortLocked();
      },
      tick(dt) {
        tweens.tick(dt);
        for (const P of pieces) {
          P.lift += (P.liftTo - P.lift) * (1 - Math.exp(-dt * 25));
          // Turn the short way round to the target angle.
          let d = ((P.rot - P.rotVis) % 360 + 540) % 360 - 180;
          P.rotVis += d * (1 - Math.exp(-dt * 18));
          if (Math.abs(d) < 0.2) P.rotVis = P.rot;
          place(P);
        }
      },
      down(hit) {
        if (view.solved) return;
        const b = boardAt(hit);
        const i = pieceAt(b);
        if (i < 0) return;
        const P = pieces[i];
        toTop(i);
        P.dragging = true;
        P.liftTo = LIFT;
        drag = { P, off: { x: P.x - b.x, y: P.y - b.y }, start: b, moved: 0 };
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
      },
      up() {
        if (!drag) return;
        const { P, moved } = drag;
        drag = null;
        P.dragging = false;
        P.liftTo = 0;
        if (moved < 4 && view.rotate) turn(P);
        drop(P);
      },
      wheel(hit, ev) {
        if (!view.rotate || view.solved) return;
        const P = drag ? drag.P : pieces[pieceAt(boardAt(hit))];
        if (!P) return;
        ev.preventDefault?.();
        turn(P);
        if (!drag) drop(P);
      },
      busy() {
        return tweens.busy || !!drag;
      },
      flourish() {
        const xs = pieces.map((P) => P.x + P.pc.cx);
        const min = Math.min(...xs);
        pieces.forEach((P, i) => flash(P, ((xs[i] - min) / 300) * 400));
      },
      cursor() {
        if (drag) return 'grabbing';
        return hover >= 0 && !view.solved ? 'grab' : 'default';
      },
      destroy() {},
    };
  },
};
