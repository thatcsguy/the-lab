import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIONS, BUILT, LAYOUT, ROOM, hitsCollider, PLAYER_RADIUS } from '../shared/lab-layout.js';
import { flood } from '../shared/layout/grid.js';

test('100 stations of each puzzle with unique ids and the right tier mix', () => {
  const ids = new Set(STATIONS.map((s) => s.id));
  assert.equal(ids.size, STATIONS.length);
  for (const j of LAYOUT.jobs.filter((j) => j.puzzle)) {
    const mine = STATIONS.filter((s) => s.job === j.id);
    assert.equal(mine.length, j.count);
    for (const [tier, n] of Object.entries(j.tiers)) assert.equal(mine.filter((s) => s.tier === tier).length, n, `${j.id} ${tier}`);
  }
});

test('stations come in clusters of 1 to 4 of one kind, none in the break room', () => {
  const hub = LAYOUT.hub.rect;
  const byCluster = new Map();
  for (const s of STATIONS) {
    if (!byCluster.has(s.cluster)) byCluster.set(s.cluster, []);
    byCluster.get(s.cluster).push(s);
    assert.ok(!(s.x > hub.minX && s.x < hub.maxX && s.z > hub.minZ && s.z < hub.maxZ), `${s.id} is in the break room`);
  }
  for (const list of byCluster.values()) {
    assert.ok(list.length >= 1 && list.length <= 4);
    assert.equal(new Set(list.map((s) => s.job)).size, 1);
  }
});

test('every stand point is inside the room, clear of furniture, and reachable from spawn', () => {
  const grid = BUILT.grid;
  for (const s of STATIONS) {
    const { x, z } = s.stand;
    assert.ok(x > ROOM.minX + PLAYER_RADIUS && x < ROOM.maxX - PLAYER_RADIUS && z > ROOM.minZ + PLAYER_RADIUS && z < ROOM.maxZ - PLAYER_RADIUS, s.id);
    assert.equal(hitsCollider(x, z, 0, BUILT.colliders), false, `${s.id} stand is blocked`);
    assert.ok(BUILT.reach[grid.idx(x, z)], `${s.id} stand is unreachable`);
  }
  for (const c of BUILT.cabinets) {
    assert.equal(hitsCollider(c.stand.x, c.stand.z, 0, BUILT.colliders), false, `${c.id} stand is blocked`);
    assert.ok(BUILT.reach[grid.idx(c.stand.x, c.stand.z)], `${c.id} stand is unreachable`);
  }
});

test('the reach grid agrees with the real colliders (spot check)', () => {
  // A reachable cell's centre must not be inside a collider for the player.
  const grid = BUILT.grid;
  let checked = 0;
  for (let k = 0; k < grid.n; k += 37) {
    if (!BUILT.reach[k]) continue;
    const x = grid.cx(k % grid.nx);
    const z = grid.cz(Math.floor(k / grid.nx));
    assert.equal(hitsCollider(x, z, 0, BUILT.colliders, PLAYER_RADIUS * 0.9), false, `reachable cell at ${x},${z} is inside furniture`);
    checked++;
  }
  assert.ok(checked > 1000);
});

test('every loose item spot can be reached and picked up', () => {
  const grid = BUILT.grid;
  assert.equal(BUILT.itemSpots.length, LAYOUT.filing.items);
  for (const s of BUILT.itemSpots) {
    let ok = false;
    grid.each({ x: s.x, z: s.z, w: 0, d: 0 }, 1.2, (k) => (ok = !!BUILT.reach[k]));
    assert.ok(ok, `item spot ${s.x.toFixed(1)},${s.z.toFixed(1)} is out of reach`);
  }
});

