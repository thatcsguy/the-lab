// Expands the declarative LAYOUT (lab.js) into concrete furniture, stations,
// clutter and colliders. Pure and deterministic: server and client both call
// buildLayout() and get identical results.
//
// Conventions:
//   - A station's `ry` is the yaw of its front face: the front points along
//     (sin ry, cos ry). Props are modelled facing local +z.
//   - The player stands at `stand`, facing the station (player yaw === ry).
//   - Furniture entries are axis-aligned colliders { minX, maxX, minZ, maxZ, h }.
import { rng, hashString } from '../rng.js';

const STAND_GAP = 0.7; // metres between a station's front edge and the player's feet

export function buildLayout(L) {
  const furniture = [];
  const stations = [];
  const clutter = [];
  const decor = []; // non-colliding set dressing tied to generators (bins, vats)

  // Partition walls, split around door gaps.
  for (const w of L.walls) {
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
      furniture.push({
        id: `wall-${furniture.length}`,
        type: 'wall',
        x: along === 'x' ? mid : fixed,
        z: along === 'x' ? fixed : mid,
        w: along === 'x' ? len : L.wallThickness,
        d: along === 'x' ? L.wallThickness : len,
        h: L.wallHeight,
      });
    }
  }

  for (const p of L.props ?? []) furniture.push({ ...p });

  for (const zone of L.zones) {
    if (!zone.gen) continue;
    const r = rng(hashString(`${L.seed}:${zone.id}:layout`));
    const gen = GENERATORS[zone.gen.kind];
    if (!gen) throw new Error(`layout: zone ${zone.id} has unknown generator "${zone.gen.kind}"`);
    const out = gen(zone, zone.gen, r);
    if (out.stations.length !== zone.count) {
      throw new Error(`layout: zone ${zone.id} generated ${out.stations.length} stations, expected ${zone.count}`);
    }
    furniture.push(...out.furniture);
    decor.push(...(out.decor ?? []));
    assignTiers(zone, out.stations, L, r);
    out.stations.forEach((s, n) => {
      const id = `${zone.id}-${String(n + 1).padStart(3, '0')}`;
      stations.push({
        ...s,
        idx: stations.length,
        id,
        zone: zone.id,
        type: zone.puzzle,
        seed: hashString(`${L.seed}:${id}`),
      });
    });
  }

  const boxes = furniture.map(toBox);
  for (const zone of L.zones) {
    if (!zone.clutter) continue;
    const r = rng(hashString(`${L.seed}:${zone.id}:clutter`));
    clutter.push(...placeClutter(zone, r, stations, boxes, L));
  }
  for (const c of clutter) if (c.solid) furniture.push(c.box);

  const colliders = furniture.map(toBox);
  return {
    room: L.room,
    spawn: L.spawn,
    zones: L.zones,
    furniture,
    stations,
    clutter,
    decor,
    colliders,
    hash: hashString(JSON.stringify(stations.map((s) => [s.id, s.type, s.tier, s.x, s.z, s.ry]))),
  };
}

function toBox(f) {
  return { minX: f.x - f.w / 2, maxX: f.x + f.w / 2, minZ: f.z - f.d / 2, maxZ: f.z + f.d / 2, h: f.h };
}

function standFor(x, z, ry, depth) {
  const k = depth / 2 + STAND_GAP;
  return { x: x + Math.sin(ry) * k, z: z + Math.cos(ry) * k, yaw: ry };
}

function skipped(gen, c, row) {
  return (gen.skip ?? []).some(([a, b]) => a === c && b === row);
}

function isLandmark(gen, c, row) {
  return gen.landmark && gen.landmark[0] === c && gen.landmark[1] === row;
}

const jit = (r, j) => (r() - 0.5) * 2 * j;

