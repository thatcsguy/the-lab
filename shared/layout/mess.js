// The mess generator: turns LAYOUT (lab.js) into one big disorganised lab.
// Puzzle stations land in small clusters of 1 to 4 of a kind on assorted,
// slightly crooked furniture, mixed in with each other, partition baffles,
// shelving, filing cabinets, junk piles and floor litter. Pure and
// deterministic: the server and every client get exactly the same room.
//
// Each stage draws from its own random stream, so tuning one stage doesn't
// reshuffle the others.
import { rng, hashString } from '../rng.js';
import { Grid, flood } from './grid.js';
import { TEMPLATES, pinwheel, standFor, FUSE } from './templates.js';
import { CAB_DIMS, CAB_STAND } from '../filing/cabinet.js';
import { CASE_DIMS, CASE_STAND } from '../library/shelf.js';
import { FIELDS, BOOKS, SERIES } from '../library/catalogue.js';

const PLAYER_PAD = 0.4; // player radius plus a little slack
const SPAWN_CLEAR = 4.5;

const SOLID = {
  barrel: { w: 0.7, d: 0.7, h: 0.95 },
  crate: { w: 0.85, d: 0.85, h: 0.8 },
  crateStack: { w: 0.9, d: 0.9, h: 1.55 },
  boxPile: { w: 1.1, d: 0.9, h: 0.75 },
  trolley: { w: 1.1, d: 0.6, h: 0.9 },
  spool: { w: 0.95, d: 0.95, h: 0.55 },
  glassBin: { w: 0.65, d: 0.65, h: 0.9 },
  vat: { w: 1.5, d: 1.5, h: 1.2 },
  cableReel: { w: 1.3, d: 0.9, h: 1.2 },
  toppledShelf: { w: 2.2, d: 0.55, h: 0.5 },
  pallet: { w: 1.2, d: 1.0, h: 0.16 },
  drum: { w: 0.62, d: 0.62, h: 0.9 },
  stool: { w: 0.45, d: 0.45, h: 0.62 },
};
const SOLID_WEIGHTS = [
  ['barrel', 3], ['crate', 3], ['crateStack', 2], ['boxPile', 3], ['trolley', 2], ['spool', 1], ['glassBin', 1],
  ['vat', 1], ['cableReel', 1], ['toppledShelf', 1], ['pallet', 2], ['drum', 2], ['stool', 2],
];
const PILE_KINDS = ['crate', 'boxPile', 'barrel', 'drum', 'crate', 'pallet'];
const SOFT_WEIGHTS = [
  ['puddle', 5], ['cableHeap', 3], ['bucket', 2], ['paper', 6], ['stool', 1], ['glassBits', 3], ['rag', 2], ['cone', 1], ['bottle', 3],
];
// Places items can sit on top of.
const TOPS = new Set(['crate', 'crateStack', 'boxPile', 'pallet', 'drum', 'barrel', 'trolley']);

// The monster's slab and machine, relative to LAYOUT.landmarks.monster.
// Dais to jar rack 1.55 m; the console stands off the south-east corner: you
// can walk all the way round. The dais and the rack are taller than they look
// (the body on top, the jars) so nobody hops up and stands on the patient.
export const MONSTER_PARTS = [
  { id: 'slab', type: 'slab', x: 0, z: 0, w: 6.2, d: 3.1, h: 1.6 }, // the dais and the slab on it
  { id: 'pylon-w', type: 'pylon', x: -3.8, z: -3.0, w: 1.2, d: 1.2, h: 4.6 },
  { id: 'pylon-e', type: 'pylon', x: 3.8, z: -3.0, w: 1.2, d: 1.2, h: 4.6 },
  { id: 'jars', type: 'jarRack', x: 0, z: -3.4, w: 3.6, d: 0.6, h: 1.5 },
  { id: 'console', type: 'switchConsole', x: 4.3, z: 2.0, w: 0.7, d: 1.1, h: 1.4 },
];

function pickWeighted(r, list) {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [k, w] of list) if ((x -= w) < 0) return k;
  return list[list.length - 1][0];
}

// Local -> world for a cluster at (X, Z) turned by R.
function xf(X, Z, R, x, z) {
  const c = Math.cos(R);
  const s = Math.sin(R);
  return [X + x * c + z * s, Z - x * s + z * c];
}

function inRect(rect, x, z, pad = 0) {
  return x >= rect.minX - pad && x <= rect.maxX + pad && z >= rect.minZ - pad && z <= rect.maxZ + pad;
}

// Does the segment a-b cross the axis-aligned footprint of f (x/z centre, w/d)?
function segHitsBox(ax, az, bx, bz, f, pad = 0) {
  let t0 = 0;
  let t1 = 1;
  const d = [bx - ax, bz - az];
  const lo = [f.x - f.w / 2 - pad, f.z - f.d / 2 - pad];
  const hi = [f.x + f.w / 2 + pad, f.z + f.d / 2 + pad];
  const o = [ax, az];
  for (let k = 0; k < 2; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] < lo[k] || o[k] > hi[k]) return false;
      continue;
    }
    let ta = (lo[k] - o[k]) / d[k];
    let tb = (hi[k] - o[k]) / d[k];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

