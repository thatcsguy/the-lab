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
  const cl = BUILT.clusters;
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
  const off = cl.filter((c) => Math.abs(Math.sin(2 * c.ry)) > 0.05).length;
  assert.ok(off / cl.length > 0.3, `only ${off} of ${cl.length} clusters are off-axis`);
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
