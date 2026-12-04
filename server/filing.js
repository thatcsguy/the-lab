// The Doctor's Filing System on the server: who holds what, what is shelved
// where, and whether a placement is right. Any number of people can work the
// same cabinet; each slot takes one item and the first placement wins.
//
// Item state, as sent to clients:
//   [0, x, y, z, ry, lie]   loose somewhere in the lab (lie 1 = tipped over)
//   [1, playerId]           carried
//   [2, cab, slot]          shelved
import { BUILT, LAYOUT } from '../shared/lab-layout.js';
import { CAB_DIMS, slotCount } from '../shared/filing/cabinet.js';
import { rng } from '../shared/rng.js';
import { generateFiling, fits } from './filing-gen.js';

export const TAKE_REACH = 1.6;
export const CAB_REACH = 1.6;
const SLACK = 0.75; // network lag allowance on top of the client's reach

export class FilingManager {
  constructor({ send, broadcast, log = () => {}, onChange = () => {}, busyElse = () => false }) {
    this.send = send;
    this.busyElse = busyElse; // (x, z) => true where something else (a pile of books) already lies
    this.broadcast = broadcast;
    this.log = log;
    this.onChange = onChange;
    this.gen = generateFiling(LAYOUT.seed, BUILT.cabinets, BUILT.itemSpots.length);
    this.r = rng(1234);
    this.reset(false);
  }

  // Back to the doctor's mess: examples shelved, everything else where the layout dropped it.
  reset(notify = true) {
    this.slots = this.gen.cabs.map((c) => new Array(slotCount(c.grid)).fill(-1));
    this.state = [];
    let spot = 0;
    this.gen.items.forEach((it, i) => {
      if (it.example >= 0) {
        this.state[i] = [2, it.cab, it.example];
        this.slots[it.cab][it.example] = i;
      } else {
        const s = BUILT.itemSpots[spot++];
        this.state[i] = [0, round(s.x), round(s.y), round(s.z), round(s.ry), s.lie];
      }
    });
    this.initial = this.state.map((s) => [...s]);
    this.dirty = new Set();
    this.fx = [];
    if (notify) {
      this.gen.items.forEach((_, i) => this.dirty.add(i));
      this.onChange();
    }
  }

  get looseTotal() {
    return this.gen.items.filter((it) => it.example < 0).length;
  }

  summary() {
    return {
      cabs: this.gen.cabs.map((c) => ({ id: c.id, tier: c.tier, livery: c.livery, grid: c.grid, hint: c.hint })),
      items: this.gen.items.map((it) => it.a),
      example: this.gen.items.map((it) => (it.example >= 0 ? 1 : 0)),
      st: this.state,
    };
  }

  set(i, st) {
    this.state[i] = st;
    this.dirty.add(i);
    this.onChange();
  }

  holding(player) {
    return player.holding ?? -1;
  }

  take(player, i) {
    const st = this.state[i];
    if (!st || st[0] !== 0 || player.holding != null || player.books?.length || player.station != null) return;
    if (Math.hypot(player.x - st[1], player.z - st[3]) > TAKE_REACH + SLACK) return;
    player.holding = i;
    this.set(i, [1, player.id]);
  }

  // Set the held item down in front of you (or beside you, `side` = 1, when
  // you're about to step up to a station).
  drop(player, side = 0) {
    const i = player.holding;
    if (i == null) return;
    player.holding = null;
    const yaw = (player.yaw ?? 0) + (side ? -Math.PI / 2 : 0);
    const fx = player.x - Math.sin(yaw) * 0.6;
    const fz = player.z - Math.cos(yaw) * 0.6;
    const p = this.floorSpot(fx, fz, player.x, player.z);
    this.set(i, [0, round(p.x), 0, round(p.z), round(player.yaw + (this.r() - 0.5)), 0]);
  }