export function generateMess(L) {
  const room = L.room;
  const grid = new Grid(room);
  const core = grid.layer(); // furniture footprints
  const resv = grid.layer(); // stand pads and cabinet aprons: keep clear
  const hub = L.hub.rect;
  const spawn = L.spawn;
  const S = (name) => rng(hashString(`${L.seed}:${name}`));

  const furniture = [];
  const decor = [];
  const clusters = [];
  const stations = [];
  const cabinets = [];

  const addFurn = (f) => {
    furniture.push(f);
    grid.mark(core, f);
    return f;
  };

  // ---- 1. Hub walls, hub props, landmarks ---------------------------------
  const addWall = (w, prefix) => {
    const along = w.x === undefined ? 'x' : 'z';
    const fixed = along === 'x' ? w.z : w.x;
    const gaps = [...(w.doors ?? [])].sort((a, b) => a - b).map((c) => [c - w.doorWidth / 2, c + w.doorWidth / 2]);
    let start = w.from;
    const segs = [];
    for (const [g0, g1] of gaps) {
      if (g0 > start) segs.push([start, g0]);
      start = Math.max(start, g1);
    }
    if (start < w.to) segs.push([start, w.to]);
    for (const [a, b] of segs) {
      const len = b - a;
      const mid = (a + b) / 2;
      addFurn({
        id: `${prefix}-${furniture.length}`,
        type: 'wall',
        x: along === 'x' ? mid : fixed,
        z: along === 'x' ? fixed : mid,
        w: along === 'x' ? len : L.wallThickness,
        d: along === 'x' ? L.wallThickness : len,
        h: L.wallHeight,
      });
    }
  };
  for (const w of L.walls) addWall(w, 'wall');
  for (const p of L.props ?? []) addFurn({ ...p });

  const LM = L.landmarks;
  decor.push({ kind: 'megaVat', x: LM.megaVat.x, z: LM.megaVat.z, ry: 0 });
  addFurn({ id: 'megavat', type: 'vat', x: LM.megaVat.x, z: LM.megaVat.z, w: 3.4, d: 3.4, h: 3, render: false });
  decor.push({ kind: 'serverTower', x: LM.serverTower.x, z: LM.serverTower.z, ry: 0 });
  addFurn({ id: 'tower', type: 'tower', x: LM.serverTower.x, z: LM.serverTower.z, w: 2.2, d: 2.2, h: 4, render: false });
  // The bank of work lights hangs under the ceiling: decor only.
  if (LM.workLights) decor.push({ kind: 'workLights', ...LM.workLights, ry: 0 });
  // The kiln hangs from the ceiling: rendered, but no floor footprint.
  furniture.push({ id: 'kiln', type: 'kiln', x: LM.kiln.x, z: LM.kiln.z, w: 0.01, d: 0.01, h: 0, collide: false });

  // Keep the kiln's pinwheel spot clear until the clusters go down.
  const kilnPad = { x: LM.kiln.x, z: LM.kiln.z, w: 6, d: 6 };
  grid.mark(resv, kilnPad);

  // The monster on its slab, the machine round it (public/js/monster.js draws
  // it all). Colliders only; the pad keeps a walkway all the way round.
  if (LM.monster) {
    const M = LM.monster;
    for (const p of MONSTER_PARTS) addFurn({ ...p, id: `monster-${p.id}`, x: M.x + p.x, z: M.z + p.z, render: false });
    grid.mark(resv, M.pad);
    // A clear sightline about 3 m wide from the break room's open west side
    // to the slab, so you see him the moment you step out.
    const a = { x: hub.minX + 1.5, z: (hub.minZ + 20) / 2 };
    const b = { x: M.pad.x - M.pad.w / 2 + 1, z: M.pad.z + M.pad.d / 2 - 1 };
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.2);
    for (let i = 0; i <= n; i++) grid.mark(resv, { x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n, w: 2.6, d: 2.6 });
  }

  // ---- 1b. The Reading Room ------------------------------------------------
  const bookcases = [];
  const libRoom = L.library.rect;
  {
    const LIB = L.library;
    for (const w of LIB.walls) addWall(w, 'libwall');
    const addCase = (spec, x, z, ry) => {
      const D = CASE_DIMS[spec.kind];
      const k = D.d / 2 + CASE_STAND;
      const id = spec.kind === 'trolley' ? `trolley-${bookcases.length + 1}` : `case-${FIELDS[spec.field].id}`;
      const c = { id, idx: bookcases.length, ...spec, x, z, ry, w: D.w, d: D.d, h: D.h, stand: { x: x + Math.sin(ry) * k, z: z + Math.cos(ry) * k, yaw: ry } };
      bookcases.push(c);
      addFurn({ id, type: spec.kind === 'trolley' ? 'trolley' : 'bookcase', x, z, w: D.w, d: D.d, h: D.h, ry, render: false });
    };
    const fields = FIELDS.map((f, i) => i).filter((i) => !FIELDS[i].overdue);
    fields.forEach((f, i) => addCase({ kind: 'field', field: f }, LIB.shelfWall.x0 + i * LIB.shelfWall.pitch, LIB.shelfWall.z - 0.13 - CASE_DIMS.field.d / 2, Math.PI));
    const od = FIELDS.findIndex((f) => f.overdue);
    addCase({ kind: 'overdue', field: od }, LIB.overdue.x - 0.13 - CASE_DIMS.overdue.d / 2, LIB.overdue.z, -Math.PI / 2);
    for (const t of LIB.trolleys) addCase({ kind: 'trolley' }, t.x, t.z, t.ry);
    for (const [i, t] of LIB.tables.entries()) addFurn({ id: `readtable-${i}`, type: 'readingTable', x: t.x, z: t.z, w: t.w, d: t.d, h: 0.78, render: false });
    // Nothing else gets built in here.
    grid.mark(resv, { x: (libRoom.minX + libRoom.maxX) / 2, z: (libRoom.minZ + libRoom.maxZ) / 2, w: libRoom.maxX - libRoom.minX, d: libRoom.maxZ - libRoom.minZ }, 0.4);
  }

  // ---- 2. Baffles and shelf runs -------------------------------------------
  {
    const r = S('baffles');
    const B = L.mess.baffles;
    let made = 0;
    let stubs = 0;
    for (let tries = 0; made < B.count && tries < 2000; tries++) {
      const len = r.float(B.len[0], B.len[1]);
      const alongX = r() < 0.5;
      let x;
      let z;
      if (stubs < B.stubs) {
        // A stub sticking out from an outer wall.
        const side = r.int(4);
        if (side < 2) {
          x = r.float(room.minX + 6, room.maxX - 6);
          z = side === 0 ? room.minZ + len / 2 : room.maxZ - len / 2;
        } else {
          z = r.float(room.minZ + 6, room.maxZ - 6);
          x = side === 2 ? room.minX + len / 2 : room.maxX - len / 2;
        }
        const rect = side < 2 ? { x, z, w: L.wallThickness, d: len } : { x, z, w: len, d: L.wallThickness };
        if (!ok(rect, 7, true)) continue;
        addFurn({ id: `baffle-${made}`, type: 'wall', ...rect, h: L.wallHeight });
        stubs++;
        made++;
        continue;
      }
      x = r.float(room.minX + 6, room.maxX - 6);
      z = r.float(room.minZ + 5, room.maxZ - 5);
      const rect = alongX ? { x, z, w: len, d: L.wallThickness } : { x, z, w: L.wallThickness, d: len };
      if (!grid.inside(rect, 4)) continue;
      if (!ok(rect, 7, false)) continue;
      addFurn({ id: `baffle-${made}`, type: 'wall', ...rect, h: L.wallHeight });
      made++;
    }
    function ok(rect, spread, stub) {
      if (inRect(hub, rect.x, rect.z, 4 + Math.max(rect.w, rect.d) / 2)) return false;
      if (Math.hypot(rect.x - spawn.x, rect.z - spawn.z) < 8) return false;
      if (!stub && !grid.inside(rect, 4)) return false;
      return !grid.any(core, rect, spread) && !grid.any(resv, rect, 1);
    }
    for (let k = 0, tries = 0; k < L.mess.shelfRuns && tries < 2000; tries++) {
      const ry = r() < 0.5 ? 0 : Math.PI / 2;
      const rect = { x: r.float(room.minX + 5, room.maxX - 5), z: r.float(room.minZ + 5, room.maxZ - 5), w: 3.0, d: 1.1, ry };
      if (inRect(hub, rect.x, rect.z, 5) || Math.hypot(rect.x - spawn.x, rect.z - spawn.z) < 8) continue;
      if (grid.any(core, rect, 4.5) || grid.any(resv, rect, 1.5)) continue;
      addFurn({ id: `shelfrun-${k}`, type: 'shelfRun', ...rect, h: 2.3 });
      k++;
    }
  }

  // ---- 3. Filing cabinets ---------------------------------------------------
  {
    const r = S('cabinets');
    const WALL_RY = { N: 0, S: Math.PI, W: Math.PI / 2, E: -Math.PI / 2 };
    const place = (spec, x, z, ry) => {
      const dims = CAB_DIMS[spec.tier];
      const cab = { tier: spec.tier, x, z, ry, ...dims };
      const front = standFor(x, z, ry, dims.d + (CAB_STAND - 0.7) * 2);
      const apron = cabApron(cab);
      return { cab, apron, stand: front };
    };
    const cabApron = (cab) => {
      // Deep enough that the eye view (camera ~2.5 m back) never sits inside furniture.
      const [ax, az] = xf(cab.x, cab.z, cab.ry, 0, cab.d / 2 + 1.45);
      return { x: ax, z: az, w: cab.w + 0.6, d: 2.9, ry: cab.ry };
    };
    const commit = (p) => {
      const id = `cab-${String(cabinets.length + 1).padStart(2, '0')}`;
      cabinets.push({ id, idx: cabinets.length, ...p.cab, stand: p.stand });
      addFurn({ id, type: 'filingCab', x: p.cab.x, z: p.cab.z, w: p.cab.w, d: p.cab.d, h: p.cab.h, ry: p.cab.ry, render: false });
      grid.mark(resv, p.apron);
    };
    const free = (p, gap) => {
      const rect = { x: p.cab.x, z: p.cab.z, w: p.cab.w, d: p.cab.d, ry: p.cab.ry };
      return grid.inside(rect, 0.02) && !grid.any(core, rect, gap) && !grid.any(resv, rect, 0.3) && grid.inside(p.apron, 0.3) && !grid.any(core, p.apron, 0.35);
    };
    let midPair = null;
    for (const spec of L.filing.cabinets) {
      const dims = CAB_DIMS[spec.tier];
      if (spec.fixed) {
        commit(place(spec, spec.fixed.x, spec.fixed.z, spec.fixed.ry));
        continue;
      }
      if (spec.mid !== undefined) {
        if (!midPair) {
          for (let tries = 0; tries < 2000; tries++) {
            const x = r.float(room.minX + 10, room.maxX - 10);
            const z = r.float(room.minZ + 8, room.maxZ - 8);
            const ry = r() < 0.5 ? 0 : Math.PI / 2;
            if (inRect(hub, x, z, 6)) continue;
            const [ax, az] = xf(x, z, ry, 0, -dims.d / 2);
            const [bx, bz] = xf(x, z, ry, 0, dims.d / 2);
            const a = place(spec, ax, az, ry + Math.PI);
            const b = place(spec, bx, bz, ry);
            if (!free(a, 2.5) || !free(b, 2.5)) continue;
            midPair = [a, b];
            break;
          }
          if (!midPair) throw new Error('layout: no room for the mid-floor filing pair');
        }
        commit(midPair[spec.mid]);
        continue;
      }
      const ry = WALL_RY[spec.wall];
      let done = false;
      for (let tries = 0; tries < 2000 && !done; tries++) {
        const along = spec.at ?? (spec.wall === 'N' || spec.wall === 'S' ? r.float(room.minX + 3, room.maxX - 3) : r.float(room.minZ + 3, room.maxZ - 3));
        const off = dims.d / 2 + 0.13; // clear of the wainscot
        let x;
        let z;
        if (spec.wall === 'N') [x, z] = [along, room.minZ + off];
        else if (spec.wall === 'S') [x, z] = [along, room.maxZ - off];
        else if (spec.wall === 'W') [x, z] = [room.minX + off, along];
        else [x, z] = [room.maxX - off, along];
        const p = place(spec, x, z, ry);
        if (spec.at === undefined && (inRect(hub, x, z, 3) || !free(p, 3))) continue;
        commit(p);
        done = true;
      }
      if (!done) throw new Error(`layout: no wall space for a tier ${spec.tier} cabinet`);
    }
  }

  // ---- 3b. Fuse boxes on the walls ---------------------------------------------
  // Before the clusters, so they get the walls all around the lab. A box hangs
  // on an outer wall, a baffle, or the outside of the break-room and
  // reading-room walls, with clear floor in front for the person working it.
  {
    const job = L.jobs.find((j) => j.puzzle && j.mount === 'wall');
    if (job) placeFuseBoxes(job);
  }
  function placeFuseBoxes(job) {
    const r = S(L.fuseBoxes.stream ?? 'fuse');
    const F = L.fuseBoxes;
    const LR = L.library.rect;
    // Every wall face: a start point, the unit tangent along it, the outward normal.
    const faces = [
      { ax: room.minX, az: room.minZ, tx: 1, tz: 0, nx: 0, nz: 1, len: room.maxX - room.minX, outer: true },
      { ax: room.minX, az: room.maxZ, tx: 1, tz: 0, nx: 0, nz: -1, len: room.maxX - room.minX, outer: true },
      { ax: room.minX, az: room.minZ, tx: 0, tz: 1, nx: 1, nz: 0, len: room.maxZ - room.minZ, outer: true },
      { ax: room.maxX, az: room.minZ, tx: 0, tz: 1, nx: -1, nz: 0, len: room.maxZ - room.minZ, outer: true },
    ];
    for (const f of furniture) {
      if (f.type !== 'wall') continue;
      if (f.w >= f.d) for (const s of [-1, 1]) faces.push({ ax: f.x - f.w / 2, az: f.z + (s * f.d) / 2, tx: 1, tz: 0, nx: 0, nz: s, len: f.w, wall: f });
      else for (const s of [-1, 1]) faces.push({ ax: f.x + (s * f.w) / 2, az: f.z - f.d / 2, tx: 0, tz: 1, nx: s, nz: 0, len: f.d, wall: f });
    }
    // Keep clear of the posters on the outer walls (scene.js wallArt uses the same spots).
    const posters = [];
    for (let x = room.minX + 5; x < room.maxX - 3; x += 9.5) posters.push([x, room.minZ], [x + 4, room.maxZ]);
    for (let z = room.minZ + 6; z < room.maxZ - 3; z += 10) posters.push([room.minX, z], [room.maxX, z + 3]);
    // Walkable floor before the junk goes down (stage 6 clears junk later).
    const reachMap = () => {
      const blocked = grid.layer();
      for (const f of furniture) if (f.collide !== false && f.w > 0.05) grid.mark(blocked, f, PLAYER_PAD);
      return flood(grid, blocked, spawn.x, spawn.z);
    };
    let pre = reachMap();

    const make = (face, u, big) => {
      const D = big ? FUSE.big : FUSE.normal;
      const off = FUSE.standoff + D.d / 2;
      const x = face.ax + face.tx * u + face.nx * off;
      const z = face.az + face.tz * u + face.nz * off;
      const ry = Math.atan2(face.nx, face.nz);
      return { x, z, ry, y: D.y0 + D.h / 2, depth: D.d, w: D.w, stand: standFor(x, z, ry, D.d), face };
    };
    const padOf = (c) => {
      const [px, pz] = xf(c.x, c.z, c.ry, 0, c.depth / 2 + 0.15 + 0.65);
      return { x: px, z: pz, w: 1.6, d: 1.3, ry: c.ry };
    };
    // Any furniture near the rectangle, other than the wall the box hangs on?
    const crowded = (rect, pad, wall) =>
      grid.each(rect, pad, (k) => {
        if (!core[k]) return false;
        if (!wall) return true;
        const x = grid.cx(k % grid.nx);
        const z = grid.cz(Math.floor(k / grid.nx));
        return !inRect({ minX: wall.x - wall.w / 2, maxX: wall.x + wall.w / 2, minZ: wall.z - wall.d / 2, maxZ: wall.z + wall.d / 2 }, x, z, 0.2);
      });
    const valid = (c) => {
      const pad = padOf(c);
      if (!grid.inside(pad, 0.1)) return false;
      if (inRect(hub, c.x, c.z, 0.2) || inRect(hub, c.stand.x, c.stand.z, 0.5)) return false;
      if (inRect(LR, c.x, c.z, 0.05) || inRect(LR, c.stand.x, c.stand.z, 0.5)) return false;
      if (Math.hypot(c.stand.x - spawn.x, c.stand.z - spawn.z) < SPAWN_CLEAR) return false;
      if (c.face.outer && posters.some(([x, z]) => Math.hypot(x - c.x, z - c.z) < 0.75 + c.w / 2)) return false;
      if (!pre[grid.idx(c.stand.x, c.stand.z)]) return false;
      // The box (with its lamp and open door) keeps an aisle around it.
      if (crowded({ x: c.x, z: c.z, w: c.w + 0.3, d: c.depth, ry: c.ry }, 0.9, c.face.wall)) return false;
      return !grid.any(core, pad, 0.3) && !grid.any(resv, pad, 0.05);
    };
    const cands = { normal: [], big: [] };
    for (const face of faces) {
      for (const big of [false, true]) {
        const D = big ? FUSE.big : FUSE.normal;
        const m = (face.outer ? 1.2 : 0.12) + D.w / 2;
        for (let u = m; u <= face.len - m; u += 0.5) cands[big ? 'big' : 'normal'].push(make(face, Math.min(face.len - m, u + r.float(0, 0.25)), big));
      }
    }
    const placed = [];
    const commit = (c, tier, powers) => {
      addFurn({ id: `fuse-${placed.length}`, type: 'fuseBox', x: c.x, z: c.z, w: c.w, d: c.depth, h: 2.1, ry: c.ry, render: false });
      grid.mark(resv, padOf(c));
      const ci = clusters.length;
      clusters.push({ job: job.id, x: c.x, z: c.z, ry: c.ry, size: 1, wall: true });
      const st = { x: c.x, z: c.z, ry: c.ry, y: c.y, depth: c.depth, stand: c.stand, job: job.id, type: job.puzzle, cluster: ci, k: 0, mount: 'wall' };
      if (tier) st.tier = tier;
      if (powers) st.powers = powers;
      stations.push(st);
      placed.push(st);
    };

    // The heavy boxes first: on a wall facing the thing they power, in sight of
    // it. A feature with no wall near enough gets a short service wall of its own.
    const pickBig = (spec, list, maxD) => {
      const P = L.landmarks[spec.powers];
      let best = null;
      let bs = Infinity;
      for (const c of list) {
        const dx = P.x - c.x;
        const dz = P.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d < 3 || d > maxD) continue;
        if (dx * Math.sin(c.ry) + dz * Math.cos(c.ry) < d * 0.35) continue;
        if (placed.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 8)) continue;
        if (furniture.some((f) => f.type === 'wall' && f !== c.face.wall && segHitsBox(c.stand.x, c.stand.z, P.x, P.z, f, 0.05))) continue;
        const s = Math.abs(d - spec.near) + r() * 0.6;
        if (s >= bs || !valid(c)) continue;
        bs = s;
        best = c;
      }
      return best;
    };
    let walls = 0;
    for (const spec of F.chaotic) {
      let best = pickBig(spec, cands.big, spec.near + 4.5);
      for (let tries = 0; !best && tries < 60; tries++) {
        const P = L.landmarks[spec.powers];
        const a = r() * Math.PI * 2;
        const d = spec.near + r.float(-0.5, 1.5);
        const x = P.x + Math.cos(a) * d;
        const z = P.z + Math.sin(a) * d;
        const alongX = Math.abs(Math.sin(a)) > Math.abs(Math.cos(a));
        const len = 3.2;
        const rect = alongX ? { x, z, w: len, d: L.wallThickness } : { x, z, w: L.wallThickness, d: len };
        if (!grid.inside(rect, 3) || grid.any(core, rect, 2.2) || grid.any(resv, rect, 1.5)) continue;
        if (inRect(hub, x, z, 4) || inRect(LR, x, z, 3) || Math.hypot(x - spawn.x, z - spawn.z) < 8) continue;
        const wall = addFurn({ id: `fusewall-${walls++}`, type: 'wall', ...rect, h: L.wallHeight });
        const face = alongX
          ? { ax: x - len / 2, az: z + (Math.sign(P.z - z) * L.wallThickness) / 2, tx: 1, tz: 0, nx: 0, nz: Math.sign(P.z - z), len, wall }
          : { ax: x + (Math.sign(P.x - x) * L.wallThickness) / 2, az: z - len / 2, tx: 0, tz: 1, nx: Math.sign(P.x - x), nz: 0, len, wall };
        pre = reachMap();
        best = pickBig(spec, [make(face, len / 2, true)], spec.near + 4);
        if (!best) {
          furniture.splice(furniture.indexOf(wall), 1);
          grid.mark(core, wall, 0, 0);
          walls--;
          pre = reachMap();
        }
      }
      if (!best) throw new Error(`layout: no wall for the fuse box that powers ${spec.powers}`);
      commit(best, 'chaotic', spec.powers);
    }

    // The rest spread out evenly over every wall (best candidate). Spots are
    // checked once up front; the spacing keeps later boxes clear of each other.
    const need = job.count - F.chaotic.length;
    const ok = cands.normal.filter((c) => valid(c));
    for (let k = 0; k < need; k++) {
      let best = null;
      let bs = -1;
      let seen = 0;
      for (let tries = 0; tries < 1500 && seen < 24; tries++) {
        const c = ok[r.int(ok.length)];
        let nn = Infinity;
        for (const o of placed) nn = Math.min(nn, Math.hypot(o.x - c.x, o.z - c.z));
        if (nn < F.spacing) continue;
        seen++;
        if (nn > bs) [bs, best] = [nn, c];
      }
      if (!best) throw new Error(`layout: only room for ${placed.length} of ${job.count} fuse boxes`);
      commit(best);
    }
  }

  // ---- 4. Station clusters ---------------------------------------------------
  const C = L.mess.clusters;
  const puzzleJobs = L.jobs.filter((j) => j.puzzle);
  const floorJobs = puzzleJobs.filter((j) => !j.mount); // wall-mounted jobs get their own stage (4b)
  const noBuild = (x, z) => inRect(hub, x, z, 1.5);
  {
    const r = S('clusters');
    const list = [];
    // Anchor: the pinwheel under the kiln.
    const shd = puzzleJobs.find((j) => j.puzzle === 'shards');
    const anchor = { job: shd, size: 4, tpl: pinwheel(), anchor: true };
    for (const job of floorJobs) {
      let left = job.count - (job === shd ? 4 : 0);
      const weights = Object.entries(C.sizeWeights).map(([k, w]) => [Number(k), w]);
      while (left > 0) {
        const n = Math.min(left, pickWeighted(r, weights));
        const variants = TEMPLATES[job.puzzle][n];
        list.push({ job, size: n, tpl: variants[r.int(variants.length)]() });
        left -= n;
      }
    }
    r.shuffle(list);
    list.sort((a, b) => b.size - a.size);
    list.unshift(anchor);

    const gapOf = (relax) => [C.gap, C.gap, 0.95, 0.85][relax];
    const tryPlace = (cl, X, Z, R, relax, wallBacked) => {
      const gap = gapOf(relax);
      const furn = cl.tpl.furn.map((f) => {
        const [x, z] = xf(X, Z, R, f.x, f.z);
        return { ...f, x, z, ry: R + (f.ry ?? 0) };
      });
      const st = cl.tpl.stations.map((s) => {
        const [x, z] = xf(X, Z, R, s.x, s.z);
        const ry = R + s.ry;
        return { x, z, ry, y: s.y, depth: s.depth, stand: standFor(x, z, ry, s.depth) };
      });
      for (const f of furn) {
        if (!grid.inside(f, wallBacked ? 0.1 : 0.9)) return null;
        if (grid.any(core, f, gap)) return null;
        if (grid.any(resv, f, 0.35)) return null;
        if (noBuild(f.x, f.z)) return null;
      }
      const pads = st.map((s) => {
        const [px, pz] = xf(s.x, s.z, s.ry, 0, s.depth / 2 + 0.6);
        return { x: px, z: pz, w: 1.1, d: 1.2, ry: s.ry };
      });
      for (const p of pads) {
        if (!grid.inside(p, 0.15)) return null;
        if (grid.any(core, p, 0.35)) return null;
        if (noBuild(p.x, p.z)) return null;
        if (Math.hypot(p.x - spawn.x, p.z - spawn.z) < SPAWN_CLEAR) return null;
      }
      return { furn, st, pads, X, Z, R };
    };
    const nearest = (x, z) => {
      let best = Infinity;
      let who = null;
      for (const c of clusters) {
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < best) [best, who] = [d, c];
      }
      return { d: best, c: who };
    };
    const skewOf = (cl, relax) => {
      if (relax >= 1) return 0;
      const k = r();
      if (k < 0.25) return 0;
      if (k < 0.85 || cl.size > 2) return (r() - 0.5) * 2 * 0.21;
      return r() * Math.PI * 2;
    };
    const WALLS = [
      { ry: 0, at: (u, b) => [u, room.minZ + b] },
      { ry: Math.PI, at: (u, b) => [u, room.maxZ - b] },
      { ry: Math.PI / 2, at: (u, b) => [room.minX + b, u] },
      { ry: -Math.PI / 2, at: (u, b) => [room.maxX - b, u] },
    ];

    for (const cl of list) {
      let placed = null;
      if (cl.anchor) {
        grid.mark(resv, kilnPad, 0, 0);
        placed = tryPlace(cl, LM.kiln.x, LM.kiln.z, 0.2, 0, false);
        if (!placed) throw new Error('layout: the kiln pinwheel does not fit');
      }
      const mode = cl.tpl.oneSided && r() < C.wallBacked ? 'wall' : r() < C.satellite ? 'sat' : 'free';
      const mates = clusters.filter((c) => c.job === cl.job.id);
      for (let relax = 0; relax < 4 && !placed; relax++) {
        const cands = [];
        for (let tries = 0; tries < 500 && cands.length < 12; tries++) {
          let X;
          let Z;
          let R;
          let wallBacked = false;
          const m = relax >= 2 ? 'free' : mode;
          if (m === 'wall') {
            const w = WALLS[r.int(4)];
            const u = w.ry === 0 || w.ry === Math.PI ? r.float(room.minX + 2, room.maxX - 2) : r.float(room.minZ + 2, room.maxZ - 2);
            const sk = relax ? 0 : (r() - 0.5) * 0.1;
            [X, Z] = w.at(u, cl.tpl.back + 0.13 + Math.abs(sk) * 1.5);
            R = w.ry + sk;
            wallBacked = true;
          } else if (m === 'sat' && mates.length) {
            const mate = mates[r.int(mates.length)];
            const a = r() * Math.PI * 2;
            const d = r.float(3.2, 5.2) + cl.size * 0.3;
            X = mate.x + Math.cos(a) * d;
            Z = mate.z + Math.sin(a) * d;
            R = r.int(4) * (Math.PI / 2) + skewOf(cl, relax);
          } else {
            X = r.float(room.minX + 1, room.maxX - 1);
            Z = r.float(room.minZ + 1, room.maxZ - 1);
            R = r.int(4) * (Math.PI / 2) + skewOf(cl, relax);
          }
          const p = tryPlace(cl, X, Z, R, relax, wallBacked);
          if (!p) continue;
          const nn = nearest(X, Z);
          // Keep kinds mixed: mostly refuse to sit right next to your own kind.
          if (m !== 'sat' && relax < 2 && clusters.some((o) => o.job === cl.job.id && Math.hypot(o.x - X, o.z - Z) < 6.5) && r() < 0.85) continue;
          p.score = m === 'sat' ? 0 : -Math.min(nn.d, C.spacing * 1.6); // spread out (best candidate)
          cands.push(p);
        }
        if (cands.length) placed = cands.reduce((a, b) => (b.score < a.score ? b : a));
      }
      if (!placed) throw new Error(`layout: could not place a ${cl.size}-cluster of ${cl.job.id}`);
      const ci = clusters.length;
      clusters.push({ job: cl.job.id, x: placed.X, z: placed.Z, ry: placed.R, size: cl.size });
      for (const f of placed.furn) addFurn({ ...f, id: `cl${ci}-${f.type}-${furniture.length}`, job: cl.job.id });
      for (const p of placed.pads) grid.mark(resv, p);
      for (const d of cl.tpl.decor ?? []) {
        const [x, z] = xf(placed.X, placed.Z, placed.R, d.x, d.z);
        decor.push({ kind: d.kind, x, z, ry: placed.R });
      }
      placed.st.forEach((s, k) => stations.push({ ...s, job: cl.job.id, type: cl.job.puzzle, cluster: ci, k }));
    }
  }


  // ---- 5. Solid clutter and junk piles ------------------------------------------
  const clutter = [];
  {
    const r = S('clutter');
    const N = L.mess.clutter;
    const fits = (rect, hug, inHubOk) => {
      if (!grid.inside(rect, 0.05)) return false;
      if (grid.any(resv, rect, 0.45)) return false;
      if (!inHubOk && inRect(hub, rect.x, rect.z, 1)) return false;
      if (Math.hypot(rect.x - spawn.x, rect.z - spawn.z) < SPAWN_CLEAR) return false;
      if (hug) return !grid.any(core, rect, 0.02) && grid.any(core, rect, 0.3);
      return !grid.any(core, rect, 1.0);
    };
    const add = (kind, rect, pile = -1) => {
      const c = { kind, ...rect, h: SOLID[kind].h, solid: true, pile, s: 0.85 + r() * 0.3, seed: (r() * 1e9) | 0 };
      clutter.push(c);
      grid.mark(core, rect);
      return c;
    };
    // Piles first: 3 to 6 touching pieces.
    for (let p = 0, tries = 0; p < N.piles && tries < 3000; tries++) {
      const cx = r.float(room.minX + 2, room.maxX - 2);
      const cz = r.float(room.minZ + 2, room.maxZ - 2);
      if (inRect(hub, cx, cz, 3)) continue;
      const n = 3 + r.int(4);
      const pieces = [];
      for (let k = 0; k < n * 4 && pieces.length < n; k++) {
        const kind = PILE_KINDS[r.int(PILE_KINDS.length)];
        const sz = SOLID[kind];
        const a = r() * Math.PI * 2;
        const d = pieces.length ? 0.5 + r() * 0.6 : 0;
        const rect = { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, w: sz.w, d: sz.d, ry: r() * Math.PI };
        if (!grid.inside(rect, 0.05) || grid.any(core, rect, pieces.length ? 0.02 : 1.0) || grid.any(resv, rect, 0.45)) continue;
        if (Math.hypot(rect.x - spawn.x, rect.z - spawn.z) < SPAWN_CLEAR) continue;
        pieces.push(add(kind, rect, p));
      }
      if (pieces.length >= 3) p++;
      else for (const c of pieces.splice(0)) removeClutter(c);
    }
    for (let k = 0, tries = 0; k < N.solid && tries < 20000; tries++) {
      const kind = pickWeighted(r, SOLID_WEIGHTS);
      const sz = SOLID[kind];
      const rect = { x: r.float(room.minX + 0.6, room.maxX - 0.6), z: r.float(room.minZ + 0.6, room.maxZ - 0.6), w: sz.w, d: sz.d, ry: r() * Math.PI * 2 };
      const inHub = inRect(hub, rect.x, rect.z, 1);
      if (inHub && r() > 0.25) continue;
      if (!fits(rect, r() < 0.55, inHub)) continue;
      add(kind, rect);
      k++;
    }
    function removeClutter(c) {
      const i = clutter.indexOf(c);
      if (i >= 0) clutter.splice(i, 1);
      grid.mark(core, c, 0, 0);
    }
  }

  // ---- 6. Reachability: every stand and cabinet must be walkable from spawn ----
  const colliderRects = () => [...furniture.filter((f) => f.collide !== false && f.w > 0.05), ...clutter];
  let reach;
  {
    for (let attempt = 0; ; attempt++) {
      const blocked = grid.layer();
      for (const f of colliderRects()) grid.mark(blocked, f, PLAYER_PAD);
      reach = flood(grid, blocked, spawn.x, spawn.z);
      const stuck = [...stations.map((s) => s.stand), ...cabinets.map((c) => c.stand), ...bookcases.map((c) => c.stand)].filter((p) => !reach[grid.idx(p.x, p.z)]);
      if (!stuck.length) break;
      if (attempt >= 40) throw new Error(`layout: ${stuck.length} stand points unreachable`);
      // Knock out the junk nearest the first stuck stand and try again.
      const p = stuck[0];
      let best = null;
      let bd = Infinity;
      for (const c of clutter) {
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < bd) [bd, best] = [d, c];
      }
      if (!best || bd > 12) throw new Error(`layout: stand at ${p.x.toFixed(1)},${p.z.toFixed(1)} is walled in`);
      clutter.splice(clutter.indexOf(best), 1);
      grid.mark(core, best, 0, 0);
    }
  }
  const reachable = (x, z, within = 0) => {
    if (!within) return !!reach[grid.idx(x, z)];
    let ok = false;
    grid.each({ x, z, w: 0, d: 0 }, within, (k) => (ok = !!reach[k]));
    return ok;
  };

  // ---- 7. Loose item spots for the filing system --------------------------------
  const itemSpots = [];
  {
    const r = S('items');
    const n = L.filing.items;
    const far = (x, z, d) => itemSpots.every((s) => Math.hypot(s.x - x, s.z - z) >= d);
    const tops = clutter.filter((c) => TOPS.has(c.kind));
    for (let tries = 0; itemSpots.length < n && tries < 40000; tries++) {
      const k = r();
      const spacing = tries < 20000 ? 1.5 : 1.0;
      if (k < 0.2 && tops.length) {
        const c = tops[r.int(tops.length)];
        if (!far(c.x, c.z, spacing) || !reachable(c.x, c.z, 1.1)) continue;
        if (itemSpots.some((s) => s.on === c)) continue;
        itemSpots.push({ x: c.x + (r() - 0.5) * 0.2, y: c.h, z: c.z + (r() - 0.5) * 0.2, ry: r() * Math.PI * 2, lie: 0, on: c });
        continue;
      }
      const x = r.float(room.minX + 0.5, room.maxX - 0.5);
      const z = r.float(room.minZ + 0.5, room.maxZ - 0.5);
      if (!far(x, z, spacing)) continue;
      const cell = grid.idx(x, z);
      if (core[cell] || resv[cell]) continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 2.5) continue;
      if (inRect(hub, x, z) && r() > 0.35) continue;
      const tucked = k < 0.35;
      if (tucked) {
        // Hard against something, but you can still reach it.
        if (!grid.any(core, { x, z, w: 0.3, d: 0.3 }, 0.25) || grid.any(core, { x, z, w: 0.24, d: 0.24 }, 0)) continue;
        if (!reachable(x, z, 1.0)) continue;
      } else if (!reachable(x, z)) continue;
      itemSpots.push({ x, y: 0, z, ry: r() * Math.PI * 2, lie: r() < 0.35 ? 1 : 0 });
    }
    if (itemSpots.length < n) throw new Error(`layout: only ${itemSpots.length} of ${n} item spots`);
    for (const s of itemSpots) delete s.on;
    r.shuffle(itemSpots);
  }

  // ---- 7b. Book piles: the Doctor's library, all over the floor ---------------------
  const bookSpots = [];
  {
    const r = S('books');
    const LIB = L.library;
    const tables = furniture.filter((f) => f.type === 'readingTable');
    for (const p of LIB.piles) {
      const t = p.on !== undefined ? tables[p.on] : null;
      bookSpots.push({ x: p.x, y: t ? t.h : 0, z: p.z, ry: r() * Math.PI * 2, n: p.n });
    }
    const loose = BOOKS.length - SERIES.filter((x) => x.tier !== 'hard').length; // one volume of each easy/medium series starts shelved
    let have = bookSpots.reduce((a, s) => a + s.n, 0);
    const sizes = Object.entries(LIB.pileSizes).map(([k, w]) => [Number(k), w]);
    const far = (x, z, d) => bookSpots.every((s) => Math.hypot(s.x - x, s.z - z) >= d) && itemSpots.every((s) => Math.hypot(s.x - x, s.z - z) >= 0.9);
    const tops = clutter.filter((c) => TOPS.has(c.kind) && !itemSpots.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 0.5));
    const usedTops = new Set();
    for (let tries = 0; have < loose && tries < 60000; tries++) {
      const n = Math.min(loose - have, pickWeighted(r, sizes));
      const k = r();
      const spacing = tries < 30000 ? 1.4 : 0.9;
      if (k < 0.15 && tops.length) {
        const c = tops[r.int(tops.length)];
        if (usedTops.has(c) || !far(c.x, c.z, spacing) || !reachable(c.x, c.z, 1.1)) continue;
        usedTops.add(c);
        bookSpots.push({ x: c.x + (r() - 0.5) * 0.15, y: c.h, z: c.z + (r() - 0.5) * 0.15, ry: r() * Math.PI * 2, n: Math.min(n, 2) });
        have += Math.min(n, 2);
        continue;
      }
      const x = r.float(room.minX + 0.5, room.maxX - 0.5);
      const z = r.float(room.minZ + 0.5, room.maxZ - 0.5);
      if (!far(x, z, spacing)) continue;
      const cell = grid.idx(x, z);
      if (core[cell] || resv[cell]) continue;
      if (Math.hypot(x - spawn.x, z - spawn.z) < 2.5) continue;
      if (inRect(hub, x, z) && r() > 0.3) continue;
      // The Doctor mostly reads near the reading room: far corners get fewer piles.
      const libD = Math.hypot(x - (LIB.rect.minX + LIB.rect.maxX) / 2, z - (LIB.rect.minZ + LIB.rect.maxZ) / 2);
      if (libD > 30 && r() < Math.min(0.75, (libD - 30) / 30)) continue;
      if (k < 0.5) {
        if (!grid.any(core, { x, z, w: 0.35, d: 0.35 }, 0.25) || grid.any(core, { x, z, w: 0.3, d: 0.3 }, 0)) continue;
        if (!reachable(x, z, 1.0)) continue;
      } else if (!reachable(x, z)) continue;
      bookSpots.push({ x, y: 0, z, ry: r() * Math.PI * 2, n });
      have += n;
    }
    if (have < loose) throw new Error(`layout: room for only ${have} of ${loose} loose books`);
  }

  // ---- 8. Soft litter, linked to the stations around it ---------------------------
  const soft = [];
  {
    const r = S('soft');
    const N = L.mess.clutter;
    const link = (x, z) => {
      const near = stations
        .map((s, i) => [i, Math.hypot(s.x - x, s.z - z)])
        .sort((a, b) => a[1] - b[1])
        .filter(([, d], k) => k < 2 || d < 8)
        .slice(0, 4)
        .map(([i]) => i);
      return near;
    };
    const put = (kind, n) => {
      for (let k = 0, tries = 0; k < n && tries < n * 30; tries++) {
        const x = r.float(room.minX + 0.4, room.maxX - 0.4);
        const z = r.float(room.minZ + 0.4, room.maxZ - 0.4);
        const inHub = inRect(hub, x, z);
        if (inHub && r() > 0.12) continue;
        const LR = L.library.rect; // the reading room is the Doctor's one tidy-ish room
        if (x > LR.minX - 0.3 && x < LR.maxX + 0.3 && z > LR.minZ - 0.3 && z < LR.maxZ + 0.3) continue;
        const k0 = kind ?? pickWeighted(r, SOFT_WEIGHTS);
        const big = k0 === 'puddle' || k0 === 'grime';
        if (!big && core[grid.idx(x, z)]) continue;
        if (k0 === 'stool' || k0 === 'cone' || k0 === 'bucket') {
          if (grid.any(core, { x, z, w: 0.5, d: 0.5 }, 0.1) || grid.any(resv, { x, z, w: 0.5, d: 0.5 }, 0)) continue;
        }
        soft.push({ kind: k0, x, z, ry: r() * Math.PI * 2, s: 0.7 + r() * 0.6, near: link(x, z), at: r.float(0.15, 0.95), seed: (r() * 1e9) | 0 });
        k++;
      }
    };
    put(null, N.soft);
    put('grime', N.grime);
  }

  // ---- 9. Tiers: easier near the break room, but every corner mixed -------------
  {
    const r = S('tiers');
    const maxD = Math.hypot(room.maxX - room.minX, room.maxZ - room.minZ);
    for (const job of puzzleJobs) {
      // Some stations come with a tier already (the fuse boxes that power things).
      const fixed = stations.filter((s) => s.job === job.id && s.tier);
      const mine = stations.filter((s) => s.job === job.id && !s.tier);
      // `tierSpread` is how much chance mixes the tiers (fuse boxes: little, so
      // the small ones near the break room teach the rule).
      const spread = job.tierSpread ?? 0.4;
      const order = mine.map((s) => ({ s, key: ((1 - spread) * Math.hypot(s.x - spawn.x, s.z - spawn.z)) / maxD + spread * r() }));
      order.sort((a, b) => a.key - b.key);
      const tiers = [];
      for (const [t, n] of Object.entries(job.tiers)) for (let i = 0; i < n - fixed.filter((s) => s.tier === t).length; i++) tiers.push(t);
      if (tiers.length !== mine.length) throw new Error(`layout: ${job.id} tiers add up to ${tiers.length}, expected ${mine.length}`);
      order.forEach((o, k) => (o.s.tier = tiers[k]));
    }
  }

  // ---- 10. Ids: number each job north to south ------------------------------------
  const out = [];
  for (const job of puzzleJobs) {
    const mine = stations.filter((s) => s.job === job.id);
    mine.sort((a, b) => {
      const A = clusters[a.cluster];
      const B = clusters[b.cluster];
      return A.z - B.z || A.x - B.x || a.k - b.k;
    });
    mine.forEach((s, n) => out.push({ ...s, id: `${job.id}-${String(n + 1).padStart(3, '0')}` }));
  }

  return { furniture, stations: out, decor, clutter, soft, cabinets, itemSpots, bookcases, bookSpots, clusters, grid, reach };
}
