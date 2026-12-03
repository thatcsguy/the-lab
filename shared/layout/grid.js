// A coarse occupancy grid over the room floor, used by the mess generator to
// keep furniture apart and by the reachability flood fill.
//
// Rectangles are oriented: { x, z, w, d, ry } with w along local x and d along
// local z, rotated by ry about y (three.js convention).

export const CELL = 0.25;

export class Grid {
  constructor(room, cell = CELL) {
    this.room = room;
    this.cell = cell;
    this.nx = Math.ceil((room.maxX - room.minX) / cell);
    this.nz = Math.ceil((room.maxZ - room.minZ) / cell);
    this.n = this.nx * this.nz;
  }
  layer(fill = 0) {
    return new Uint8Array(this.n).fill(fill);
  }
  cx(i) {
    return this.room.minX + (i + 0.5) * this.cell;
  }
  cz(j) {
    return this.room.minZ + (j + 0.5) * this.cell;
  }
  ix(x) {
    return Math.floor((x - this.room.minX) / this.cell);
  }
  iz(z) {
    return Math.floor((z - this.room.minZ) / this.cell);
  }
  idx(x, z) {
    const i = this.ix(x);
    const j = this.iz(z);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  // Calls fn(index, distance) for every cell whose centre lies within `pad`
  // of the rectangle (distance 0 = inside). Return true from fn to stop early.
  each(rect, pad, fn) {
    const c = Math.cos(rect.ry ?? 0);
    const s = Math.sin(rect.ry ?? 0);
    const hw = rect.w / 2;
    const hd = rect.d / 2;
    const ex = Math.abs(c) * hw + Math.abs(s) * hd + pad;
    const ez = Math.abs(s) * hw + Math.abs(c) * hd + pad;
    const i0 = Math.max(0, this.ix(rect.x - ex));
    const i1 = Math.min(this.nx - 1, this.ix(rect.x + ex));
    const j0 = Math.max(0, this.iz(rect.z - ez));
    const j1 = Math.min(this.nz - 1, this.iz(rect.z + ez));
    for (let j = j0; j <= j1; j++) {
      const dz = this.cz(j) - rect.z;
      for (let i = i0; i <= i1; i++) {
        const dx = this.cx(i) - rect.x;
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        const ox = Math.max(0, Math.abs(lx) - hw);
        const oz = Math.max(0, Math.abs(lz) - hd);
        const d = Math.hypot(ox, oz);
        if (d <= pad && fn(j * this.nx + i, d)) return true;
      }
    }
    return false;
  }
  mark(layer, rect, pad = 0, v = 1) {
    this.each(rect, pad, (k) => {
      layer[k] = v;
    });
  }
  any(layer, rect, pad = 0) {
    return this.each(rect, pad, (k) => layer[k] !== 0);
  }
  // Is the rectangle (plus pad) entirely inside the room, keeping `margin` from the walls?
  inside(rect, margin = 0) {
    const c = Math.abs(Math.cos(rect.ry ?? 0));
    const s = Math.abs(Math.sin(rect.ry ?? 0));
    const ex = c * rect.w / 2 + s * rect.d / 2;
    const ez = s * rect.w / 2 + c * rect.d / 2;
    const r = this.room;
    return rect.x - ex >= r.minX + margin && rect.x + ex <= r.maxX - margin && rect.z - ez >= r.minZ + margin && rect.z + ez <= r.maxZ - margin;
  }
}

// Flood fill over free cells from (x, z). Returns a layer: 1 = reachable.
export function flood(grid, blocked, x, z) {
  const seen = grid.layer(0);
  const start = grid.idx(x, z);
  if (start < 0 || blocked[start]) return seen;
  const q = new Int32Array(grid.n);
  let head = 0;
  let tail = 0;
  q[tail++] = start;
  seen[start] = 1;
  const nx = grid.nx;
  while (head < tail) {
    const k = q[head++];
    const i = k % nx;
    const n4 = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx];
    for (const m of n4) {
      if (m < 0 || m >= grid.n || seen[m] || blocked[m]) continue;
      seen[m] = 1;
      q[tail++] = m;
    }
  }
  return seen;
}
