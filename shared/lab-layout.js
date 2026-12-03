// Shared between the server (Node) and the client (browser, served at /shared/).
// Everything here is plain data + tiny pure helpers so both sides agree on the
// room, the furniture colliders and the movement rules.

import { LAYOUT, ALARM_BUTTON } from './layout/lab.js';
import { buildLayout } from './layout/build.js';

// The room, stations and furniture are generated from shared/layout/lab.js.
export const BUILT = buildLayout(LAYOUT);
export const ROOM = BUILT.room;
export const STATIONS = BUILT.stations;
export const FURNITURE = BUILT.furniture;
export { LAYOUT, ALARM_BUTTON };

export const PLAYER_RADIUS = 0.35;

export const MOVE = {
  run: 4.5, // m/s forward and strafe
  back: 2.5, // m/s backpedal
  turn: Math.PI, // rad/s keyboard turning
  jump: 6, // m/s initial jump velocity (apex ~1.2 m, enough to hop onto a bench)
  gravity: 15, // m/s^2
};

export const NET = {
  sendHz: 15, // client -> server position updates
  snapHz: 15, // server -> client snapshots
  interpDelayMs: 120, // remote players are rendered this far in the past
};

// Server-side sanity limit for horizontal speed (run speed plus slack for jitter).
export const MAX_SPEED = MOVE.run * 1.6;

export const SPAWN = BUILT.spawn;

// How close (metres, from the station's stand point) you must be to start a
// station, and how far you can wander before you're kicked off it.
export const STATION_REACH = 2.2;
export const STATION_LEAVE = 3.5;

export function colliders() {
  return BUILT.colliders;
}

export function clampToRoom(x, z, r = PLAYER_RADIUS) {
  return [
    Math.min(ROOM.maxX - r, Math.max(ROOM.minX + r, x)),
    Math.min(ROOM.maxZ - r, Math.max(ROOM.minZ + r, z)),
  ];
}

// Colliders are axis-aligned boxes { minX, maxX, minZ, maxZ, h }. A rotated
// one also carries { cx, cz, hw, hd, cos, sin } (its AABB is still set, as a
// quick reject). `minY` marks something hanging from the ceiling.

// Closest point of a collider's footprint to (x, z): returns squared distance.
export function boxDist2(b, x, z) {
  if (b.cos !== undefined) {
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cos - dz * b.sin;
    const lz = dx * b.sin + dz * b.cos;
    const ex = lx - Math.max(-b.hw, Math.min(lx, b.hw));
    const ez = lz - Math.max(-b.hd, Math.min(lz, b.hd));
    return ex * ex + ez * ez;
  }
  const cx = Math.max(b.minX, Math.min(x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  return (x - cx) * (x - cx) + (z - cz) * (z - cz);
}

// Returns true if a circle of radius r at (x, z) overlaps a collider, ignoring
// colliders the player is standing on top of (y >= collider height).
export function hitsCollider(x, z, y, boxes, r = PLAYER_RADIUS) {
  for (const b of boxes) {
    if (y >= b.h - 0.05) continue;
    if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
    if (boxDist2(b, x, z) < r * r) return true;
  }
  return false;
}

// Height of the surface under (x, z): the floor, or the top of a collider the
// player's circle overlaps and is already at or above.
export function groundHeight(x, z, y, boxes, r = PLAYER_RADIUS) {
  let g = 0;
  for (const b of boxes) {
    if (y < b.h - 0.05) continue;
    if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) continue;
    if (boxDist2(b, x, z) < r * r * 0.5) g = Math.max(g, b.h);
  }
  return g;
}

export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