  place(player, c, s) {
    const i = player.holding;
    const cab = BUILT.cabinets[c];
    if (i == null || !cab || !Number.isInteger(s) || s < 0 || s >= this.slots[c].length) return;
    if (Math.hypot(player.x - cab.stand.x, player.z - cab.stand.z) > CAB_REACH + SLACK) return;
    if (this.slots[c][s] >= 0) {
      this.send(player, { t: 'fil', err: 'taken', c, s });
      return;
    }
    player.holding = null;
    if (fits(this.gen, i, c, s)) {
      this.slots[c][s] = i;
      this.set(i, [2, c, s]);
      this.fx.push([i, 'ok', c, s, player.id]);
      if (this.cabDone(c)) this.broadcast({ t: 'event', kind: 'fil.done', by: player.id, data: { c } });
      return;
    }
    // Wrong: the cabinet spits it back out onto the floor in front of it.
    const a = (this.r() - 0.5) * 1.6;
    const d = 1.5 + this.r() * 1.5;
    const tx = cab.x + Math.sin(cab.ry + a * 0.5) * (cab.d / 2 + d);
    const tz = cab.z + Math.cos(cab.ry + a * 0.5) * (cab.d / 2 + d);
    const p = this.floorSpot(tx, tz, cab.stand.x, cab.stand.z);
    this.set(i, [0, round(p.x), 0, round(p.z), round(this.r() * 6.28), this.r() < 0.5 ? 1 : 0]);
    this.fx.push([i, 'spit', c, s, player.id]);
  }

  cabDone(c) {
    return this.slots[c].every((i) => i >= 0);
  }

  progress() {
    let shelved = 0;
    this.gen.items.forEach((it, i) => {
      if (it.example < 0 && this.state[i][0] === 2) shelved++;
    });
    return { shelved, total: this.looseTotal };
  }

  // A clear, walkable floor spot near (x, z), falling back toward (fx, fz).
  floorSpot(x, z, fx, fz) {
    const grid = BUILT.grid;
    const reach = BUILT.reach;
    // Loose items are drawn 2.2 times true size (items.js), so they want more room.
    const looseNear = (px, pz) => this.busyElse(px, pz) || this.state.some((st) => st[0] === 0 && Math.hypot(st[1] - px, st[3] - pz) < 0.5);
    for (let ring = 0; ring < 14; ring++) {
      const rad = ring * 0.2;
      const n = ring === 0 ? 1 : 8 + ring * 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring;
        const px = x + Math.cos(a) * rad;
        const pz = z + Math.sin(a) * rad;
        const cell = grid.idx(px, pz);
        if (cell < 0 || !reach[cell] || looseNear(px, pz)) continue;
        return { x: px, z: pz };
      }
    }
    return { x: fx, z: fz };
  }

  // A player left: whatever they carried drops where they stood.
  onLeave(player) {
    if (player.holding != null) this.drop(player);
  }

  // Sent on the snapshot tick.
  flush() {
    if (!this.dirty.size && !this.fx.length) return;
    const u = [...this.dirty].map((i) => [i, ...this.state[i]]);
    const msg = { t: 'fil', u };
    if (this.fx.length) msg.fx = this.fx;
    this.dirty.clear();
    this.fx = [];
    this.broadcast(msg);
  }

  // ---- Dev helpers ----------------------------------------------------------

  // Shelve n random loose items where they belong.
  devFile(n, seed = 1) {
    const r = rng(seed);
    const loose = r.shuffle(this.gen.items.map((_, i) => i).filter((i) => this.state[i][0] === 0));
    for (const i of loose.slice(0, n)) {
      const s = this.answer(i);
      if (s == null) continue;
      const c = this.gen.items[i].cab;
      this.slots[c][s] = i;
      this.set(i, [2, c, s]);
    }
  }

  // The first free correct slot for item i.
  answer(i) {
    const it = this.gen.items[i];
    const slots = this.slots[it.cab];
    for (let s = 0; s < slots.length; s++) if (slots[s] < 0 && fits(this.gen, i, it.cab, s)) return s;
    return null;
  }

  // ---- Persistence ----------------------------------------------------------

  serialize(players) {
    const out = {};
    this.state.forEach((st, i) => {
      let s = st;
      if (st[0] === 1) {
        const p = players?.get(st[1]);
        s = [0, round(p?.x ?? this.initial[i][1]), 0, round(p?.z ?? this.initial[i][3]), 0, 0];
      }
      if (JSON.stringify(s) !== JSON.stringify(this.initial[i])) out[i] = s;
    });
    return out;
  }

  load(data) {
    if (!data || typeof data !== 'object') return;
    let n = 0;
    for (const [k, st] of Object.entries(data)) {
      const i = Number(k);
      if (!this.state[i] || !Array.isArray(st)) continue;
      if (st[0] === 2) {
        const [, c, s] = st;
        if (!this.slots[c] || this.slots[c][s] !== -1 || !fits(this.gen, i, c, s)) continue;
        this.slots[c][s] = i;
      } else if (st[0] !== 0) continue;
      this.state[i] = st;
      n++;
    }
    this.log(`[filing] restored ${n} items`);
  }
}

const round = (n) => Math.round(n * 1000) / 1000;
export { CAB_DIMS };
