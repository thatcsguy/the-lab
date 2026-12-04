// Bookcase geometry, shared by the layout, the server and the client.
//
// A case faces local +z, sits on the floor, centred on x = 0. Shelf rows are
// numbered from the top. A field's bookcase gives each of its series one row,
// volumes left to right in order, each volume its own slot sized to that
// book, with a brass bookend after the last one. A staging trolley has two
// tiers of evenly spaced slots that take any book and judge nothing.
import { BOOKS, SERIES, FIELD_SERIES, FIELDS } from './catalogue.js';

export const CASE_DIMS = {
  field: { w: 1.1, d: 0.38, h: 2.45, rows: 5 },
  overdue: { w: 0.95, d: 0.34, h: 1.55, rows: 3 },
  trolley: { w: 1.3, d: 0.5, h: 1.0, rows: 2 },
};

export const PLINTH = { field: 0.1, overdue: 0.1, trolley: 0.12 };
export const CROWN = { field: 0.36, overdue: 0.3, trolley: 0.18 };
export const SHELF_T = 0.025;
export const SIDE = 0.05; // side panel thickness
export const STACK_MAX = 5; // books you can carry at once
// Books lying loose or carried are drawn this much bigger than on a shelf, so
// they read from across the room. Pile heights on the server use it too.
export const LOOSE_SCALE = 2;
// Books lying within this of each other (centre to centre) are one pile.
export const PILE_R = 0.16;

// How far in front of the case face the player stands.
export const CASE_STAND = 0.95;

export function innerOf(kind) {
  const D = CASE_DIMS[kind];
  return { x0: -D.w / 2 + SIDE, x1: D.w / 2 - SIDE, y0: PLINTH[kind], y1: D.h - CROWN[kind] };
}

export function rowPitch(kind) {
  const I = innerOf(kind);
  return (I.y1 - I.y0) / CASE_DIMS[kind].rows;
}

// Top surface of shelf row r (where books stand).
export function rowY(kind, r) {
  const I = innerOf(kind);
  return I.y1 - (r + 1) * rowPitch(kind) + SHELF_T;
}

// Slots for a case: [{ row, x, w, home }], home = the book that belongs there (-1 = any).
export function caseSlots(spec) {
  const I = innerOf(spec.kind);
  const out = [];
  if (spec.kind === 'trolley') {
    const pitch = 0.072;
    const n = Math.floor((I.x1 - I.x0 - 0.04) / pitch);
    const x0 = (I.x0 + I.x1) / 2 - (n * pitch) / 2;
    for (let r = 0; r < CASE_DIMS.trolley.rows; r++) for (let k = 0; k < n; k++) out.push({ row: r, x: x0 + (k + 0.5) * pitch, w: pitch, home: -1 });
    return out;
  }
  FIELD_SERIES[spec.field].forEach((si, r) => {
    let x = I.x0 + 0.03;
    for (const b of SERIES[si].books) {
      const t = BOOKS[b].t;
      out.push({ row: r, x: x + t / 2, w: t, home: b });
      x += t + 0.004;
    }
  });
  return out;
}

// Where the bookend stands on each row (right after the last slot), case-local x.
export function bookendX(slots, row) {
  let x = -Infinity;
  for (const s of slots) if (s.row === row) x = Math.max(x, s.x + s.w / 2);
  return x + 0.012;
}

// Book pose on a shelf, case-local: base centre of the book. Spines face out.
export function slotLocal(spec, slot, book) {
  const D = CASE_DIMS[spec.kind];
  const b = BOOKS[book];
  return { x: slot.x, y: rowY(spec.kind, slot.row), z: D.d / 2 - 0.025 - b.d / 2 };
}

export function fieldOfCase(spec) {
  return spec.kind === 'trolley' ? null : FIELDS[spec.field];
}
