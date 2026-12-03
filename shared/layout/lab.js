// THE LAB LAYOUT. This is the file to edit when rearranging the room.
//
// Everything is in metres. x runs west (-) to east (+), z runs north (-) to
// south (+). The room is one big box split into wings by low partition walls.
// Each zone owns a rectangle and a generator that places its stations; the
// same seed always gives the same layout on the server and every client.
//
// Station ids are `<zone id>-<n>` (e.g. "dec-017"). Saved progress is keyed by
// id, so reordering zones is safe, but changing a zone's generator renumbers
// its stations (fine while we're building; restart with LAB_RESET=1).
//
// Generators (see build.js):
//   islands  rows of bench islands, `perIsland` stations on each (2 per long side)
//   banks    back-to-back cabinet banks running along z, `perSide` per face
//   pods     pinwheels of 4 tables around a central bin
// Each takes `skip: [[col, row], ...]` to leave holes for set dressing.

export const LAYOUT = {
  seed: 'lab-v1',
  room: { minX: -46, maxX: 46, minZ: -26, maxZ: 26, height: 5.5 },
  spawn: { x: 0, z: 19 },

  // Partition walls. A wall runs along x (`z` fixed) or along z (`x` fixed),
  // with door gaps centred on `doors`.
  wallHeight: 2.4,
  wallThickness: 0.3,
  walls: [
    { x: -16, from: -26, to: 26, doors: [-15, 2, 17], doorWidth: 5 },
    { x: 16, from: -26, to: 26, doors: [-15, 2, 17], doorWidth: 5 },
    { z: 10, from: -16, to: 16, doors: [-8, 8], doorWidth: 6 },
  ],

  zones: [
    {
      id: 'dec',
      name: 'Wet Lab',
      puzzle: 'decanting',
      color: '#2ec4b6',
      rect: { minX: -46, maxX: -16, minZ: -26, maxZ: 26 },
      count: 100,
      gen: {
        kind: 'islands',
        origin: [-40.5, -19.2],
        cols: 4,
        rows: 7,
        pitchX: 6.5,
        pitchZ: 6.4,
        island: { w: 3.6, d: 1.8, h: 0.95 },
        perIsland: 4,
        landmark: [1, 3], // the big vat goes in this skipped slot
        skip: [
          [1, 3],
          [2, 0],
          [3, 6],
        ],
        jitter: 0.3,
      },
      // Tier counts, in the order of the puzzle's TIERS. Easy ones go nearest the hub.
      tiers: { easy: 30, medium: 25, hard: 20, hidden: 25 },
      tierOrder: 'nearSpawnEasy',
      clutter: { count: 26, kinds: ['barrel', 'bucket', 'puddle', 'puddle', 'crate'] },
    },
    {
      id: 'pat',
      name: 'Switch Room',
      puzzle: 'patchpanel',
      color: '#ff9f43',
      rect: { minX: 16, maxX: 46, minZ: -26, maxZ: 26 },
      count: 100,
      gen: {
        kind: 'banks',
        origin: [21.5, -16],
        cols: 4,
        rows: 3,
        pitchX: 6.6,
        pitchZ: 14,
        cabinet: { w: 1.0, d: 0.6, h: 1.8 },
        perSide: 5,
        landmark: [0, 2], // the server tower goes in this skipped slot
        skip: [
          [0, 2],
          [3, 0],
        ],
        jitter: 0.2,
      },
      tiers: { easy: 35, medium: 40, hard: 25 },
      tierOrder: 'nearSpawnEasy',
      clutter: { count: 22, kinds: ['spool', 'cableHeap', 'crate', 'cableHeap'] },
    },
    {
      id: 'shd',
      name: 'Glassworks',
      puzzle: 'shards',
      color: '#b388ff',
      rect: { minX: -16, maxX: 16, minZ: -26, maxZ: 10 },
      count: 100,
      gen: {
        kind: 'pods',
        origin: [-12, -21.2],
        cols: 5,
        rows: 5,
        pitchX: 6,
        pitchZ: 6.3,
        table: { w: 1.4, d: 0.9, h: 0.9 },
        perPod: 4,
        skip: [],
        jitter: 0.2,
      },
      tiers: { easy: 35, medium: 30, hard: 35 },
      tierOrder: 'nearSpawnEasy',
      clutter: { count: 14, kinds: ['glassBin', 'crate', 'bucket'] },
    },
    {
      id: 'hub',
      name: 'Break Room',
      floor: '#d9d2bd',
      rect: { minX: -16, maxX: 16, minZ: 10, maxZ: 26 },
    },
  ],

  // Hand-placed furniture: x/z centre, w (x size), d (z size), h (height).
  props: [
    { id: 'pedestal', type: 'pedestal', x: 4, z: 15.5, w: 0.6, d: 0.6, h: 1.0 },
    { id: 'coil', type: 'coil', x: 12, z: 14, w: 1.6, d: 1.6, h: 3.6 },
    { id: 'tank', type: 'tank', x: -12, z: 14, w: 1.8, d: 1.8, h: 2.6 },
    { id: 'shelf-hub-1', type: 'shelf', x: -9, z: 25.6, w: 3, d: 0.6, h: 2.6 },
    { id: 'shelf-hub-2', type: 'shelf', x: 9, z: 25.6, w: 3, d: 0.6, h: 2.6 },
    { id: 'couch', type: 'couch', x: -4, z: 23.4, w: 3.2, d: 1.0, h: 0.9 },
    { id: 'table-hub', type: 'coffeeTable', x: -4, z: 21.4, w: 1.6, d: 0.8, h: 0.45 },
    { id: 'vending', type: 'vending', x: 14.9, z: 22, w: 1.2, d: 1.0, h: 2.2 },
    { id: 'crate-hub-1', type: 'crate', x: -14.6, z: 24.4, w: 1.4, d: 1.4, h: 1.4 },
    { id: 'crate-hub-2', type: 'crate', x: -13.1, z: 24.8, w: 1.0, d: 1.0, h: 0.9 },
    { id: 'lockers', type: 'lockers', x: 4.5, z: 25.6, w: 4, d: 0.6, h: 2.0 },
    { id: 'shelf-hub-3', type: 'shelf', x: -3.2, z: 10.5, w: 3, d: 0.6, h: 2.0 },
    { id: 'shelf-hub-4', type: 'shelf', x: 3.2, z: 10.5, w: 3, d: 0.6, h: 2.0 },
    { id: 'lockers-2', type: 'lockers', x: 0.3, z: 25.6, w: 4, d: 0.6, h: 2.0 },
    { id: 'mop-2', type: 'mopBucket', x: 10.6, z: 23.6, w: 0.5, d: 0.5, h: 0.45 },
    { id: 'crate-hub-3', type: 'crate', x: 13.5, z: 25.1, w: 1.0, d: 1.0, h: 0.9 },
    { id: 'crate-hub-4', type: 'crate', x: -11.4, z: 25.2, w: 0.8, d: 0.8, h: 0.7 },
    { id: 'cooler', type: 'waterCooler', x: 14.95, z: 20.6, w: 0.5, d: 0.5, h: 1.3 },
    { id: 'mop', type: 'mopBucket', x: -2.4, z: 15.6, w: 0.5, d: 0.5, h: 0.45 },
    { id: 'notice', type: 'noticeboard', x: 15.75, z: 12.2, w: 0.1, d: 2.4, h: 0.1 },
    { id: 'rug', type: 'rug', x: 0, z: 15.2, w: 7, d: 3.4, h: 0.01 },
    // Glassworks centrepiece: a glowing kiln hood hanging over the middle pod.
    { id: 'kiln', type: 'kiln', x: 0, z: -8.6, w: 0.01, d: 0.01, h: 0 },
  ],

  // The scoreboard on the hub's north wall faces south.
  board: { x: 0, z: 10.2, y: 2.9, w: 8, h: 2.6 },
};

// The big red alarm button from the skeleton, kept for fun.
export const ALARM_BUTTON = { x: 4, z: 15.5, reach: 1.8 };
