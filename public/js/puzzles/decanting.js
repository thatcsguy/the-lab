// Decanting Rack panel. Click a vial to pick it up, click another to pour.
// No undo: Restart puts every layer back where it started, but layers you've
// already seen stay revealed.
import { S, nextId } from './svg.js';
import { PALETTE } from '/shared/puzzles/palette.js';

const LAYER = 46; // px per layer
const VW = 64; // vial inner width
const GAP = 34;

export default {
  mount(el, api) {
    const svg = S('svg', { class: 'pz-svg decant' });
    const banner = document.createElement('div');
    banner.className = 'pz-banner';
    banner.hidden = true;
    el.append(svg, banner);
    let view = null;
    let prev = null;
    let sel = -1;
    let busy = false;

    api.hint('Click a vial, then another, to pour its top colour across. A pour only lands on the same colour or in an empty vial.');

    function draw(animate) {
      const n = view.vials.length;
      const H = view.cap * LAYER;
      const W = n * (VW + GAP) + GAP;
      const top = 70;
      svg.setAttribute('viewBox', `0 0 ${W} ${H + top + 60}`);
      svg.replaceChildren();
      // Shelf
      svg.append(
        S('rect', { x: 8, y: top + H + 22, width: W - 16, height: 16, rx: 6, fill: '#8a5d36', stroke: '#16211d', 'stroke-width': 4 }),
        S('rect', { x: 8, y: top + H + 36, width: W - 16, height: 8, rx: 3, fill: '#00000040' }),
      );
      view.vials.forEach((v, i) => {
        const x = GAP + i * (VW + GAP);
        const lift = sel === i ? -26 : 0;
        const clip = nextId('vc');
        const g = S('g', { class: 'vial' + (sel === i ? ' sel' : ''), transform: `translate(${x} ${top + lift})`, role: 'button', tabindex: 0 });
        const path = `M0 -14 H${VW} V${H - VW / 2} A${VW / 2} ${VW / 2} 0 0 1 0 ${H - VW / 2} Z`;
        g.append(S('defs', {}, S('clipPath', { id: clip }, S('path', { d: path }))));
        g.append(S('path', { d: path, fill: '#ffffff14' }));
        const layers = S('g', { 'clip-path': `url(#${clip})` });
        const grew = animate && prev && prev.vials[i] && v.length > prev.vials[i].length;
        v.forEach((c, k) => {
          const y = H - (k + 1) * LAYER;
          const hidden = c < 0;
          const col = hidden ? '#5d6b66' : PALETTE[c].hex;
          const isNew = grew && k >= prev.vials[i].length;
          const lg = S('g', { class: isNew ? 'pour-in' : null, style: isNew ? `animation-delay:${(k - prev.vials[i].length) * 70}ms` : null });
          lg.append(S('rect', { x: -2, y, width: VW + 4, height: LAYER + 1, fill: col }));
          lg.append(S('rect', { x: 8, y: y + 6, width: 8, height: LAYER - 12, rx: 4, fill: '#ffffff55' }));
          lg.append(S('rect', { x: -2, y, width: VW + 4, height: 3, fill: '#00000022' }));
          lg.append(
            S('text', {
              x: VW / 2 + 4,
              y: y + LAYER / 2 + 1,
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
              class: hidden ? 'glyph q' : 'glyph',
              text: hidden ? '?' : PALETTE[c].glyph,
            }),
          );
          layers.append(lg);
        });
        g.append(layers);
        // Glass outline, rim and shine.
        g.append(S('path', { d: path, fill: 'none', stroke: '#16211d', 'stroke-width': 6, 'stroke-linejoin': 'round' }));
        g.append(S('path', { d: path, fill: 'none', stroke: '#dff6ff', 'stroke-width': 2.5, opacity: 0.8 }));
        g.append(S('rect', { x: -9, y: -22, width: VW + 18, height: 12, rx: 6, fill: '#dff6ff', stroke: '#16211d', 'stroke-width': 4 }));
        g.append(S('rect', { x: VW - 14, y: 4, width: 6, height: H - VW / 2, rx: 3, fill: '#ffffff30' }));
        // Big hit target
        g.append(S('rect', { x: -GAP / 2, y: -40, width: VW + GAP, height: H + 80, fill: 'transparent' }));
        g.addEventListener('click', () => click(i));
        svg.append(g);
      });
    }

    function click(i) {
      if (!view || view.solved || busy) return;
      if (sel < 0) {
        if (view.vials[i].length) sel = i;
      } else if (sel === i) sel = -1;
      else {
        const from = sel;
        sel = -1;
        busy = true;
        api.send({ op: 'pour', from, to: i });
      }
      draw(false);
    }

    function info() {
      api.info(view.solved ? 'Sorted!' : `Pours ${view.moves}${view.hidden ? ' · grey layers are unknown until they surface' : ''}`);
      banner.hidden = !view.stuck;
      banner.textContent = 'No pours left. Restart to try again — anything you’ve revealed stays revealed.';
      api.canRestart(!view.solved && (view.moves > 0 || view.stuck));
    }

    return {
      update(v, msg) {
        busy = false;
        prev = view;
        view = v;
        if (msg.err) sel = -1;
        draw(!msg.err);
        info();
      },
      destroy() {},
    };
  },
};
