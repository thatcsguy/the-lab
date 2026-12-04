// The Reading Room on the server: where every book is, who is carrying what,
// and what a placement means. Nothing is ever refused for being wrong: a book
// put on the wrong shelf just sits there until someone pulls it out again.
// A book in its exact slot is locked in place.
//
// Book state, as sent to clients:
//   [0, x, y, z, ry]   lying flat somewhere in the lab (piles stack up in y;
//                      loose books are drawn LOOSE_SCALE times true size, so
//                      each one adds t x LOOSE_SCALE to its pile)
//   [1, playerId, k]   carried, k-th from the bottom of that player's stack
//   [2, case, slot]    standing on a shelf (or a trolley)
import { BUILT } from '../shared/lab-layout.js';
import { BOOKS, SERIES } from '../shared/library/catalogue.js';
import { caseSlots, STACK_MAX, LOOSE_SCALE, PILE_R } from '../shared/library/shelf.js';
import { rng } from '../shared/rng.js';

export const TAKE_REACH = 1.6;
export const CASE_REACH = 1.6;
const SLACK = 0.75;
// How far in front of you a dropped stack lands, and how much clear floor a pile wants.
export const DROP_AHEAD = 0.7;
export const PILE_CLEAR = 0.75;

// Slot tables, and every book's home (case, slot).
export const CASE_SLOTS = BUILT.bookcases.map((c) => caseSlots(c));
export const HOME = BOOKS.map(() => null);
CASE_SLOTS.forEach((slots, c) => slots.forEach((s, k) => s.home >= 0 && (HOME[s.home] = { c, s: k })));

export const isHome = (b, c, s) => HOME[b] && HOME[b].c === c && HOME[b].s === s;

export class LibraryManager {
  constructor({ send, broadcast, log = () => {}, onChange = () => {}, players = null, busyElse = () => false }) {
    this.send = send;
    this.busyElse = busyElse; // (x, z) => true where something else (a bottle) already lies
    this.broadcast = broadcast;
    this.log = log;
    this.onChange = onChange;
    this.players = players;
    this.r = rng(4321);
    // One volume of every easy and medium series is already where it belongs.
    // Hard series start with an empty row, found by deduction and elimination.
    const r = rng(777);
    this.preshelved = new Set(SERIES.filter((s) => s.tier !== 'hard').map((s) => s.books[r.int(s.books.length)]));
    this.reset(false);
  }

  reset(notify = true) {
    this.slots = CASE_SLOTS.map((list) => new Array(list.length).fill(-1));
    this.state = [];
    for (const p of this.players?.values?.() ?? []) p.books = [];
    const r = rng(2468);
    const loose = r.shuffle(BOOKS.map((b) => b.id).filter((b) => !this.preshelved.has(b)));
    for (const b of this.preshelved) {
      const h = HOME[b];
      this.state[b] = [2, h.c, h.s];
      this.slots[h.c][h.s] = b;
    }
    let k = 0;
    for (const spot of BUILT.bookSpots) {
      let y = spot.y;
      for (let n = 0; n < spot.n && k < loose.length; n++) {
        const b = loose[k++];
        this.state[b] = [0, round(spot.x + (r() - 0.5) * 0.04), round(y), round(spot.z + (r() - 0.5) * 0.04), round(spot.ry + (r() - 0.5) * 0.9)];
        y += BOOKS[b].t * LOOSE_SCALE;
      }
    }
    this.initial = this.state.map((s) => [...s]);
    this.dirty = new Set();
    this.fx = [];
    if (notify) {
      BOOKS.forEach((b) => this.dirty.add(b.id));
      this.onChange();
    }
  }

  summary() {
    return { st: this.state, pre: [...this.preshelved] };
  }

  set(b, st) {
    this.state[b] = st;
    this.dirty.add(b);
    this.onChange();
  }

  stackOf(player) {
    if (!player.books) player.books = [];
    return player.books;
  }

  restack(player) {
    this.stackOf(player).forEach((b, k) => this.set(b, [1, player.id, k]));
  }

  // The top book of a pile is the only one you can lift.
  onTop(b) {
    const st = this.state[b];
    return !this.state.some((o, i) => i !== b && o[0] === 0 && o[2] > st[2] + 1e-4 && Math.hypot(o[1] - st[1], o[3] - st[3]) < PILE_R);
  }

