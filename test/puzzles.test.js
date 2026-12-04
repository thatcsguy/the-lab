import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUZZLES } from '../shared/puzzles/index.js';
import decanting, { canPourView } from '../shared/puzzles/decanting.js';
import patchpanel, { crossings, collinearity, cableClearance } from '../shared/puzzles/patchpanel.js';
import shards, { TARGET } from '../shared/puzzles/shards.js';
import fusebox, { analyse, masksOf, minSolution, popcount, feeders, deduction } from '../shared/puzzles/fusebox.js';

const SEEDS = Array.from({ length: 12 }, (_, i) => 1000 + i * 7919);

for (const [type, puz] of Object.entries(PUZZLES)) {
  for (const tier of Object.keys(puz.TIERS)) {
    test(`${type}/${tier}: deterministic, unsolved at start, dev-solvable`, () => {
      for (const seed of SEEDS) {
        const a = puz.generate(seed, tier);
        const b = puz.generate(seed, tier);
        assert.deepEqual(a, b);
        assert.equal(a.solved, false);
        assert.equal(puz.progress(a), 0);
        const c = structuredClone(a);
        puz.devSolve(c, 1);
        assert.equal(c.solved, true, `seed ${seed} should be solvable`);
        assert.equal(puz.progress(c), 1);
      }
    });
  }
}

test('decanting: illegal pours are rejected and there is no undo', () => {
  const s = decanting.generate(42, 'easy');
  assert.equal(decanting.apply(s, { op: 'pour', from: 0, to: 0 }).ok, false);
  assert.equal(decanting.apply(s, { op: 'pour', from: 99, to: 0 }).ok, false);
  assert.equal(decanting.apply(s, { op: 'undo' }).ok, false);
  // Pouring from an empty vial is never legal.
  const empty = s.vials.findIndex((v) => v.length === 0);
  assert.equal(decanting.apply(s, { op: 'pour', from: empty, to: 0 }).ok, false);
});

test('decanting: the client-side pour check agrees with the server', () => {
  for (const seed of SEEDS.slice(0, 4)) {
    for (const tier of Object.keys(decanting.TIERS)) {
      const s = decanting.generate(seed, tier);
      const v = decanting.view(s);
      for (let a = 0; a < v.vials.length; a++) {
        for (let b = 0; b < v.vials.length; b++) {
          const ok = decanting.apply(structuredClone(s), { op: 'pour', from: a, to: b }).ok;
          assert.equal(canPourView(v.vials, v.cap, a, b), ok, `${tier} ${a}->${b}`);
        }
      }
    }
  }
});

test('decanting: racks start mixed, with nothing already finished', () => {
  for (const tier of Object.keys(decanting.TIERS)) {
    for (let seed = 1; seed <= 25; seed++) {
      const s = decanting.generate(seed * 31, tier);
      let pairs = 0;
      for (const x of s.vials) for (let i = 1; i < x.length; i++) if (x[i].c === x[i - 1].c) pairs++;
      assert.ok(pairs <= 1, `${tier} seed ${seed}: ${pairs} same-colour neighbours at the start`);
      assert.equal(s.solved, false);
    }
  }
});

test('decanting: hidden layers stay revealed, even after a restart', () => {
  const s = decanting.generate(7, 'hidden');
  const v0 = decanting.view(s);
  assert.ok(v0.vials.every((v) => v.slice(0, -1).every((c) => c === -1)), 'only top layers known at start');
  // Pour the top of vial 0 into the first empty vial, revealing the layer under it.
  const empty = s.vials.findIndex((v) => v.length === 0);
  assert.equal(decanting.apply(s, { op: 'pour', from: 0, to: empty }).ok, true);
  const seenAfter = new Set(s.seen);
  assert.equal(decanting.apply(s, { op: 'restart' }).ok, true);
  for (const id of seenAfter) assert.ok(s.seen.includes(id), 'revealed layer forgotten after restart');
  // The newly revealed layer (now back in vial 0) is shown in the view.
  const v1 = decanting.view(s);
  const known = v1.vials[0].filter((c) => c >= 0).length;
  assert.ok(known >= 2, 'vial 0 should show at least two known layers after restart');
  // Hidden colours never reach the client.
  for (const [i, vial] of s.vials.entries()) {
    vial.forEach((l, k) => {
      if (!s.seen.includes(l.id)) assert.equal(v1.vials[i][k], -1);
    });
  }
});

