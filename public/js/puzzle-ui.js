// The zoomed-in puzzle panel: a "work order clipboard" overlay that hosts one
// puzzle UI module at a time. Modules live in ./puzzles/<type>.js and export
// mount(el, api) -> { update(view, msg), destroy() }.
import { PUZZLE_UI } from './puzzles/index.js';
import { PUZZLES } from '/shared/puzzles/index.js';
import { LAYOUT } from '/shared/lab-layout.js';

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(Boolean));
  return e;
};

export class PuzzleUI {
  constructor({ send, onClose }) {
    this.send = send; // (move) => void
    this.onClose = onClose; // (reason) => void
    this.root = document.getElementById('puzzle');
    this.mod = null;
    this.station = null;
    this.closing = null;
  }

  get isOpen() {
    return this.station != null;
  }

  open(station, msg) {
    this.closeNow();
    this.station = station;
    const zone = LAYOUT.zones.find((z) => z.id === station.zone);
    const puz = PUZZLES[station.type];
    const tierLabel = puz.TIERS[station.tier]?.label ?? station.tier;

    this.infoEl = h('div', { class: 'pz-info' });
    this.toastEl = h('div', { class: 'pz-toast', hidden: '' });
    this.restartBtn = h('button', { class: 'pz-btn', onclick: () => this.restart() }, '↺ Restart');
    this.backBtn = h('button', { class: 'pz-btn pz-back', hidden: '', onclick: () => this.close('solved') }, 'Back to work (F)');
    const closeBtn = h('button', { class: 'pz-btn pz-close', title: 'Close (Esc)', onclick: () => this.close('user') }, '✕');
    this.body = h('div', { class: 'pz-body' });
    this.hintEl = h('div', { class: 'pz-hint' });
    this.stamp = h('div', { class: 'pz-stamp', hidden: '' }, 'CLEAN!');

    const panel = h(
      'div',
      { class: 'pz-panel', style: `--zone:${zone?.color ?? '#5be37a'}` },
      h(
        'header',
        { class: 'pz-head' },
        h('div', { class: 'pz-tab' }, h('b', { text: puz.wo }), ` ${puz.name}`),
        h('div', { class: 'pz-id' }, h('span', { text: `#${station.id.split('-')[1]}` }), h('span', { class: `pz-tier pz-tier-${station.tier}`, text: tierLabel })),
        this.infoEl,
        h('div', { class: 'pz-actions' }, this.restartBtn, this.backBtn, closeBtn),
      ),
      h('div', { class: 'pz-mat' }, this.body, this.toastEl, this.stamp),
      h('footer', { class: 'pz-foot' }, this.hintEl, h('span', { class: 'pz-keys', text: 'Esc or F to step away' })),
    );
    this.root.replaceChildren(h('div', { class: 'pz-backdrop' }), panel);
    this.root.hidden = false;
    document.body.classList.add('in-puzzle');
    requestAnimationFrame(() => this.root.classList.add('open'));

    const api = {
      send: (move) => this.send(move),
      info: (text) => (this.infoEl.textContent = text),
      hint: (text) => (this.hintEl.textContent = text),
      toast: (text) => this.toast(text),
      canRestart: (yes) => (this.restartBtn.disabled = !yes),
      pulse: () => {
        this.infoEl.classList.remove('pulse');
        void this.infoEl.offsetWidth;
        this.infoEl.classList.add('pulse');
      },
    };
    this.mod = PUZZLE_UI[station.type].mount(this.body, api);
    this.update(msg);
  }

  update(msg) {
    if (!this.mod || !msg.view) return;
    if (msg.err && msg.err !== 'solved') this.toast(msg.err);
    this.mod.update(msg.view, msg);
    if (msg.view.solved) this.celebrate();
  }

  restart() {
    if (!this.mod || this.closing) return;
    if (!this.restartBtn.classList.contains('confirm')) {
      this.restartBtn.classList.add('confirm');
      this.restartBtn.textContent = 'Sure? Click again';
      clearTimeout(this.confirmTimer);
      this.confirmTimer = setTimeout(() => {
        this.restartBtn.classList.remove('confirm');
        this.restartBtn.textContent = '↺ Restart';
      }, 2200);
      return;
    }
    clearTimeout(this.confirmTimer);
    this.restartBtn.classList.remove('confirm');
    this.restartBtn.textContent = '↺ Restart';
    this.send({ op: 'restart' });
  }

  toast(text) {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastEl.hidden = true), 1800);
  }

  celebrate() {
    if (this.closing) return;
    this.stamp.hidden = false;
    this.restartBtn.hidden = true;
    this.backBtn.hidden = false;
    this.backBtn.focus({ preventScroll: true });
    const mat = this.stamp.parentElement;
    const colors = ['#ff5d73', '#4fa8ff', '#ffd23f', '#5fd35f', '#b07cff', '#ff9f43'];
    for (let i = 0; i < 46; i++) {
      const c = h('i', { class: 'pz-confetti' });
      c.style.left = `${Math.random() * 100}%`;
      c.style.background = colors[i % colors.length];
      c.style.animationDelay = `${Math.random() * 0.35}s`;
      c.style.setProperty('--dx', `${(Math.random() - 0.5) * 160}px`);
      c.style.setProperty('--r', `${Math.random() * 720 - 360}deg`);
      mat.append(c);
    }
    this.closing = setTimeout(() => this.close('solved'), 2500);
  }

  close(reason) {
    if (!this.isOpen) return;
    this.closeNow();
    this.onClose(reason);
  }

  closeNow() {
    clearTimeout(this.closing);
    this.closing = null;
    this.mod?.destroy();
    this.mod = null;
    this.station = null;
    this.root.classList.remove('open');
    this.root.hidden = true;
    document.body.classList.remove('in-puzzle');
    this.root.replaceChildren();
  }
}