test('the kinds are mixed all over the lab, not in wings', () => {
  // Split the room (minus the hub strip) into 4 x 2 sectors: every sector has every kind.
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 2; j++) {
      const x0 = ROOM.minX + (i * (ROOM.maxX - ROOM.minX)) / 4;
      const x1 = x0 + (ROOM.maxX - ROOM.minX) / 4;
      const z0 = ROOM.minZ + (j * (ROOM.maxZ - ROOM.minZ)) / 2;
      const z1 = z0 + (ROOM.maxZ - ROOM.minZ) / 2;
      const here = STATIONS.filter((s) => s.x >= x0 && s.x < x1 && s.z >= z0 && s.z < z1);
      // Sectors that take in part of the break room have less floor to fill.
      const hub = LAYOUT.hub.rect;
      const min = x1 > hub.minX && x0 < hub.maxX && z1 > hub.minZ ? 1 : 4;
      for (const job of ['dec', 'pat', 'shd']) {
        assert.ok(here.filter((s) => s.job === job).length >= min, `sector ${i},${j} has too few ${job}`);
      }
    }
  }
  // No big single-kind blob: link clusters of a kind closer than 6.5 m; no group above 18 stations.
  // (Wall-mounted fuse boxes are spread along the walls on their own: see the fuse box test.)
  const cl = BUILT.clusters.map((c, i) => (c.wall ? { ...c, job: `wall-${i}` } : c));
  const size = new Map();
  for (const s of STATIONS) size.set(s.cluster, (size.get(s.cluster) ?? 0) + 1);
  const seen = new Set();
  for (let a = 0; a < cl.length; a++) {
    if (seen.has(a)) continue;
    let total = 0;
    const stack = [a];
    seen.add(a);
    while (stack.length) {
      const k = stack.pop();
      total += size.get(k) ?? 0;
      for (let b = 0; b < cl.length; b++) {
        if (seen.has(b) || cl[b].job !== cl[k].job) continue;
        if (Math.hypot(cl[b].x - cl[k].x, cl[b].z - cl[k].z) < 6.5) {
          seen.add(b);
          stack.push(b);
        }
      }
    }
    assert.ok(total <= 18, `a ${cl[a].job} group of ${total} stations`);
  }
  // Plenty of crooked furniture.
  const floor = cl.filter((c) => !c.wall);
  const off = floor.filter((c) => Math.abs(Math.sin(2 * c.ry)) > 0.05).length;
  assert.ok(off / floor.length > 0.3, `only ${off} of ${floor.length} clusters are off-axis`);
});

test('spawn is free and the layout is deterministic', async () => {
  assert.equal(hitsCollider(LAYOUT.spawn.x, LAYOUT.spawn.z, 0, BUILT.colliders), false);
  const { buildLayout } = await import('../shared/layout/build.js');
  assert.equal(buildLayout(LAYOUT).hash, BUILT.hash);
});

test('flood fill sanity: a walled-off cell is unreachable', () => {
  const grid = BUILT.grid;
  const blocked = grid.layer();
  grid.mark(blocked, { x: 0, z: 0, w: 3, d: 3 }, 0);
  grid.mark(blocked, { x: 0, z: 0, w: 2, d: 2 }, 0, 0);
  const r = flood(grid, blocked, 10, 10);
  assert.equal(r[grid.idx(0, 0)], 0);
  assert.equal(r[grid.idx(10, 10)], 1);
});

test('fuse boxes hang on walls all around the lab, each chaotic one in sight of what it powers', () => {
  const job = LAYOUT.jobs.find((j) => j.mount === 'wall');
  const boxes = STATIONS.filter((s) => s.job === job.id);
  assert.equal(boxes.length, job.count);
  const walls = BUILT.furniture.filter((f) => f.type === 'wall');
  for (const s of boxes) {
    // The back of the box is against a wall: an outer wall or a wall segment.
    const bx = s.x - Math.sin(s.ry) * (s.depth / 2 + 0.2);
    const bz = s.z - Math.cos(s.ry) * (s.depth / 2 + 0.2);
    const onOuter = bx <= ROOM.minX + 0.01 || bx >= ROOM.maxX - 0.01 || bz <= ROOM.minZ + 0.01 || bz >= ROOM.maxZ - 0.01;
    const onWall = walls.some((f) => Math.abs(bx - f.x) <= f.w / 2 + 0.05 && Math.abs(bz - f.z) <= f.d / 2 + 0.05);
    assert.ok(onOuter || onWall, `${s.id} is not on a wall`);
    assert.equal(s.mount, 'wall');
  }
  // Spread out: no two closer than the spacing, and boxes in every quarter of the room.
  const F = LAYOUT.fuseBoxes;
  for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= F.spacing - 1e-6, `${a.id} and ${b.id} are too close`);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    assert.ok(boxes.filter((s) => Math.sign(s.x) === sx && Math.sign(s.z) === sz).length >= 5, `quarter ${sx},${sz} has too few fuse boxes`);
  }
  const chaotic = boxes.filter((s) => s.tier === 'chaotic');
  assert.deepEqual(chaotic.map((s) => s.powers).sort(), F.chaotic.map((c) => c.powers).sort());
  for (const s of chaotic) {
    const P = LAYOUT.landmarks[s.powers];
    const d = Math.hypot(P.x - s.x, P.z - s.z);
    assert.ok(d < 12, `${s.id} is ${d.toFixed(1)} m from the ${s.powers}`);
    // Facing it.
    assert.ok((P.x - s.x) * Math.sin(s.ry) + (P.z - s.z) * Math.cos(s.ry) > 0, `${s.id} turns its back on the ${s.powers}`);
  }
});