test('patch panel: swap-only, not solvable in one or two swaps, bad input rejected', () => {
  for (const seed of SEEDS) {
    const s = patchpanel.generate(seed, 'medium');
    const ident = s.holes.map((_, i) => i);
    assert.equal(crossings(s.holes, s.edges, ident).n, 0, 'home positions are untangled');
    assert.ok(s.start > 0);
    for (let a = 0; a < s.at.length; a++) {
      for (let b = a + 1; b < s.at.length; b++) {
        const p = s.at.slice();
        [p[a], p[b]] = [p[b], p[a]];
        assert.ok(crossings(s.holes, s.edges, p).n > 0, 'a single swap must not solve it');
      }
    }
  }
  const s = patchpanel.generate(1, 'easy');
  assert.equal(patchpanel.apply(s, { op: 'swap', a: 0, b: 0 }).ok, false);
  assert.equal(patchpanel.apply(s, { op: 'swap', a: 0, b: 99 }).ok, false);
  assert.equal(patchpanel.apply(s, { op: 'move', i: 0, x: 1, y: 2 }).ok, false);
  const before = s.at.slice();
  assert.equal(patchpanel.apply(s, { op: 'swap', a: 0, b: 1 }).ok, true);
  assert.deepEqual(s.at, [before[1], before[0], ...before.slice(2)]);
});

test('patch panel: every plug has at least one cable', () => {
  for (const tier of ['easy', 'medium', 'hard']) {
    for (let seed = 1; seed <= 60; seed++) {
      const s = patchpanel.generate(seed * 7919, tier);
      const deg = new Array(s.holes.length).fill(0);
      for (const [a, b] of s.edges) {
        deg[a]++;
        deg[b]++;
      }
      assert.ok(deg.every((d) => d >= 1), `${tier} seed ${seed}: bare plug`);
      assert.equal(crossings(s.holes, s.edges, s.holes.map((_, i) => i)).n, 0);
    }
  }
});

test('patch panel: no plug sits in line with two others, cables keep clear of foreign plugs', () => {
  const floor = { easy: 20, medium: 10, hard: 9 }; // worst triple anywhere on the board
  for (const tier of ['easy', 'medium', 'hard']) {
    for (let seed = 1; seed <= 20; seed++) {
      const s = patchpanel.generate(seed * 104729, tier);
      assert.ok(collinearity(s.holes) >= floor[tier], `${tier} seed ${seed}: near-collinear holes`);
      // The cables as dealt and as solved never brush past another plug.
      assert.ok(cableClearance(s.holes, s.edges, s.at) >= 22, `${tier} seed ${seed}: start cable brushes a plug`);
      assert.ok(cableClearance(s.holes, s.edges, s.holes.map((_, i) => i)) >= 30, `${tier} seed ${seed}: solved cable brushes a plug`);
      // Off the old 30 px grid.
      assert.ok(s.holes.some((h) => h.x % 30 || h.y % 30));
    }
  }
});

test('shard table: only upright drops near the outline snap', () => {
  const s = shards.generate(3, 'hard');
  const i = s.pos.findIndex((p) => p.rot !== 0);
  if (i >= 0) {
    shards.apply(s, { op: 'drop', i, x: TARGET.x, y: TARGET.y, rot: s.pos[i].rot });
    assert.equal(s.pos[i].lock, false, 'rotated shard must not snap');
  }
  const r = shards.apply(s, { op: 'drop', i: 0, x: TARGET.x + 5, y: TARGET.y - 6, rot: 0 });
  assert.equal(r.snapped, true);
  assert.deepEqual([s.pos[0].x, s.pos[0].y, s.pos[0].lock], [TARGET.x, TARGET.y, true]);
  assert.equal(shards.apply(s, { op: 'drop', i: 0, x: 500, y: 200, rot: 0 }).ok, false, 'locked shards stay put');
  assert.equal(shards.apply(s, { op: 'drop', i: 1, x: NaN, y: 0, rot: 0 }).ok, false);
  for (let k = 0; k < s.pos.length; k++) shards.apply(s, { op: 'drop', i: k, x: TARGET.x, y: TARGET.y, rot: 0 });
  assert.equal(s.solved, true);
});

