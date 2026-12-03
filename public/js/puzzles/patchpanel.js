// Patch Panel panel. Plugs sit in fixed holes; click two plugs to swap them.
// Solved when no cables cross. Swaps are applied instantly on screen and
// confirmed by the server.
import { S } from './svg.js';
import { crossings } from '/shared/puzzles/patchpanel.js';

function intersection(a, b, c, d) {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (!den) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export default {
  mount(el, api) {
    const svg = S('svg', { class: 'pz-svg patch' });
    el.append(svg);
    let view = null;
    let at = null; // local plug -> hole
    let sel = -1;
    let anim = null; // { a, b, from: {a:{x,y}, b:{x,y}}, t0 }
    let raf = 0;
    let pending = 0; // swaps sent but not yet confirmed
    let hover = -1;
    let lastCount = null;
    const plugPos = []; // rendered positions

    api.hint('Click a plug, then another, to swap them. Untangle the panel so no two cables cross.');

    const gBoard = S('g');
    const gCables = S('g');
    const gSparks = S('g');
    const gPlugs = S('g');
    svg.append(gBoard, gCables, gSparks, gPlugs);

    function drawBoard() {
      const { w, h } = view.board;
      svg.setAttribute('viewBox', `-10 -10 ${w + 20} ${h + 20}`);
      gBoard.replaceChildren(S('rect', { x: -6, y: -6, width: w + 12, height: h + 12, rx: 18, fill: '#22302b', stroke: '#16211d', 'stroke-width': 6 }));
      const dots = S('g', { fill: '#33463f' });
      for (let x = 30; x < w; x += 30) for (let y = 30; y < h; y += 30) dots.append(S('circle', { cx: x, cy: y, r: 3 }));
      gBoard.append(dots);
      for (const hole of view.holes) {
        gBoard.append(S('circle', { cx: hole.x, cy: hole.y, r: 24, fill: '#141d1a', stroke: '#8d99a6', 'stroke-width': 3 }));
      }
    }

    function positions(now) {
      for (let p = 0; p < at.length; p++) plugPos[p] = { ...view.holes[at[p]] };
      if (anim) {
        const k = Math.min(1, (now - anim.t0) / 200);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        for (const [p, from, sign] of [
          [anim.a, anim.fromA, 1],
          [anim.b, anim.fromB, -1],
        ]) {
          const to = view.holes[at[p]];
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const len = Math.hypot(dx, dy) || 1;
          const arc = Math.sin(e * Math.PI) * Math.min(60, len * 0.25) * sign;
          plugPos[p] = { x: from.x + dx * e + (-dy / len) * arc, y: from.y + dy * e + (dx / len) * arc };
        }
        if (k >= 1) anim = null;
      }
    }

    function draw(now = performance.now()) {
      positions(now);
      const { n, bad } = crossings(view.holes, view.edges, at);
      const badSet = new Set(bad);
      gCables.replaceChildren();
      // Hovering or holding a plug spotlights its own cables.
      const focus = sel >= 0 ? sel : hover;
      const ordered = view.edges.map((e, i) => i).sort((i, j) => (focus >= 0 ? view.edges[i].includes(focus) - view.edges[j].includes(focus) : 0));
      for (const i of ordered) {
        const [a, b] = view.edges[i];
        const A = plugPos[a];
        const B = plugPos[b];
        const crossing = badSet.has(i) && !anim;
        const dim = focus >= 0 && a !== focus && b !== focus;
        const lit = focus >= 0 && !dim;
        const g = S('g', { class: `cable-g${dim ? ' dim' : ''}${lit ? ' lit' : ''}` });
        g.append(S('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, class: 'cable-ink' }));
        g.append(S('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, class: crossing ? 'cable bad' : 'cable ok' }));
        gCables.append(g);
      }
      gSparks.replaceChildren();
      if (!anim) {
        for (let i = 0; i < view.edges.length; i++) {
          if (!badSet.has(i)) continue;
          for (let j = i + 1; j < view.edges.length; j++) {
            if (!badSet.has(j)) continue;
            const [a, b] = view.edges[i];
            const [c, d] = view.edges[j];
            if (a === c || a === d || b === c || b === d) continue;
            const { n: one } = crossings(view.holes, [view.edges[i], view.edges[j]], at);
            if (!one) continue;
            const p = intersection(plugPos[a], plugPos[b], plugPos[c], plugPos[d]);
            if (p) {
              // With a plug in focus, only its crossings spark; the rest shrink to dots
              // so the cables you're working on stay readable.
              const mine = focus >= 0 && (a === focus || b === focus || c === focus || d === focus);
              const shape = focus >= 0 && !mine ? S('circle', { class: 'spark-dot', r: 4 }) : S('path', { class: mine ? 'spark live' : 'spark', d: 'M0 -11 L3 -3 L11 0 L3 3 L0 11 L-3 3 L-11 0 L-3 -3 Z' });
              gSparks.append(S('g', { transform: `translate(${p.x} ${p.y})` }, shape));
            }
          }
        }
      }
      gPlugs.replaceChildren();
      plugPos.forEach((p, i) => {
        const g = S('g', { class: 'plug' + (sel === i ? ' sel' : '') + (hover === i ? ' hover' : ''), transform: `translate(${p.x} ${p.y})` });
        g.append(S('circle', { r: 30, fill: 'transparent' }));
        g.append(S('circle', { r: 19, cy: 4, fill: '#00000055' }));
        g.append(S('circle', { r: 19, class: 'cap' }));
        g.append(S('circle', { r: 8, fill: '#16211d', opacity: 0.85 }));
        g.append(S('circle', { r: 4, cx: -7, cy: -7, fill: '#ffffffaa' }));
        g.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          click(i);
        });
        g.addEventListener('pointerenter', () => {
          if (hover === i) return;
          hover = i;
          if (!anim) draw();
        });
        g.addEventListener('pointerleave', () => {
          if (hover !== i) return;
          hover = -1;
          if (!anim) draw();
        });
        gPlugs.append(g);
      });
      if (!view.solved) api.info(n === 0 ? 'Untangled!' : `${n} crossing${n === 1 ? '' : 's'} left · swaps ${view.moves}`);
      else api.info('Untangled!');
      if (!anim && lastCount !== null && n < lastCount) api.pulse();
      if (!anim) lastCount = n;
      api.canRestart(!view.solved && view.moves > 0);
      if (anim) raf = requestAnimationFrame(draw);
    }

    function click(i) {
      if (!view || view.solved || anim) return;
      if (sel < 0) sel = i;
      else if (sel === i) sel = -1;
      else {
        const a = sel;
        const b = i;
        sel = -1;
        anim = { a, b, fromA: { ...view.holes[at[a]] }, fromB: { ...view.holes[at[b]] }, t0: performance.now() };
        [at[a], at[b]] = [at[b], at[a]];
        pending++;
        api.send({ op: 'swap', a, b });
      }
      draw();
    }

    return {
      update(v, msg) {
        const first = !view;
        view = v;
        if (msg.ack !== undefined || msg.err) pending = Math.max(0, pending - 1);
        // The server is the authority; adopt its arrangement once it has
        // caught up with every swap we sent.
        if (first || msg.err || pending === 0) at = v.at.slice();
        if (first) drawBoard();
        draw();
      },
      destroy() {
        cancelAnimationFrame(raf);
      },
    };
  },
};
