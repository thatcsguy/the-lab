// Shard Table panel. Drag shards into the dashed outline; they snap when close
// and upright. On the rotated tier, click a shard (without dragging) to turn it.
// Dragging is local; only drops go to the server, which decides the snap.
import { S, svgPoint, nextId } from './svg.js';

export default {
  mount(el, api) {
    const svg = S('svg', { class: 'pz-svg shards' });
    el.append(svg);
    let view = null;
    let pieces = []; // { g, i, x, y, rot, lock, dragging }
    let uid = nextId('sh');
    let layer = null;

    function build() {
      const { w: W, h: H } = view.board;
      const T = view.target;
      const shapeD = 'M' + view.shape.map((p) => p.join(' ')).join(' L') + ' Z';
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const defs = S('defs', {}, S('clipPath', { id: uid, clipPathUnits: 'userSpaceOnUse' }, S('path', { d: shapeD })));
      svg.replaceChildren(
        defs,
        S('rect', { x: 3, y: 3, width: W - 6, height: H - 6, rx: 16, fill: '#1b2a25', stroke: '#16211d', 'stroke-width': 6 }),
        // Light-table glow under the outline.
        S('rect', { x: T.x - 20, y: T.y - 40, width: 240, height: 320, rx: 18, fill: '#d9f4ff', opacity: 0.08 }),
        S('path', { d: shapeD, transform: `translate(${T.x} ${T.y})`, fill: '#ffffff0a', stroke: '#9fd0e6', 'stroke-width': 3, 'stroke-dasharray': '10 8', class: 'outline' }),
        S('text', { x: T.x + 100, y: T.y - 18, 'text-anchor': 'middle', class: 'pz-svg-label', text: 'reassemble here' }),
        S('line', { x1: 280, y1: 20, x2: 280, y2: H - 20, stroke: '#ffffff10', 'stroke-width': 3, 'stroke-dasharray': '4 10' }),
      );
      layer = S('g');
      svg.append(layer);
      // Graduation marks are part of the glass, clipped to the shape.
      const grads = [];
      for (let y = 120; y <= 230; y += 22) {
        grads.push(S('line', { x1: 30, x2: 70, y1: y, y2: y, stroke: '#e6f0ea', 'stroke-width': 2, opacity: 0.75 }));
        grads.push(S('text', { x: 76, y: y + 5, 'font-size': 12, 'font-weight': 700, fill: '#e6f0ea', opacity: 0.75, text: String((250 - y) * 2) }));
      }
      pieces = view.pieces.map((p, i) => {
        const pd = 'M' + p.poly.map((q) => q.join(' ')).join(' L') + ' Z';
        const cid = `${uid}c${i}`;
        defs.append(S('clipPath', { id: cid, clipPathUnits: 'userSpaceOnUse' }, S('path', { d: pd })));
        const inner = S(
          'g',
          { 'clip-path': `url(#${cid})` },
          S(
            'g',
            { 'clip-path': `url(#${uid})` },
            S('path', { d: pd, fill: '#9fdcff66' }),
            S('path', { d: 'M150 30 L170 30 L120 250 L100 250 Z', fill: '#ffffff22' }),
            grads.map((g) => g.cloneNode(true)),
            S('path', { d: shapeD, fill: 'none', stroke: '#e8f9ff', 'stroke-width': 7 }),
            S('path', { d: pd, fill: 'none', stroke: '#e8f9ff', 'stroke-width': 2.5, opacity: 0.9 }),
          ),
        );
        const g = S('g', { class: 'shard' }, inner);
        layer.append(g);
        const piece = { g, i, cx: p.cx, cy: p.cy, x: 0, y: 0, rot: 0, lock: false, dragging: false };
        g.addEventListener('pointerdown', (e) => grab(e, piece));
        return piece;
      });
    }

    function place(p) {
      p.g.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${p.rot} ${p.cx} ${p.cy})`);
      p.g.classList.toggle('locked', p.lock);
    }

    function grab(e, p) {
      if (view.solved || p.lock) return;
      e.preventDefault();
      layer.append(p.g);
      p.g.setPointerCapture(e.pointerId);
      p.dragging = true;
      p.g.classList.add('drag');
      const s = svgPoint(svg, e);
      const o = { x: p.x, y: p.y };
      let moved = 0;
      const mv = (ev) => {
        const q = svgPoint(svg, ev);
        moved = Math.max(moved, Math.hypot(q.x - s.x, q.y - s.y));
        p.x = o.x + q.x - s.x;
        p.y = o.y + q.y - s.y;
        place(p);
      };
      const up = () => {
        p.g.removeEventListener('pointermove', mv);
        p.g.removeEventListener('pointerup', up);
        p.g.removeEventListener('pointercancel', up);
        p.dragging = false;
        p.g.classList.remove('drag');
        if (moved < 4) {
          if (!view.rotate) return;
          p.rot = (p.rot + 90) % 360;
          place(p);
        }
        api.send({ op: 'drop', i: p.i, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, rot: p.rot });
      };
      p.g.addEventListener('pointermove', mv);
      p.g.addEventListener('pointerup', up);
      p.g.addEventListener('pointercancel', up);
    }

    function sync(msg) {
      view.pos.forEach((q, i) => {
        const p = pieces[i];
        if (!p || p.dragging) return;
        const wasLocked = p.lock;
        Object.assign(p, { x: q.x, y: q.y, rot: q.rot, lock: q.lock });
        place(p);
        if (q.lock && !wasLocked && msg) {
          layer.prepend(p.g);
          p.g.classList.remove('flash');
          void p.g.getBBox();
          p.g.classList.add('flash');
        } else if (q.lock) layer.prepend(p.g);
      });
      const n = view.pos.filter((q) => q.lock).length;
      api.info(view.solved ? 'Good as new!' : `${n} of ${view.pos.length} shards placed`);
      api.canRestart(!view.solved && view.moves > 0);
    }

    api.hint('Drag the shards into the dashed outline. They click into place when they’re close.');

    return {
      update(v, msg) {
        const first = !view || msg.open;
        view = v;
        if (first) {
          uid = nextId('sh');
          build();
          if (v.rotate) api.hint('Drag the shards into the outline. Click a shard without dragging to turn it 90°. They only fit the right way up.');
        }
        sync(first ? null : msg);
      },
      destroy() {},
    };
  },
};