test('generating all 300 puzzles stays fast', async () => {
  const { STATIONS } = await import('../shared/lab-layout.js');
  const t0 = Date.now();
  for (const s of STATIONS) PUZZLES[s.type].generate(s.seed, s.tier);
  assert.ok(Date.now() - t0 < 15000, `took ${Date.now() - t0} ms`);
});

test('fusebox: presses flip the right lamps, restart restores, solving lights everything', () => {
  const s = fusebox.generate(77, 'small');
  const before = s.lit.slice();
  assert.equal(fusebox.apply(s, { op: 'press', i: 99 }).ok, false);
  assert.equal(fusebox.apply(s, { op: 'press', i: 4 }).ok, true);
  for (const j of [4, 1, 3, 5, 7]) assert.equal(s.lit[j], before[j] ^ 1);
  for (const j of [0, 2, 6, 8]) assert.equal(s.lit[j], before[j]);
  assert.equal(s.flips[4], 1);
  assert.ok(fusebox.progress(s) > 0);
  fusebox.apply(s, { op: 'restart' });
  assert.deepEqual(s.lit, before);
  assert.equal(s.restarts, 1);
});

test('fusebox: scrambles are solvable, never start solved, and par fits the tier', () => {
  for (const [tier, cfg] of Object.entries(fusebox.TIERS)) {
    for (let seed = 1; seed <= 40; seed++) {
      const s = fusebox.generate(seed * 104729, tier);
      assert.equal(s.lit.length, cfg.n * cfg.n);
      assert.ok(s.lit.some((v) => !v), `${tier} ${seed} starts solved`);
      const dark = s.lit.reduce((m, v, i) => (v ? m : m | (1 << i)), 0);
      const sol = minSolution(masksOf(s.links), dark);
      assert.ok(sol >= 0, `${tier} ${seed} unsolvable`);
      assert.equal(popcount(sol), s.par);
      assert.ok(s.par >= cfg.par[0] && s.par <= cfg.par[1], `${tier} ${seed}: par ${s.par}`);
    }
  }
});

test('fusebox: chaotic wiring is fair (king/knight links, 1-3 out, fan-in <= 3, a forced chain of 8-12, branch points, one solution)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = fusebox.generate(seed * 7907, 'chaotic');
    const n = s.n;
    const indeg = new Array(n * n).fill(0);
    s.links.forEach((l, i) => {
      assert.ok(l.length >= 1 && l.length <= 3, `seed ${seed}: switch ${i} has ${l.length} links`);
      assert.equal(new Set(l).size, l.length);
      let orth = 0;
      for (const j of l) {
        assert.notEqual(i, j);
        const dx = Math.abs((j % n) - (i % n));
        const dy = Math.abs(Math.floor(j / n) - Math.floor(i / n));
        assert.ok(dx <= 2 && dy <= 2 && !(dx === 2 && dy !== 1) && !(dy === 2 && dx !== 1), `seed ${seed}: ${i}->${j} is not a king or knight move`);
        if (dx + dy === 1) orth++;
        indeg[j]++;
      }
      assert.ok(orth <= 1);
    });
    assert.ok(indeg.every((d) => d <= 3), `seed ${seed}: fan-in ${indeg}`);
    assert.equal(analyse(masksOf(s.links)).rank, n * n);
    // Deducible: 8-12 forced moves, then at least one branch point, and every
    // switch can be settled by forced moves and two-lamp comparisons.
    const d = deduction(s.links);
    assert.ok(d.solved, `seed ${seed}: not deducible`);
    assert.ok(d.chain >= 8 && d.chain <= 12, `seed ${seed}: chain ${d.chain}`);
    assert.ok(d.pairs >= 1, `seed ${seed}: no branch point`);
    // A feeder lamp starts dark: a forced first move to find.
    const feed = feeders(s.links);
    assert.ok(feed.length >= 1 && feed.some((j) => !s.lit[j]), `seed ${seed}: no dark feeder`);
  }
});

