// Shared between the server (Node) and the client (browser, served at /shared/).
// Everything here is plain data + tiny pure helpers so both sides agree on the
// room, the furniture colliders and the movement rules.

export const ROOM = { minX: -12, maxX: 12, minZ: -9, maxZ: 9, height: 5 };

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

export const SPAWN = { x: 0, z: 6 };

// Furniture. x/z is the centre, w is size on X, d is size on Z, h is height.
// Every entry is also an axis-aligned collider for walking.
export const FURNITURE = [
  { id: 'bench-west', type: 'bench', x: -5, z: 0, w: 4, d: 1.2, h: 0.95 },
  { id: 'bench-east', type: 'bench', x: 5, z: 0, w: 4, d: 1.2, h: 0.95 },
  { id: 'bench-back', type: 'bench', x: 0, z: -3.5, w: 5, d: 1.2, h: 0.95 },
  { id: 'shelf-back-1', type: 'shelf', x: -8.5, z: -8.6, w: 3, d: 0.6, h: 2.6 },
  { id: 'shelf-back-2', type: 'shelf', x: -4.5, z: -8.6, w: 3, d: 0.6, h: 2.6 },
  { id: 'shelf-left-1', type: 'shelf', x: -11.6, z: -3, w: 0.6, d: 3, h: 2.6 },
  { id: 'shelf-left-2', type: 'shelf', x: -11.6, z: 1, w: 0.6, d: 3, h: 2.6 },
  { id: 'coil', type: 'coil', x: 8, z: -6, w: 1.6, d: 1.6, h: 3.6 },
  { id: 'tank', type: 'tank', x: -8, z: 5.5, w: 1.8, d: 1.8, h: 2.6 },
  { id: 'crate-1', type: 'crate', x: 10.2, z: 7.2, w: 1.4, d: 1.4, h: 1.4 },
  { id: 'crate-2', type: 'crate', x: 8.6, z: 7.6, w: 1.2, d: 1.2, h: 1.0 },
  { id: 'pedestal', type: 'pedestal', x: 3.5, z: 2.5, w: 0.6, d: 0.6, h: 1.0 },
];

// The one interactive object in the skeleton: a big red button on the pedestal
// that toggles the lab alarm. It exists to prove out the discrete-event path
// that puzzles will use later.
export const ALARM_BUTTON = { x: 3.5, z: 2.5, reach: 1.8 };

export function colliders() {
  return FURNITURE.map((f) => ({
    minX: f.x - f.w / 2,
    maxX: f.x + f.w / 2,
    minZ: f.z - f.d / 2,
    maxZ: f.z + f.d / 2,
    h: f.h,
  }));
}

export function clampToRoom(x, z, r = PLAYER_RADIUS) {
  return [
    Math.min(ROOM.maxX - r, Math.max(ROOM.minX + r, x)),
    Math.min(ROOM.maxZ - r, Math.max(ROOM.minZ + r, z)),
  ];
}

// Returns true if a circle of radius r at (x, z) overlaps a collider, ignoring
// colliders the player is standing on top of (y >= collider height).
export function hitsCollider(x, z, y, boxes, r = PLAYER_RADIUS) {
  for (const b of boxes) {
    if (y >= b.h - 0.05) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

// Height of the surface under (x, z): the floor, or the top of a collider the
// player's circle overlaps and is already at or above.
export function groundHeight(x, z, y, boxes, r = PLAYER_RADIUS) {
  let g = 0;
  for (const b of boxes) {
    if (y < b.h - 0.05) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < r * r * 0.5) g = Math.max(g, b.h);
  }
  return g;
}

export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