test('the monster lies on its slab near the middle of the room, with a clear pad round it', () => {
  const M = LAYOUT.landmarks.monster;
  const slab = BUILT.furniture.find((f) => f.id === 'monster-slab');
  assert.ok(slab, 'no slab');
  const cx = (ROOM.minX + ROOM.maxX) / 2;
  const cz = (ROOM.minZ + ROOM.maxZ) / 2;
  assert.ok(Math.hypot(slab.x - cx, slab.z - cz) < 6, `the slab is ${Math.hypot(slab.x - cx, slab.z - cz).toFixed(1)} m from the centre`);
  // Nothing else stands on the pad: stations, cabinets, bookcases, furniture, clutter.
  const P = M.pad;
  const inPad = (x, z, pad = 0) => Math.abs(x - P.x) < P.w / 2 + pad && Math.abs(z - P.z) < P.d / 2 + pad;
  // Does a (possibly rotated) footprint overlap the pad?
  const overlaps = (f) => {
    const c = Math.abs(Math.cos(f.ry ?? 0));
    const s = Math.abs(Math.sin(f.ry ?? 0));
    const ex = (c * f.w) / 2 + (s * f.d) / 2;
    const ez = (s * f.w) / 2 + (c * f.d) / 2;
    return Math.abs(f.x - P.x) < P.w / 2 + ex && Math.abs(f.z - P.z) < P.d / 2 + ez;
  };
  for (const s of STATIONS) assert.ok(!inPad(s.x, s.z) && !inPad(s.stand.x, s.stand.z), `${s.id} is on the monster's pad`);
  for (const c of BUILT.cabinets) assert.ok(!overlaps(c), `${c.id} is on the monster's pad`);
  for (const c of BUILT.bookcases) assert.ok(!overlaps(c), `${c.id} is on the monster's pad`);
  for (const f of BUILT.furniture) if (!String(f.id).startsWith('monster-') && f.w > 0.05) assert.ok(!overlaps(f), `${f.id} is on the monster's pad`);
  for (const c of BUILT.clutter) assert.ok(!overlaps(c), `a ${c.kind} is on the monster's pad`);
  for (const s of BUILT.soft) if (['stool', 'cone', 'bucket'].includes(s.kind)) assert.ok(!inPad(s.x, s.z), `a ${s.kind} is on the monster's pad`);
  for (const s of BUILT.itemSpots) assert.ok(!inPad(s.x, s.z), `item spot ${s.x.toFixed(1)},${s.z.toFixed(1)} is on the monster's pad`);
  for (const s of BUILT.bookSpots) assert.ok(!inPad(s.x, s.z), `book pile ${s.x.toFixed(1)},${s.z.toFixed(1)} is on the monster's pad`);
});

test('you can walk all the way round the slab', () => {
  const grid = BUILT.grid;
  const slab = BUILT.furniture.find((f) => f.id === 'monster-slab');
  const hw = slab.w / 2;
  const hd = slab.d / 2;
  // Beside every stretch of every side there is a reachable cell within 1.2 m
  // of the slab (north and south: every metre along it).
  const near = (x0, x1, z0, z1) => {
    let ok = false;
    grid.each({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 }, 0, (k) => (ok = !!BUILT.reach[k]));
    return ok;
  };
  for (let u = -hw + 0.5; u <= hw - 0.5 + 1e-6; u += 1) {
    const x = slab.x + u;
    assert.ok(near(x - 0.25, x + 0.25, slab.z - hd - 1.2, slab.z - hd), `north of the slab is unreachable at x ${x.toFixed(1)}`);
    assert.ok(near(x - 0.25, x + 0.25, slab.z + hd, slab.z + hd + 1.2), `south of the slab is unreachable at x ${x.toFixed(1)}`);
  }
  assert.ok(near(slab.x - hw - 1.2, slab.x - hw, slab.z - 0.3, slab.z + 0.3), 'west end of the slab is unreachable');
  assert.ok(near(slab.x + hw, slab.x + hw + 1.2, slab.z - 0.3, slab.z + 0.3), 'east end of the slab is unreachable');
});
