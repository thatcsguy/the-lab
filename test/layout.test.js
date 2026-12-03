import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATIONS, BUILT, LAYOUT, ROOM, hitsCollider, PLAYER_RADIUS } from '../shared/lab-layout.js';

test('100 stations of each puzzle with unique ids and the right tier mix', () => {
  const ids = new Set(STATIONS.map((s) => s.id));
  assert.equal(ids.size, STATIONS.length);
  for (const z of LAYOUT.zones.filter((z) => z.puzzle)) {
    const mine = STATIONS.filter((s) => s.zone === z.id);
    assert.equal(mine.length, z.count);
    for (const [tier, n] of Object.entries(z.tiers)) assert.equal(mine.filter((s) => s.tier === tier).length, n, `${z.id} ${tier}`);
  }
});

test('every stand point is inside the room and walkable', () => {
  for (const s of STATIONS) {
    const { x, z } = s.stand;
    assert.ok(x > ROOM.minX + PLAYER_RADIUS && x < ROOM.maxX - PLAYER_RADIUS && z > ROOM.minZ + PLAYER_RADIUS && z < ROOM.maxZ - PLAYER_RADIUS, s.id);
    assert.equal(hitsCollider(x, z, 0, BUILT.colliders), false, `${s.id} stand is blocked`);
  }
});

test('spawn is free and the layout is deterministic', async () => {
  assert.equal(hitsCollider(LAYOUT.spawn.x, LAYOUT.spawn.z, 0, BUILT.colliders), false);
  const { buildLayout } = await import('../shared/layout/build.js');
  assert.equal(buildLayout(LAYOUT).hash, BUILT.hash);
});