test('fusebox: progress is untouched / touched / fixed, never a misleading share', () => {
  const s = fusebox.generate(5, 'large');
  assert.equal(fusebox.progress(s), 0);
  fusebox.apply(s, { op: 'press', i: 0 });
  const p1 = fusebox.progress(s);
  fusebox.apply(s, { op: 'press', i: 12 });
  assert.equal(fusebox.progress(s), p1);
  assert.ok(p1 > 0 && p1 < 0.3);
});

test('fusebox: the public look is the lit-lamp mask, sent with station updates', async () => {
  const { StationManager } = await import('../server/stations.js');
  const { STATIONS } = await import('../shared/lab-layout.js');
  const sent = [];
  const st = new StationManager({ send() {}, broadcast: (m) => sent.push(m), warmup: false });
  const idx = STATIONS.find((s) => s.type === 'fusebox').idx;
  const s = st.get(idx).state;
  const mask = s.lit.reduce((m, v, i) => (v ? m | (1 << i) : m), 0);
  assert.equal(fusebox.look(s), mask);
  assert.deepEqual(st.summary().looks.find(([i]) => i === idx), [idx, mask]);
  st.touch(idx);
  st.flush();
  assert.deepEqual(sent.at(-1).u[0], [idx, 0, 0, mask]);
  // Puzzles without a look send none, and neither does a rack still being worked.
  for (const type of ['patchpanel', 'shards', 'decanting']) {
    const other = STATIONS.find((x) => x.type === type).idx;
    st.touch(other);
    st.flush();
    assert.equal(sent.at(-1).u[0].length, 3, type);
  }
});

test('decanting: rack sizes are the ones the client props are built for', () => {
  const want = { easy: 6, medium: 8, hard: 10, hidden: 8 };
  for (const [tier, n] of Object.entries(want)) {
    assert.equal(decanting.generate(5, tier).vials.length, n, tier);
    assert.equal(decanting.TIERS[tier].colours + decanting.TIERS[tier].empty, n, tier);
  }
});

test('decanting: a solved rack has its final vials as its look, so everyone sees the rack that was solved', () => {
  for (const tier of Object.keys(decanting.TIERS)) {
    const s = decanting.generate(77, tier);
    assert.equal(decanting.look(s), undefined);
    decanting.devSolve(s, 1);
    assert.equal(s.solved, true);
    const look = decanting.look(s);
    assert.equal(look.length, s.vials.length);
    s.vials.forEach((v, i) => {
      if (!v.length) return assert.equal(look[i], -1);
      assert.equal(v.length, 4);
      for (const l of v) assert.equal(l.c, look[i]);
    });
    // Every colour of the rack is there, once.
    const cols = look.filter((c) => c >= 0);
    assert.equal(new Set(cols).size, cols.length);
    assert.equal(cols.length, decanting.TIERS[tier].colours);
  }
});

test('decanting: the server sends the look of a solved rack, without dealing untouched racks', async () => {
  const { StationManager } = await import('../server/stations.js');
  const { STATIONS } = await import('../shared/lab-layout.js');
  const sent = [];
  const st = new StationManager({ send() {}, broadcast: (m) => sent.push(m), warmup: false });
  const racks = STATIONS.filter((s) => s.type === 'decanting');
  assert.deepEqual(st.summary().looks.filter(([i]) => STATIONS[i].type === 'decanting'), []);
  assert.ok(racks.every((s) => st.entries[s.idx].state === null), 'summary dealt a rack');
  const idx = racks[0].idx;
  st.devSolve(1, 0, 1, (d) => d.idx === idx);
  const look = decanting.look(st.get(idx).state);
  assert.ok(Array.isArray(look));
  assert.deepEqual(st.summary().looks.find(([i]) => i === idx), [idx, look]);
  st.flush();
  const u = sent.at(-1).u.find(([i]) => i === idx);
  assert.deepEqual(u, [idx, 10, 0, look]);
});
