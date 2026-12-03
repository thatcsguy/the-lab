// Filing cabinet geometry, shared by the layout, the server and the client.
//
// A cabinet faces local +z, sits on the floor, centred on x = 0. Its front is
// a grid of physical slots PR rows x PC columns (row 0 at the top). Slots are
// grouped into compartments, R x C of them, and the doctor's rule decides
// which compartment an item belongs in. Any free slot of the right
// compartment is correct.
//
//   kind 'row'   each shelf is a compartment        (R = PR, C = 1)
//   kind 'col'   each vertical bay is a compartment (R = 1, C = PC)
//   kind 'cell'  cubbies of 2 slots side by side    (R = PR, C = PC / 2)

export const CAB_DIMS = {
  A: { w: 1.8, d: 0.55, h: 2.1 },
  B: { w: 1.8, d: 0.55, h: 2.1 },
  C: { w: 2.0, d: 0.55, h: 2.1 },
  D: { w: 2.6, d: 0.6, h: 2.3 },
};

// How far in front of the cabinet face the player stands.
export const CAB_STAND = 1.25;

export const PLINTH = 0.22; // bottom shelf height
export const CROWN = 0.3; // space above the top row (the pediment)
export const SHELF_T = 0.03;

export function makeGrid(tier, kind, nRows, nCols) {
  if (kind === 'row') return { kind, PR: nRows, PC: tier === 'A' ? 3 : 4, R: nRows, C: 1 };
  if (kind === 'col') return { kind, PR: 4, PC: nCols, R: 1, C: nCols };
  return { kind: 'cell', PR: nRows, PC: nCols * 2, R: nRows, C: nCols };
}

export function slotCount(g) {
  return g.PR * g.PC;
}

export function compOf(g, s) {
  const r = Math.floor(s / g.PC);
  const c = s % g.PC;
  if (g.kind === 'row') return r;
  if (g.kind === 'col') return c;
  return r * g.C + Math.floor(c / 2);
}

export function compRC(g, comp) {
  return [Math.floor(comp / g.C), comp % g.C];
}

// Inner box of the cabinet front.
export function inner(dims) {
  return { x0: -dims.w / 2 + 0.07, x1: dims.w / 2 - 0.07, y0: PLINTH, y1: dims.h - CROWN };
}

export function rowHeight(g, dims) {
  const I = inner(dims);
  return (I.y1 - I.y0) / g.PR;
}

// Slot position (where an item's base sits), cabinet-local.
export function slotLocal(g, dims, s) {
  const I = inner(dims);
  const r = Math.floor(s / g.PC);
  const c = s % g.PC;
  const rh = (I.y1 - I.y0) / g.PR;
  const y = I.y1 - (r + 1) * rh + SHELF_T;
  let x;
  if (g.kind === 'cell') {
    // Cubbies: two slots per cubby, a divider between cubbies.
    const cw = (I.x1 - I.x0) / g.C;
    const cc = Math.floor(c / 2);
    x = I.x0 + cw * cc + cw * (c % 2 === 0 ? 0.3 : 0.7);
  } else {
    const sw = (I.x1 - I.x0) / g.PC;
    x = I.x0 + sw * (c + 0.5);
  }
  return { x, y, z: 0.02 };
}

// The rectangle of a compartment on the cabinet face (for picking), local.
export function compRect(g, dims, comp) {
  const I = inner(dims);
  const [cr, cc] = compRC(g, comp);
  const rh = (I.y1 - I.y0) / g.PR;
  if (g.kind === 'row') return { x0: I.x0, x1: I.x1, y0: I.y1 - (cr + 1) * rh, y1: I.y1 - cr * rh };
  if (g.kind === 'col') {
    const sw = (I.x1 - I.x0) / g.PC;
    return { x0: I.x0 + cc * sw, x1: I.x0 + (cc + 1) * sw, y0: I.y0, y1: I.y1 };
  }
  const cw = (I.x1 - I.x0) / g.C;
  return { x0: I.x0 + cc * cw, x1: I.x0 + (cc + 1) * cw, y0: I.y1 - (cr + 1) * rh, y1: I.y1 - cr * rh };
}

export function slotsOfComp(g, comp) {
  const out = [];
  for (let s = 0; s < slotCount(g); s++) if (compOf(g, s) === comp) out.push(s);
  return out;
}
