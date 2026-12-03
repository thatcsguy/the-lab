import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT, hitsCollider, LAYOUT } from '../shared/lab-layout.js';
import { FIELDS, SERIES, BOOKS, FIELD_SERIES } from '../shared/library/catalogue.js';
import { CASE_DIMS, innerOf, caseSlots, STACK_MAX } from '../shared/library/shelf.js';
import { LibraryManager, HOME, isHome } from '../server/library.js';

test('catalogue: about 300 books, every field a full bookcase, titles distinct', () => {
  assert.ok(BOOKS.length >= 290 && BOOKS.length <= 330, `${BOOKS.length} books`);
  const titles = new Set(SERIES.map((s) => s.title));
  assert.equal(titles.size, SERIES.length);
  FIELDS.forEach((f, i) => {
    assert.equal(FIELD_SERIES[i].length, f.overdue ? 3 : 5, f.id);
    assert.ok(FIELD_SERIES[i].length <= CASE_DIMS[f.overdue ? 'overdue' : 'field'].rows);
  });
  for (const s of SERIES) {
    assert.ok(s.vols.length >= 3 && s.vols.length <= 8, s.title);
    assert.equal(new Set(s.vols).size, s.vols.length, `${s.title} repeats a subtitle`);
    assert.ok(['easy', 'medium', 'hard'].includes(s.tier));
    if (s.tier !== 'easy') assert.ok(s.look.motif, `${s.title} needs a motif`);
  }
});

test('bookcases: every series fits on its shelf and every book has exactly one home', () => {
  const homes = new Set();
  for (const c of BUILT.bookcases) {
    const I = innerOf(c.kind);
    const slots = caseSlots(c);
    for (const s of slots) {
      assert.ok(s.x - s.w / 2 >= I.x0 - 1e-6 && s.x + s.w / 2 <= I.x1 + 1e-6, `${c.id} row ${s.row} overflows`);
      if (s.home >= 0) {
        assert.ok(!homes.has(s.home));
        homes.add(s.home);
      }
    }
    if (c.kind !== 'trolley') for (const s of slots) assert.ok(BOOKS[s.home].h < (I.y1 - I.y0) / CASE_DIMS[c.kind].rows - 0.03, `${c.id} row too low`);
  }
  assert.equal(homes.size, BOOKS.length);
  assert.ok(HOME.every((h) => h));
});

test('reading room: stands reachable, piles reachable, room for every loose book', () => {
  const grid = BUILT.grid;
  assert.equal(BUILT.bookcases.filter((c) => c.kind === 'field').length, 12);
  for (const c of BUILT.bookcases) {
    assert.equal(hitsCollider(c.stand.x, c.stand.z, 0, BUILT.colliders), false, `${c.id} stand is blocked`);
    assert.ok(BUILT.reach[grid.idx(c.stand.x, c.stand.z)], `${c.id} stand is unreachable`);
  }
  const total = BUILT.bookSpots.reduce((a, s) => a + s.n, 0);
  assert.equal(total, BOOKS.length - ANCHORED);
  for (const s of BUILT.bookSpots) {
    let ok = false;
    grid.each({ x: s.x, z: s.z, w: 0, d: 0 }, 1.2, (k) => (ok = ok || !!BUILT.reach[k]));
    assert.ok(ok, `pile at ${s.x.toFixed(1)},${s.z.toFixed(1)} is out of reach`);
  }
  // Nothing else got built in the room.
  const R = LAYOUT.library.rect;
  for (const s of BUILT.stations) assert.ok(!(s.x > R.minX && s.x < R.maxX && s.z > R.minZ && s.z < R.maxZ), `${s.id} is in the reading room`);
});

const ANCHORED = SERIES.filter((s) => s.tier !== 'hard').length;

function rig() {
  const sent = [];
  const casts = [];
  const lib = new LibraryManager({ send: (p, m) => sent.push([p.id, m]), broadcast: (m) => casts.push(m) });
  const player = (id) => ({ id, x: 0, z: 0, yaw: 0, holding: null, station: null, books: [] });
  const goTo = (p, x, z) => Object.assign(p, { x, z });
  return { lib, sent, casts, player, goTo };
}

