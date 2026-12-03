// Expands the declarative LAYOUT (lab.js) into concrete furniture, stations,
// cabinets, clutter, item spots and colliders. Pure and deterministic: server
// and client both call buildLayout() and get identical results.
//
// Conventions:
//   - A station's `ry` is the yaw of its front face: the front points along
//     (sin ry, cos ry). Props are modelled facing local +z.
//   - The player stands at `stand`, facing the station (player yaw === ry).
//   - Furniture may be rotated (`ry`); its collider is then oriented too (see
//     shared/lab-layout.js).
import { hashString } from '../rng.js';
import { generateMess } from './mess.js';

export function buildLayout(L) {
  const m = generateMess(L);
  const stations = m.stations.map((s, idx) => ({
    ...s,
    idx,
    zone: s.job, // older name, kept for anything that still reads it
    seed: hashString(`${L.seed}:${s.id}`),
  }));
  const furniture = m.furniture;
  const colliders = [...furniture.filter((f) => f.collide !== false), ...m.clutter].map(toBox);
  const r3 = (n) => Math.round(n * 1000) / 1000;
  return {
    room: L.room,
    spawn: L.spawn,
    hub: L.hub,
    jobs: L.jobs,
    zones: L.jobs, // older name
    furniture,
    stations,
    cabinets: m.cabinets,
    itemSpots: m.itemSpots,
    bookcases: m.bookcases,
    bookSpots: m.bookSpots,
    clutter: m.clutter,
    soft: m.soft,
    decor: m.decor,
    clusters: m.clusters,
    colliders,
    grid: m.grid,
    reach: m.reach,
    hash: hashString(
      JSON.stringify([
        stations.map((s) => [s.id, s.type, s.tier, r3(s.x), r3(s.z), r3(s.ry)]),
        m.cabinets.map((c) => [c.id, c.tier, r3(c.x), r3(c.z)]),
        m.itemSpots.map((s) => [r3(s.x), r3(s.z)]),
        m.bookcases.map((c) => [c.id, r3(c.x), r3(c.z)]),
        m.bookSpots.map((s) => [r3(s.x), r3(s.z), s.n]),
      ]),
    ),
  };
}

const QUARTER = Math.PI / 2;

export function toBox(f) {
  const ry = f.ry ?? 0;
  const q = ry / QUARTER;
  const snapped = Math.abs(q - Math.round(q)) < 1e-6;
  if (snapped) {
    const odd = Math.abs(Math.round(q)) % 2 === 1;
    const w = odd ? f.d : f.w;
    const d = odd ? f.w : f.d;
    return { minX: f.x - w / 2, maxX: f.x + w / 2, minZ: f.z - d / 2, maxZ: f.z + d / 2, h: f.h };
  }
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const ex = (Math.abs(c) * f.w) / 2 + (Math.abs(s) * f.d) / 2;
  const ez = (Math.abs(s) * f.w) / 2 + (Math.abs(c) * f.d) / 2;
  return { minX: f.x - ex, maxX: f.x + ex, minZ: f.z - ez, maxZ: f.z + ez, h: f.h, cx: f.x, cz: f.z, hw: f.w / 2, hd: f.d / 2, cos: c, sin: s };
}