  take(player, b) {
    const st = this.state[b];
    const stack = this.stackOf(player);
    if (!st || st[0] !== 0 || player.holding != null || player.station != null || stack.length >= STACK_MAX) return;
    if (Math.hypot(player.x - st[1], player.z - st[3]) > TAKE_REACH + SLACK) return;
    if (!this.onTop(b)) return;
    stack.push(b);
    this.set(b, [1, player.id, stack.length - 1]);
  }

  near(player, c) {
    const cs = BUILT.bookcases[c];
    return cs && Math.hypot(player.x - cs.stand.x, player.z - cs.stand.z) <= CASE_REACH + SLACK;
  }

  place(player, b, c, s) {
    const stack = this.stackOf(player);
    const at = stack.indexOf(b);
    if (at < 0 || !this.slots[c] || !Number.isInteger(s) || s < 0 || s >= this.slots[c].length || !this.near(player, c)) {
      this.send(player, { t: 'lib', err: 'no', c, s });
      return;
    }
    if (this.slots[c][s] >= 0) {
      this.send(player, { t: 'lib', err: 'taken', c, s });
      return;
    }
    stack.splice(at, 1);
    this.slots[c][s] = b;
    this.set(b, [2, c, s]);
    this.restack(player);
    const cs = BUILT.bookcases[c];
    const how = isHome(b, c, s) ? 'gold' : cs.kind !== 'trolley' && cs.field === BOOKS[b].field ? 'field' : 'none';
    this.fx.push([b, how, player.id]);
    if (how === 'gold' && this.caseDone(c)) this.broadcast({ t: 'event', kind: 'lib.done', by: player.id, data: { c } });
  }

  pull(player, c, s) {
    const stack = this.stackOf(player);
    if (!this.slots[c] || !Number.isInteger(s) || s < 0 || s >= this.slots[c].length) return;
    const b = this.slots[c][s];
    if (b < 0 || isHome(b, c, s) || stack.length >= STACK_MAX || player.holding != null || !this.near(player, c)) {
      this.send(player, { t: 'lib', err: 'no', c, s });
      return;
    }
    this.slots[c][s] = -1;
    stack.push(b);
    this.set(b, [1, player.id, stack.length - 1]);
  }

  caseDone(c) {
    const list = CASE_SLOTS[c];
    return list.every((sl, k) => sl.home < 0 || this.slots[c][k] === sl.home);
  }

  progress() {
    let shelved = 0;
    BOOKS.forEach((bk) => {
      const st = this.state[bk.id];
      if (!this.preshelved.has(bk.id) && st[0] === 2 && isHome(bk.id, st[1], st[2])) shelved++;
    });
    return { shelved, total: BOOKS.length - this.preshelved.size };
  }

  // Put a whole stack down as a pile at (x, z) on the floor, bottom book first.
  pileAt(player, p) {
    const stack = this.stackOf(player);
    let y = 0;
    // Spines out, as they were carried: away from the one who set them down.
    const ry = (player.yaw ?? 0) + Math.PI;
    for (const b of stack.splice(0)) {
      this.set(b, [0, round(p.x + (this.r() - 0.5) * 0.04), round(y), round(p.z + (this.r() - 0.5) * 0.04), round(ry + (this.r() - 0.5) * 0.3)]);
      y += BOOKS[b].t * LOOSE_SCALE;
    }
  }

  // G: set the stack you carry down on the floor, just in front of you (or
  // beside you, `side` = 1, when you're about to step up to a station).
  drop(player, side = 0) {
    const stack = this.stackOf(player);
    if (!stack.length || player.station != null) return;
    const yaw = (player.yaw ?? 0) + (side ? -Math.PI / 2 : 0);
    const p = this.floorSpot(player.x - Math.sin(yaw) * DROP_AHEAD, player.z - Math.cos(yaw) * DROP_AHEAD, player.x, player.z);
    this.pileAt(player, p);
  }

  // A player left: their stack goes down in a pile where they stood.
  onLeave(player) {
    if (!this.stackOf(player).length) return;
    this.pileAt(player, this.floorSpot(player.x, player.z));
  }