const GENERATORS = {
  // Bench islands with 2 stations on each long side.
  islands(zone, gen, r) {
    const furniture = [];
    const stations = [];
    const decor = [];
    const { w, d, h } = gen.island;
    for (let row = 0; row < gen.rows; row++) {
      for (let c = 0; c < gen.cols; c++) {
        const cx = gen.origin[0] + c * gen.pitchX + jit(r, gen.jitter);
        const cz = gen.origin[1] + row * gen.pitchZ + jit(r, gen.jitter);
        if (skipped(gen, c, row)) {
          const big = isLandmark(gen, c, row);
          decor.push({ kind: big ? 'megaVat' : 'vat', x: cx, z: cz, ry: r() * Math.PI * 2, zone: zone.id });
          const s = big ? 3.2 : 1.6;
          furniture.push({ id: `${zone.id}-vat-${c}-${row}`, type: 'vat', x: cx, z: cz, w: s, d: s, h: big ? 3 : 1.3, render: false });
          continue;
        }
        furniture.push({ id: `${zone.id}-island-${c}-${row}`, type: 'island', x: cx, z: cz, w, d, h, zone: zone.id });
        const per = gen.perIsland / 2;
        for (const side of [1, -1]) {
          for (let k = 0; k < per; k++) {
            const sx = cx + (per === 1 ? 0 : (k / (per - 1) - 0.5) * (w - 1.6));
            const sz = cz + side * (d / 4);
            const ry = side > 0 ? 0 : Math.PI;
            stations.push({ x: sx, z: sz, y: h, ry, depth: d / 2, stand: standFor(sx, sz, ry, d / 2) });
          }
        }
      }
    }
    return { furniture, stations, decor };
  },

  // Back-to-back cabinet banks running along z.
  banks(zone, gen, r) {
    const furniture = [];
    const stations = [];
    const decor = [];
    const { w, d, h } = gen.cabinet;
    const len = gen.perSide * w;
    for (let row = 0; row < gen.rows; row++) {
      for (let c = 0; c < gen.cols; c++) {
        const cx = gen.origin[0] + c * gen.pitchX + jit(r, gen.jitter);
        const cz = gen.origin[1] + row * gen.pitchZ + jit(r, gen.jitter);
        if (skipped(gen, c, row)) {
          const big = isLandmark(gen, c, row);
          decor.push({ kind: big ? 'serverTower' : 'cableReel', x: cx, z: cz, ry: r() * Math.PI * 2, zone: zone.id });
          const s = big ? 2.2 : 1.6;
          furniture.push({ id: `${zone.id}-reel-${c}-${row}`, type: 'reel', x: cx, z: cz, w: s, d: s, h: big ? 4 : 1.2, render: false });
          continue;
        }
        furniture.push({ id: `${zone.id}-bank-${c}-${row}`, type: 'bank', x: cx, z: cz, w: 2 * d, d: len, h, render: false });
        for (const side of [1, -1]) {
          for (let k = 0; k < gen.perSide; k++) {
            const sx = cx + side * (d / 2);
            const sz = cz - len / 2 + w / 2 + k * w;
            const ry = side > 0 ? Math.PI / 2 : -Math.PI / 2;
            stations.push({ x: sx, z: sz, y: h, ry, depth: d, stand: standFor(sx, sz, ry, d) });
          }
        }
      }
    }
    return { furniture, stations, decor };
  },

  // Four tables in a pinwheel around a glass bin.
  pods(zone, gen, r) {
    const furniture = [];
    const stations = [];
    const decor = [];
    const { w, d, h } = gen.table;
    for (let row = 0; row < gen.rows; row++) {
      for (let c = 0; c < gen.cols; c++) {
        if (skipped(gen, c, row)) continue;
        const cx = gen.origin[0] + c * gen.pitchX + jit(r, gen.jitter);
        const cz = gen.origin[1] + row * gen.pitchZ + jit(r, gen.jitter);
        decor.push({ kind: 'glassBin', x: cx, z: cz, ry: r() * Math.PI * 2, zone: zone.id });
        furniture.push({ id: `${zone.id}-bin-${c}-${row}`, type: 'bin', x: cx, z: cz, w: 0.6, d: 0.6, h: 1.0, render: false });
        for (let k = 0; k < gen.perPod; k++) {
          // Table 0 sits north of the bin, facing north; the rest turn 90° each.
          const lx = 0.5;
          const lz = -(d / 2 + 0.75);
          const a = -(k * Math.PI) / 2;
          const x = cx + lx * Math.cos(a) + lz * Math.sin(a);
          const z = cz - lx * Math.sin(a) + lz * Math.cos(a);
          const ry = Math.PI - (k * Math.PI) / 2;
          const odd = k % 2 === 1;
          furniture.push({ id: `${zone.id}-table-${c}-${row}-${k}`, type: 'lightTable', x, z, w: odd ? d : w, d: odd ? w : d, h, render: false });
          stations.push({ x, z, y: h, ry, depth: d, stand: standFor(x, z, ry, d) });
        }
      }
    }
    return { furniture, stations, decor };
  },
};

