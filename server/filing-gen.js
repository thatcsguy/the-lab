// Generates the Doctor's filing system: a sorting rule for every cabinet, the
// example items already shelved, and the loose items scattered round the lab.
// Server only: the rules never go over the wire. Players work them out from
// the examples (and, on the simplest cabinets, from how the cabinet is built).
//
// Tiers:
//   A  one rule, 3 shelves, 1 example each, plus a structural hint
//   B  one rule, 3 or 4 compartments (shelves or bays), 2 examples each that
//      differ in everything except the thing that matters
//   C  two rules nested: rows x columns of cubbies, top row + left column shown
//   D  the master cabinet: as C but bigger, with a red herring
import { rng, hashString } from '../shared/rng.js';
import { ATTRS, A, VALUES } from '../shared/filing/items.js';
import { makeGrid, slotCount, compOf, compRC, slotsOfComp } from '../shared/filing/cabinet.js';

const RULES = {
  A: [['size', null], ['stopper', null], ['shape', null], ['necks', null]],
  B: [['liquid', null], ['stopper', null], ['shape', null], ['size', null], ['necks', null]],
  C: [['stopper', 'size'], ['shape', 'necks'], ['liquid', 'shape']],
  D: [['liquid', 'necks']],
};

const randomItem = (r) => ATTRS.map((a) => r.int(VALUES[a]));

// cabinets: BUILT.cabinets (tier, id); spots: number of loose item spots.
export function generateFiling(seed, cabinets, spots) {
  const r = rng(hashString(`${seed}:filing`));
  const pools = Object.fromEntries(Object.entries(RULES).map(([t, list]) => [t, r.shuffle([...list])]));
  const cabs = [];
  const items = []; // { a: [shape,size,stopper,necks,liquid,livery], cab, comp, example: slot | -1 }
  cabinets.forEach((c, ci) => {
    const [rowAttr, colAttr] = pools[c.tier].shift();
    const cab = makeCabinet(r, c, ci, rowAttr, colAttr);
    cabs.push(cab);
    for (const it of cab.items) items.push({ ...it, cab: ci });
    delete cab.items;
  });
  const loose = items.filter((it) => it.example < 0).length;
  if (loose !== spots) throw new Error(`filing: ${loose} loose items but ${spots} spots in the layout`);
  return { cabs, items };
}