  // A clear, walkable floor spot near (x, z); (fx, fz) if there is none.
  floorSpot(x, z, fx = x, fz = z) {
    const grid = BUILT.grid;
    const reach = BUILT.reach;
    const busy = (px, pz) => this.busyElse(px, pz) || this.state.some((st) => st[0] === 0 && Math.hypot(st[1] - px, st[3] - pz) < PILE_CLEAR);
    for (let ring = 0; ring < 14; ring++) {
      const rad = ring * 0.25;
      const n = ring === 0 ? 1 : 8 + ring * 2;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring;
        const px = x + Math.cos(a) * rad;
        const pz = z + Math.sin(a) * rad;
        const cell = grid.idx(px, pz);
        if (cell < 0 || !reach[cell] || busy(px, pz)) continue;
        return { x: px, z: pz };
      }
    }
    return { x: fx, z: fz };
  }

  // Piles saved before loose books were drawn bigger sit too low: stack each
  // pile again from its bottom book up.
  settlePiles() {
    const piles = [];
    const loose = this.state.map((st, b) => b).filter((b) => this.state[b][0] === 0).sort((a, b) => this.state[a][2] - this.state[b][2]);
    for (const b of loose) {
      const st = this.state[b];
      const pile = piles.find((p) => Math.hypot(p.x - st[1], p.z - st[3]) < PILE_R && st[2] < p.y + 0.3);
      if (!pile) {
        piles.push({ x: st[1], z: st[3], y: st[2] + BOOKS[b].t * LOOSE_SCALE });
        continue;
      }
      if (Math.abs(st[2] - pile.y) > 1e-3) this.state[b] = [0, st[1], round(pile.y), st[3], st[4]];
      pile.y += BOOKS[b].t * LOOSE_SCALE;
    }
  }

  flush() {
    if (!this.dirty.size && !this.fx.length) return;
    const msg = { t: 'lib', u: [...this.dirty].map((b) => [b, ...this.state[b]]) };
    if (this.fx.length) msg.fx = this.fx;
    this.dirty.clear();
    this.fx = [];
    this.broadcast(msg);
  }

  // ---- Dev helpers ----------------------------------------------------------

  // Shelve n random loose books where they belong.
  devShelve(n, seed = 1) {
    const r = rng(seed);
    const loose = r.shuffle(BOOKS.map((b) => b.id).filter((b) => this.state[b][0] === 0));
    let done = 0;
    for (const b of loose) {
      if (done >= n) break;
      const h = HOME[b];
      if (this.slots[h.c][h.s] >= 0) continue;
      this.slots[h.c][h.s] = b;
      this.set(b, [2, h.c, h.s]);
      done++;
    }
  }

  // ---- Persistence ----------------------------------------------------------

  serialize(players) {
    const out = {};
    const heights = new Map(); // carried stacks land as a pile where the carrier stood
    this.state.forEach((st, b) => {
      let s = st;
      if (st[0] === 1) {
        const p = players?.get(st[1]);
        const x = round(p?.x ?? this.initial[b][1]);
        const z = round(p?.z ?? this.initial[b][3]);
        const key = `${x},${z}`;
        const y = heights.get(key) ?? 0.001;
        heights.set(key, y + BOOKS[b].t * LOOSE_SCALE);
        s = [0, x, round(y), z, 0];
      }
      if (JSON.stringify(s) !== JSON.stringify(this.initial[b])) out[b] = s;
    });
    return out;
  }

  load(data) {
    if (!data || typeof data !== 'object') return;
    // Clear whatever the saved positions displace first.
    let n = 0;
    for (const [k, st] of Object.entries(data)) {
      const b = Number(k);
      if (!this.state[b] || !Array.isArray(st)) continue;
      if (st[0] === 2) {
        const [, c, s] = st;
        if (!this.slots[c] || s < 0 || s >= this.slots[c].length) continue;
        if (this.slots[c][s] >= 0 && this.slots[c][s] !== b) continue;
        const prev = this.state[b];
        if (prev[0] === 2) this.slots[prev[1]][prev[2]] = -1;
        this.slots[c][s] = b;
      } else if (st[0] === 0) {
        const prev = this.state[b];
        if (prev[0] === 2) this.slots[prev[1]][prev[2]] = -1;
      } else continue;
      this.state[b] = st;
      n++;
    }
    this.settlePiles();
    this.log(`[library] restored ${n} books`);
  }
}

const round = (n) => Math.round(n * 1000) / 1000;
