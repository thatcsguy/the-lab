// Top-centre progress pill: overall cleanliness plus a chip per zone.
export class Hud {
  constructor() {
    this.el = document.getElementById('progress');
    this.last = '';
  }

  set(p) {
    const key = JSON.stringify(p);
    if (key === this.last) return;
    this.last = key;
    const pct = Math.round(p.total * 100);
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
