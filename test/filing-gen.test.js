import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT } from '../shared/lab-layout.js';
import { generateFiling, uniqueRule, fits } from '../server/filing-gen.js';
import { slotCount, compOf } from '../shared/filing/cabinet.js';
import { A } from '../shared/filing/items.js';

const SEEDS = [...Array(20)].map((_, i) => `seed-${i}`);

test('filing: 13 cabinets, every slot filled exactly once by examples plus loose items', () => {
  for (const seed of SEEDS) {
    const g = generateFiling(seed, BUILT.cabinets, BUILT.itemSpots.length);
    assert.equal(g.cabs.length, BUILT.cabinets.length);
    assert.equal(g.items.filter((it) => it.example < 0).length, BUILT.itemSpots.length);
    g.cabs.forEach((cab, c) => {
      const mine = g.items.filter((it) => it.cab === c);
      assert.equal(mine.length, slotCount(cab.grid), `${seed} ${cab.id}`);
      // Every compartment's capacity matches the items that belong in it.
      for (let comp = 0; comp < cab.grid.R * cab.grid.C; comp++) {
        const cap = [...Array(slotCount(cab.grid)).keys()].filter((s) => compOf(cab.grid, s) === comp).length;
        assert.equal(mine.filter((it) => it.comp === comp).length, cap);
      }
      // Examples sit in slots of their own compartment, one per slot.
      const ex = mine.filter((it) => it.example >= 0);
      assert.equal(new Set(ex.map((it) => it.example)).size, ex.length);
      for (const it of ex) assert.equal(compOf(cab.grid, it.example), it.comp);
    });
  }
});

test('filing: no two cabinets of a tier share a rule; every livery is unique', () => {
  for (const seed of SEEDS) {
    const g = generateFiling(seed, BUILT.cabinets, BUILT.itemSpots.length);
    const rules = g.cabs.map((c) => `${c.tier}:${c.rule.row}|${c.rule.col}`);
    assert.equal(new Set(rules).size, rules.length, seed);
    assert.equal(new Set(g.cabs.map((c) => c.livery)).size, g.cabs.length);
  }
});

test('filing: from the examples alone, exactly one rule fits (tiers B to D)', () => {
  for (const seed of SEEDS) {
    const g = generateFiling(seed, BUILT.cabinets, BUILT.itemSpots.length);
    g.cabs.forEach((cab, c) => {
      if (cab.tier === 'A') {
        assert.ok(cab.hint && cab.hint.vals.length === 3, 'tier A shows its rule on the cabinet');
        return;
      }
      const ex = g.items.filter((it) => it.cab === c && it.example >= 0).map((it) => ({ comp: it.comp, a: it.a }));
      assert.ok(uniqueRule(cab.grid, ex, cab.rule.row, cab.rule.col), `${seed} ${cab.id} is ambiguous`);
    });
  }
});

test('filing: loose items only use values the examples show, and fit only their own compartment', () => {
  const g = generateFiling('lab-v2', BUILT.cabinets, BUILT.itemSpots.length);
  g.items.forEach((it, i) => {
    const cab = g.cabs[it.cab];
    if (cab.rule.row) assert.ok(cab.rule.rowVals.includes(it.a[A[cab.rule.row]]));
    if (cab.rule.col) assert.ok(cab.rule.colVals.includes(it.a[A[cab.rule.col]]));
    for (let s = 0; s < slotCount(cab.grid); s++) assert.equal(fits(g, i, it.cab, s), compOf(cab.grid, s) === it.comp);
    const other = (it.cab + 1) % g.cabs.length;
    assert.equal(fits(g, i, other, 0), false);
  });
});

test('filing: deterministic', () => {
  const a = generateFiling('x', BUILT.cabinets, BUILT.itemSpots.length);
  const b = generateFiling('x', BUILT.cabinets, BUILT.itemSpots.length);
  assert.deepEqual(a, b);
});
