// Top-centre progress pill: overall cleanliness plus a chip per zone.
export class Hud {
  constructor() {
    this.el = document.getElementById('progress');
    this.last = '';
    this.solved = null;
    this.feedEl = document.getElementById('feed');
  }

  // A short-lived line in the bottom-left feed ("Igor cleaned Patch Panel #016").
  feed(text, color) {
    if (!this.feedEl) return;
    const row = document.createElement('div');
    row.className = 'feed-row';
    row.style.setProperty('--c', color ?? '#5be37a');
    row.innerHTML = '<i></i>';
    row.append(document.createTextNode(text));
    this.feedEl.append(row);
    while (this.feedEl.children.length > 4) this.feedEl.firstChild.remove();
    setTimeout(() => row.classList.add('out'), 5000);
    setTimeout(() => row.remove(), 5600);
  }

  set(p) {
    const key = JSON.stringify(p);
    if (key === this.last) return;
    this.last = key;
    const pct = Math.round(p.total * 100);
    const solved = Object.values(p.zones).reduce((n, z) => n + z.solved, 0);
    if (this.solved !== null && solved > this.solved) {
      this.el.classList.remove('bump');
      void this.el.offsetWidth;
      this.el.classList.add('bump');
    }
    this.solved = solved;
    const chips = Object.values(p.zones)
      .map(
        (z) =>
          `<span class="chip" style="--c:${z.color}"><i></i>${z.name} <b>${z.solved}</b>/${z.count}</span>`,
      )
      .join('');
    this.el.innerHTML = `
      <div class="pill"><span class="label">Lab cleanliness</span>
        <span class="bar"><span style="width:${pct}%"></span></span><b>${pct}%</b></div>
      <div class="chips">${chips}</div>`;
  }
}
