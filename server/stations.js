// Puzzle stations on the server: lazy generation, one occupant per station,
// move validation, coarse progress broadcast and a simple JSON save file.
//
// Everyone sees each station's progress `step` (0..10, 10 = solved) and who
// is working there. Only the occupant gets the actual puzzle (`view`).
import fs from 'node:fs';
import path from 'node:path';
import { STATIONS, STATION_REACH, STATION_LEAVE, LAYOUT, BUILT } from '../shared/lab-layout.js';
import { PUZZLES } from '../shared/puzzles/index.js';
import { rng } from '../shared/rng.js';

export const stepOf = (puz, state) => (state.solved ? 10 : Math.min(9, Math.floor(puz.progress(state) * 10)));

export class StationManager {
  constructor({ send, broadcast, savePath = null, warmup = true, log = () => {} }) {
    this.send = send; // (player, msg)
    this.broadcast = broadcast; // (msg)
    this.log = log;
    this.savePath = savePath;
    this.entries = STATIONS.map((s) => ({ def: s, state: null, occ: 0, step: 0 }));
    this.dirty = new Set();
    this.saveTimer = null;
    if (savePath) this.load();
    if (warmup) this.warmup();
  }

  // Generate every puzzle in the background so the first claim is instant.
  warmup() {
    let i = 0;
    const next = () => {
      const t0 = Date.now();
      while (i < this.entries.length && Date.now() - t0 < 20) this.get(i++);
      if (i < this.entries.length) this.warmTimer = setImmediate(next);
      else this.log(`[stations] generated ${this.entries.length} puzzles`);
    };
    this.warmTimer = setImmediate(next);
  }