function makeCabinet(r, c, ci, rowAttr, colAttr) {
  // Which way the compartments run.
  let kind;
  if (c.tier === 'A') kind = 'row';
  else if (c.tier === 'B') kind = ci % 2 === 0 ? 'row' : 'col';
  else kind = 'cell';
  const attrR = kind === 'col' ? null : rowAttr;
  const attrC = kind === 'col' ? rowAttr : colAttr;
  const nCats = (attr, want) => Math.min(VALUES[attr], want);
  let nRows = 1;
  let nCols = 1;
  if (kind === 'row') nRows = c.tier === 'A' ? 3 : nCats(attrR, 4);
  else if (kind === 'col') nCols = nCats(attrC, 4);
  else {
    nRows = c.tier === 'D' ? 4 : 3;
    nCols = 3;
  }
  const grid = makeGrid(c.tier, kind, nRows, nCols);
  const rowVals = attrR ? r.shuffle([...Array(VALUES[attrR]).keys()]).slice(0, grid.R) : [null];
  const colVals = attrC ? r.shuffle([...Array(VALUES[attrC]).keys()]).slice(0, grid.C) : [null];
  // Size runs small to large down a size-sorted cabinet: easier to read and feels right.
  if (attrR === 'size') rowVals.sort((a, b) => a - b);
  if (attrC === 'size') colVals.sort((a, b) => a - b);
  if (attrC === 'necks') colVals.sort((a, b) => a - b);
  if (attrR === 'necks') rowVals.sort((a, b) => a - b);

  const herring = c.tier === 'D';
  const make = (comp) => {
    const [cr, cc] = compRC(grid, comp);
    const a = randomItem(r);
    if (herring && r() < 0.6) a[A.liquid] = a[A.stopper];
    if (attrR) a[A[attrR]] = rowVals[cr];
    if (attrC) a[A[attrC]] = colVals[cc];
    a.push(ci); // livery
    return a;
  };

  // Which compartments get examples.
  const nComp = grid.R * grid.C;
  let exComps = [];
  if (c.tier === 'A') exComps = [...Array(nComp).keys()];
  else if (c.tier === 'B') exComps = [...Array(nComp).keys()].flatMap((k) => [k, k]);
  else {
    for (let cc = 0; cc < grid.C; cc++) exComps.push(cc); // top row
    for (let cr = 1; cr < grid.R; cr++) exComps.push(cr * grid.C); // left column
    if (c.tier === 'D') exComps.push((1 + r.int(grid.R - 1)) * grid.C + 1 + r.int(grid.C - 1));
  }

  let examples = null;
  for (let tries = 0; tries < 2000 && !examples; tries++) {
    const ex = exComps.map((comp) => ({ comp, a: make(comp) }));
    if (c.tier === 'B') {
      // The two examples in a compartment differ in every attribute but the rule.
      for (let k = 0; k < ex.length; k += 2) {
        for (const at of ATTRS) {
          if (at === rowAttr) continue;
          while (ex[k + 1].a[A[at]] === ex[k].a[A[at]]) ex[k + 1].a[A[at]] = r.int(VALUES[at]);
        }
      }
    }
    if (c.tier === 'A' || uniqueRule(grid, ex, attrR, attrC)) examples = ex;
  }
  if (!examples) throw new Error(`filing: could not make ${c.id} unambiguous`);

  // Place examples in random free slots of their compartment, then fill the rest with loose items.
  const free = new Map();
  for (let comp = 0; comp < nComp; comp++) free.set(comp, r.shuffle(slotsOfComp(grid, comp)));
  const items = [];
  for (const e of examples) items.push({ a: e.a, comp: e.comp, example: free.get(e.comp).pop() });
  for (let comp = 0; comp < nComp; comp++) {
    for (const _ of free.get(comp)) items.push({ a: make(comp), comp, example: -1 });
  }
  if (items.length !== slotCount(grid)) throw new Error('filing: slot count mismatch');
  let hint = null;
  if (c.tier === 'A') hint = { attr: rowAttr, vals: rowVals };
  return { id: c.id, tier: c.tier, livery: ci, grid, hint, rule: { row: attrR, col: attrC, rowVals, colVals }, items };
}

// Does exactly one hypothesis (row attr, col attr) explain where the examples sit?
// Only hypotheses that fit the cabinet's build are considered (a shelf-only
// cabinet has no column rule, and so on).
export function uniqueRule(grid, ex, trueR, trueC) {
  const opts = (want) => (want ? ATTRS : [null]);
  let count = 0;
  let found = null;
  for (const hr of opts(trueR)) {
    for (const hc of opts(trueC)) {
      if (hr && hr === hc) continue;
      if (consistent(grid, ex, hr, hc)) {
        count++;
        found = [hr, hc];
      }
    }
  }
  return count === 1 && found[0] === trueR && found[1] === trueC;
}

function consistent(grid, ex, hr, hc) {
  for (const [attr, axis] of [
    [hr, 0],
    [hc, 1],
  ]) {
    const v2i = new Map();
    const i2v = new Map();
    for (const e of ex) {
      const idx = compRC(grid, e.comp)[axis];
      const v = attr ? e.a[A[attr]] : 0;
      if (v2i.has(v) && v2i.get(v) !== idx) return false;
      if (i2v.has(idx) && i2v.get(idx) !== v) return false;
      v2i.set(v, idx);
      i2v.set(idx, v);
    }
  }
  return true;
}

// Where an item belongs: the compartment of cabinet `cab` whose values match.
export function fits(gen, itemIdx, cabIdx, slot) {
  const it = gen.items[itemIdx];
  if (it.cab !== cabIdx) return false;
  const cab = gen.cabs[cabIdx];
  return compOf(cab.grid, slot) === it.comp;
}