function assignTiers(zone, stations, L, r) {
  const order = stations.map((s, i) => ({ i, key: 0 }));
  if (zone.tierOrder === 'nearSpawnEasy') {
    for (const o of order) {
      const s = stations[o.i];
      o.key = Math.hypot(s.x - L.spawn.x, s.z - L.spawn.z) + r() * 8;
    }
  } else {
    for (const o of order) o.key = r();
  }
  order.sort((a, b) => a.key - b.key);
  const list = [];
  for (const [tier, n] of Object.entries(zone.tiers)) for (let i = 0; i < n; i++) list.push(tier);
  if (list.length !== stations.length) {
    throw new Error(`layout: zone ${zone.id} tier counts add up to ${list.length}, expected ${stations.length}`);
  }
  order.forEach((o, k) => (stations[o.i].tier = list[k]));
}

const CLUTTER = {
  barrel: { r: 0.35, h: 0.95, solid: true },
  crate: { r: 0.5, h: 0.8, solid: true },
  spool: { r: 0.5, h: 0.55, solid: true },
  glassBin: { r: 0.35, h: 0.9, solid: true },
  bucket: { r: 0.22, h: 0.35, solid: false },
  puddle: { r: 0.8, h: 0.01, solid: false },
  cableHeap: { r: 0.6, h: 0.2, solid: false },
};

function boxDist(x, z, b) {
  const cx = Math.max(b.minX, Math.min(x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  return Math.hypot(x - cx, z - cz);
}

function placeClutter(zone, r, stations, boxes, L) {
  const out = [];
  const rect = zone.rect;
  const doors = [];
  for (const w of L.walls) for (const c of w.doors ?? []) doors.push(w.x === undefined ? { x: c, z: w.z } : { x: w.x, z: c });
  const zoneStands = stations.map((s) => s.stand);
  let guard = 0;
  while (out.length < zone.clutter.count && guard++ < 4000) {
    const kind = zone.clutter.kinds[r.int(zone.clutter.kinds.length)];
    const spec = CLUTTER[kind];
    const x = r.float(rect.minX + 1.2, rect.maxX - 1.2);
    const z = r.float(rect.minZ + 1.2, rect.maxZ - 1.2);
    if (Math.hypot(x - L.spawn.x, z - L.spawn.z) < 4) continue;
    if (zoneStands.some((s) => Math.hypot(s.x - x, s.z - z) < spec.r + 1.1)) continue;
    if (boxes.some((b) => boxDist(x, z, b) < spec.r + (spec.solid ? 1.0 : 0.15))) continue;
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 3.2)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + spec.r + (spec.solid && o.solid ? 1.0 : 0.2))) continue;
    const c = { kind, x, z, ry: r() * Math.PI * 2, r: spec.r, solid: spec.solid, zone: zone.id, s: 0.8 + r() * 0.4 };
    if (spec.solid) c.box = { id: `clutter-${out.length}`, type: 'clutter', x, z, w: spec.r * 1.6, d: spec.r * 1.6, h: spec.h, render: false };
    out.push(c);
  }
  return out;
}