  close() {
    clearImmediate(this.warmTimer);
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.save();
    }
  }

  get(idx) {
    const e = this.entries[idx];
    if (!e) return null;
    if (!e.state) e.state = PUZZLES[e.def.type].generate(e.def.seed, e.def.tier);
    return e;
  }

  // A puzzle may export look(state): a small value that says how the station
  // looks to everyone (the fuse boxes' lit lamps as a bit mask; a solved
  // decanting rack's colour per vial). undefined means no look.
  lookOf(idx) {
    const e = this.entries[idx];
    const puz = PUZZLES[e.def.type];
    if (!puz.look) return undefined;
    // Only solved racks have a look, and an ungenerated one is never solved.
    if (puz.lookIfSolved && !e.state) return undefined;
    return puz.look(this.get(idx).state);
  }

  summary() {
    return {
      hash: BUILT.hash,
      steps: this.entries.map((e) => e.step),
      occ: this.entries.flatMap((e, i) => (e.occ ? [[i, e.occ]] : [])),
      looks: this.entries.flatMap((e, i) => {
        const look = this.lookOf(i);
        return look === undefined ? [] : [[i, look]];
      }),
    };
  }

  // What the occupant gets back after every claim/move.
  reply(player, idx, extra = {}) {
    const e = this.entries[idx];
    const puz = PUZZLES[e.def.type];
    this.send(player, {
      t: 'puz',
      s: idx,
      type: e.def.type,
      tier: e.def.tier,
      step: e.step,
      view: puz.view(e.state),
      ...extra,
    });
  }

  claim(player, idx) {
    const e = this.get(idx);
    if (!e) return;
    if (player.station != null && player.station !== idx) this.release(player);
    const refuse = (err) => this.send(player, { t: 'puz', s: idx, err });
    if (player.holding != null || player.books?.length) return refuse('hands');
    if (e.state.solved) return refuse('solved');
    if (e.occ && e.occ !== player.id) return refuse('busy');
    const st = e.def.stand;
    if (Math.hypot(player.x - st.x, player.z - st.z) > STATION_REACH + 0.75) return refuse('far');
    e.occ = player.id;
    player.station = idx;
    this.touch(idx);
    this.reply(player, idx, { open: true });
  }

  move(player, idx, move) {
    const e = this.entries[idx];
    if (!e || player.station !== idx || e.occ !== player.id) return;
    const puz = PUZZLES[e.def.type];
    let res;
    try {
      res = puz.apply(e.state, move);
    } catch (err) {
      this.log(`[stations] move error on ${e.def.id}: ${err.message}`);
      res = { ok: false, error: 'bad move' };
    }
    if (res.ok) {
      e.step = stepOf(puz, e.state);
      this.touch(idx);
      this.scheduleSave();
    }
    const solved = e.state.solved;
    this.reply(player, idx, { err: res.ok ? undefined : res.error, ack: true, snapped: res.snapped });
    if (solved) {
      e.occ = 0;
      player.station = null;
      this.touch(idx);
      this.broadcast({ t: 'event', kind: 'puz.solved', by: player.id, data: { s: idx } });
    }
  }

  release(player) {
    const idx = player.station;
    if (idx == null) return;
    player.station = null;
    const e = this.entries[idx];
    if (e && e.occ === player.id) {
      e.occ = 0;
      this.touch(idx);
    }
  }

  // Called whenever a player's pose updates: walking away releases the station.
  onPlayerMoved(player) {
    const idx = player.station;
    if (idx == null) return;
    const st = this.entries[idx].def.stand;
    if (Math.hypot(player.x - st.x, player.z - st.z) > STATION_LEAVE) {
      this.release(player);
      this.send(player, { t: 'puz', s: idx, closed: 'far' });
    }
  }

  touch(idx) {
    this.dirty.add(idx);
  }

  // Sent on the snapshot tick: [[idx, step, occupantId, look?], ...] for changed stations.
  flush() {
    if (!this.dirty.size) return;
    const u = [...this.dirty].map((i) => {
      const look = this.lookOf(i);
      return look === undefined ? [i, this.entries[i].step, this.entries[i].occ] : [i, this.entries[i].step, this.entries[i].occ, look];
    });
    this.dirty.clear();
    this.broadcast({ t: 'st', u });
  }

  // ---- Dev helpers ----------------------------------------------------------

  reset() {
    for (const e of this.entries) {
      e.state = null;
      e.step = 0;
      this.dirty.add(e.def.idx);
    }
    // Occupants keep their claim on a fresh puzzle; simplest is to kick them.
    for (const e of this.entries) e.occ = 0;
    this.scheduleSave();
  }

  // Fully solve `n` random stations and advance `partial` others part-way
  // (only stations that pass `only(def)`, if given).
  devSolve(n = 0, partial = 0, seed = 1, only = null) {
    const r = rng(seed);
    const order = r.shuffle(this.entries.map((_, i) => i)).filter((i) => !this.entries[i].occ && (!only || only(this.entries[i].def)));
    order.slice(0, n + partial).forEach((idx, k) => {
      const e = this.get(idx);
      const puz = PUZZLES[e.def.type];
      if (e.state.solved) return;
      puz.devSolve(e.state, k < n ? 1 : 0.2 + r() * 0.6);
      e.step = stepOf(puz, e.state);
      this.touch(idx);
    });
    this.scheduleSave();
  }

  // ---- Persistence ----------------------------------------------------------

  scheduleSave() {
    if (!this.savePath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, 3000);
  }

  save() {
    if (!this.savePath) return;
    const stations = {};
    for (const e of this.entries) {
      // Only stations someone has touched; untouched ones regenerate from the seed.
      if (e.state && (e.state.moves || e.state.restarts || e.state.solved || e.step)) stations[e.def.id] = e.state;
    }
    const data = JSON.stringify({ layoutSeed: LAYOUT.seed, saved: new Date().toISOString(), stations, ...(this.saveExtra?.() ?? {}) });
    fs.mkdirSync(path.dirname(this.savePath), { recursive: true });
    fs.writeFileSync(`${this.savePath}.tmp`, data);
    fs.renameSync(`${this.savePath}.tmp`, this.savePath);
  }

  load() {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(this.savePath, 'utf8'));
    } catch {
      return;
    }
    if (data.layoutSeed !== LAYOUT.seed) return;
    this.loaded = data;
    let n = 0;
    for (const e of this.entries) {
      const st = data.stations?.[e.def.id];
      if (!st || st.tier !== e.def.tier) continue;
      // An unsolved board from an older generator is dealt again.
      if (PUZZLES[e.def.type].gen && st.gen !== PUZZLES[e.def.type].gen && !st.solved) continue;
      try {
        const puz = PUZZLES[e.def.type];
        e.state = st;
        e.step = stepOf(puz, st);
        n++;
      } catch {
        e.state = null;
        e.step = 0;
      }
    }
    this.log(`[stations] restored ${n} stations from ${this.savePath}`);
  }
}