test('library: one volume of each easy/medium series starts shelved; the rest lie in piles', () => {
  const { lib } = rig();
  assert.equal(lib.preshelved.size, ANCHORED);
  for (const b of lib.preshelved) assert.notEqual(SERIES[BOOKS[b].series].tier, 'hard');
  for (const b of lib.preshelved) {
    const st = lib.state[b];
    assert.equal(st[0], 2);
    assert.ok(isHome(b, st[1], st[2]));
  }
  assert.equal(lib.state.filter((s) => s[0] === 0).length, BOOKS.length - ANCHORED);
  assert.deepEqual(lib.progress(), { shelved: 0, total: BOOKS.length - ANCHORED });
});

test('library: take from the top of a pile, shelve anywhere, gold locks, pull out, stack limit, leaving drops', () => {
  const { lib, casts, player, goTo } = rig();
  const p = player(1);
  // Find a pile of 2+ and its top.
  const loose = lib.state.map((s, b) => [s, b]).filter(([s]) => s[0] === 0);
  const [st0, bottom] = loose.find(([s, b]) => loose.some(([o, i]) => i !== b && o[2] > s[2] && Math.hypot(o[1] - s[1], o[3] - s[3]) < 0.16));
  goTo(p, st0[1] + 5, st0[3]);
  lib.take(p, bottom);
  assert.equal(p.books.length, 0, 'too far');
  goTo(p, st0[1] + 0.5, st0[3]);
  lib.take(p, bottom);
  assert.equal(p.books.length, 0, 'not the top of the pile');
  const top = loose.filter(([o]) => Math.hypot(o[1] - st0[1], o[3] - st0[3]) < 0.16).sort((a, b) => b[0][2] - a[0][2])[0][1];
  lib.take(p, top);
  assert.deepEqual(p.books, [top]);
  assert.deepEqual(lib.state[top], [1, 1, 0]);
  // Carrying books: no glassware, no stations.
  p.holding = null;

  // Wrong shelf: it just sits there and can be pulled back out.
  const h = HOME[top];
  const cs = BUILT.bookcases[h.c];
  goTo(p, cs.stand.x, cs.stand.z);
  const wrongSlot = lib.slots[h.c].findIndex((b, s) => b < 0 && s !== h.s);
  lib.place(p, top, h.c, wrongSlot);
  assert.deepEqual(lib.state[top], [2, h.c, wrongSlot]);
  lib.flush();
  assert.equal(casts.at(-1).fx[0][1], BOOKS[top].field === cs.field ? 'field' : 'none');
  lib.pull(p, h.c, wrongSlot);
  assert.deepEqual(p.books, [top]);
  // Right slot: gold, and locked.
  lib.place(p, top, h.c, h.s);
  lib.flush();
  assert.equal(casts.at(-1).fx[0][1], 'gold');
  lib.pull(p, h.c, h.s);
  assert.equal(p.books.length, 0, 'a book at home is locked');
  assert.equal(lib.progress().shelved, 1);

  // Stack limit.
  const tops = () => lib.state.map((s, b) => b).filter((b) => lib.state[b][0] === 0 && lib.onTop(b));
  for (const b of tops().slice(0, STACK_MAX + 2)) {
    const s = lib.state[b];
    goTo(p, s[1], s[3]);
    lib.take(p, b);
  }
  assert.equal(p.books.length, STACK_MAX);
  // Leaving drops the stack in a pile.
  const held = [...p.books];
  lib.onLeave(p);
  assert.equal(p.books.length, 0);
  for (const b of held) assert.equal(lib.state[b][0], 0);
});

test('library: finishing a bookcase announces it', () => {
  const { lib, casts, player, goTo } = rig();
  const p = player(2);
  const c = BUILT.bookcases.findIndex((x) => x.kind === 'overdue');
  const cs = BUILT.bookcases[c];
  const need = BOOKS.filter((b) => HOME[b.id].c === c && !lib.preshelved.has(b.id)).map((b) => b.id);
  for (const b of need) {
    p.books.push(b);
    lib.state[b] = [1, p.id, p.books.length - 1];
  }
  goTo(p, cs.stand.x, cs.stand.z);
  for (const b of need) lib.place(p, b, c, HOME[b].s);
  assert.ok(casts.some((m) => m.t === 'event' && m.kind === 'lib.done' && m.data.c === c));
});
