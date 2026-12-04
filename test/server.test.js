import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { ALARM_BUTTON, STATIONS } from '../shared/lab-layout.js';

let srv;
let url;

before(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1', game: { quiet: true, warmup: false } });
  url = `ws://127.0.0.1:${srv.port}/ws`;
});

after(() => {
  for (const c of srv.wss.clients) c.terminate();
  srv.server.close();
});

// Connects, says hello, and collects every message.
function client(name) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const msgs = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      msgs.push(m);
      for (const w of [...waiters]) {
        if (w.pred(m)) {
          waiters.splice(waiters.indexOf(w), 1);
          w.resolve(m);
        }
      }
    });
    const c = {
      ws,
      msgs,
      send: (m) => ws.send(JSON.stringify(m)),
      wait(pred, ms = 2000) {
        const found = msgs.find(pred);
        if (found) return Promise.resolve(found);
        return new Promise((res, rej) => {
          const w = { pred, resolve: res };
          waiters.push(w);
          setTimeout(() => rej(new Error('timed out waiting for message')), ms);
        });
      },
      close: () => ws.close(),
    };
    ws.on('open', () => {
      c.send({ t: 'hello', name });
      resolve(c);
    });
  });
}

test('two players see each other join, move and leave', async () => {
  const a = await client('Alice');
  const welcomeA = await a.wait((m) => m.t === 'welcome');
  const b = await client('Bob');
  const welcomeB = await b.wait((m) => m.t === 'welcome');

  assert.equal(welcomeB.players.length, 2);
  const join = await a.wait((m) => m.t === 'join');
  assert.equal(join.player.name, 'Bob');

  const start = welcomeA.players.find((p) => p.id === welcomeA.id);
  a.send({ t: 'state', x: start.x + 0.3, y: 0, z: start.z, yaw: 1 });
  const snap = await b.wait((m) => m.t === 'snap' && m.p.some(([id, x]) => id === welcomeA.id && Math.abs(x - (start.x + 0.3)) < 1e-3));
  assert.ok(snap.time > 0);

  b.close();
  const leave = await a.wait((m) => m.t === 'leave');
  assert.equal(leave.id, welcomeB.id);
  a.close();
});

test('server corrects teleports and out-of-room positions', async () => {
  const a = await client('Mallory');
  const w = await a.wait((m) => m.t === 'welcome');
  a.send({ t: 'state', x: 100, y: 0, z: 0, yaw: 0 });
  const corr = await a.wait((m) => m.t === 'correct');
  const me = w.players.find((p) => p.id === w.id);
  assert.equal(corr.x, me.x);
  a.close();
});

test('alarm button toggles shared world state only when in reach', async () => {
  const a = await client('Igor');
  const b = await client('Fritz');
  const w = await a.wait((m) => m.t === 'welcome');
  await b.wait((m) => m.t === 'welcome');
  assert.equal(w.world.alarm, false);

  // Too far away: ignored.
  a.send({ t: 'event', kind: 'alarm.toggle' });

  // Walk to the button in legal steps.
  const me = w.players.find((p) => p.id === w.id);
  let { x, z } = me;
  const tx = ALARM_BUTTON.x + 1;
  const tz = ALARM_BUTTON.z;
  while (Math.hypot(tx - x, tz - z) > 0.01) {
    const d = Math.hypot(tx - x, tz - z);
    const step = Math.min(d, 0.25);
    x += ((tx - x) / d) * step;
    z += ((tz - z) / d) * step;
    a.send({ t: 'state', x, y: 0, z, yaw: 0 });
    await new Promise((r) => setTimeout(r, 70));
  }
  assert.ok(!a.msgs.some((m) => m.t === 'correct'), 'legal walk should not be corrected');
  assert.ok(!b.msgs.some((m) => m.t === 'world'), 'far-away press should be ignored');

  a.send({ t: 'event', kind: 'alarm.toggle' });
  const patch = await b.wait((m) => m.t === 'world');
  assert.equal(patch.patch.alarm, true);
  a.close();
  b.close();
});

test('serves the client and three.js', async () => {
  const base = `http://127.0.0.1:${srv.port}`;
  for (const p of ['/', '/js/main.js', '/shared/lab-layout.js', '/vendor/three/build/three.module.js']) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
  }
  const res = await fetch(base + '/shared/../package.json');
  assert.notEqual(res.status, 200);
});

// Walks a client to a station's stand point in small legal steps.
async function walkTo(c, start, target) {
  let { x, z } = start;
  for (let i = 0; i < 400; i++) {
    const dx = target.x - x;
    const dz = target.z - z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) break;
    const step = Math.min(d, 0.25);
    x += (dx / d) * step;
    z += (dz / d) * step;
    c.send({ t: 'state', x, y: 0, z, yaw: target.yaw ?? 0 });
    await new Promise((r) => setTimeout(r, 40));
  }
  return { x, z };
}

test('stations: welcome lists every station, claim near/far, busy, moves, release on disconnect', async () => {
  const a = await client('Ada');
  const wa = await a.wait((m) => m.t === 'welcome');
  assert.equal(wa.stations.steps.length, STATIONS.length);

  const st = STATIONS.find((s) => s.type === 'patchpanel' && s.tier === 'easy');
  // Too far away.
  a.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  const far = await a.wait((m) => m.t === 'puz' && m.err === 'far');
  assert.equal(far.s, st.idx);

  // Teleport is a dev command; use it to get next to the station quickly.
  a.send({ t: 'event', kind: 'dev.teleport', data: { x: st.stand.x, z: st.stand.z, yaw: st.stand.yaw } });
  await a.wait((m) => m.t === 'correct' && Math.abs(m.x - st.stand.x) < 1e-6);
  a.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  const open = await a.wait((m) => m.t === 'puz' && m.open);
  assert.ok(open.view.holes.length >= 8);

  // Another player sees the occupant, but no puzzle state, and can't claim it.
  const b = await client('Bob');
  const wb = await b.wait((m) => m.t === 'welcome');
  assert.deepEqual(wb.stations.occ, [[st.idx, wa.id]]);
  b.send({ t: 'event', kind: 'dev.teleport', data: { x: st.stand.x + 0.4, z: st.stand.z, yaw: 0 } });
  await b.wait((m) => m.t === 'correct');
  b.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  await b.wait((m) => m.t === 'puz' && m.err === 'busy');
  // Moves from a non-occupant are ignored.
  b.send({ t: 'event', kind: 'puz.move', data: { s: st.idx, m: { op: 'swap', a: 0, b: 1 } } });

  // A swap from the occupant is applied and acknowledged.
  a.send({ t: 'event', kind: 'puz.move', data: { s: st.idx, m: { op: 'swap', a: 0, b: 1 } } });
  const reply = await a.wait((m) => m.t === 'puz' && m.ack);
  assert.equal(reply.view.moves, 1);
  assert.ok(!b.msgs.some((m) => m.t === 'puz' && m.view), 'Bob never sees the puzzle');

  // Ada disconnects: the station is freed for everyone.
  a.close();
  await b.wait((m) => m.t === 'st' && m.u.some(([i, , occ]) => i === st.idx && occ === 0));
  b.close();
});

test('stations: solving locks the station and broadcasts step 10', async () => {
  const a = await client('Solver');
  await a.wait((m) => m.t === 'welcome');
  const st = STATIONS.find((s) => s.type === 'shards' && s.tier === 'easy');
  a.send({ t: 'event', kind: 'dev.teleport', data: { x: st.stand.x, z: st.stand.z, yaw: st.stand.yaw } });
  await a.wait((m) => m.t === 'correct');
  a.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  const open = await a.wait((m) => m.t === 'puz' && m.open);
  const n = open.view.pieces.length;
  for (let i = 0; i < n; i++) {
    a.send({ t: 'event', kind: 'puz.move', data: { s: st.idx, m: { op: 'drop', i, x: open.view.target.x, y: open.view.target.y, rot: 0 } } });
    await new Promise((r) => setTimeout(r, 110)); // stay under the event rate limit
  }
  await a.wait((m) => m.t === 'event' && m.kind === 'puz.solved' && m.data.s === st.idx);
  await a.wait((m) => m.t === 'st' && m.u.some(([i, step]) => i === st.idx && step === 10));
  a.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  await a.wait((m) => m.t === 'puz' && m.err === 'solved');
  a.close();
});

test('stations: walking away releases the station', async () => {
  const a = await client('Wanderer');
  const w = await a.wait((m) => m.t === 'welcome');
  const me = w.players.find((p) => p.id === w.id);
  const st = STATIONS.find((s) => s.type === 'decanting');
  a.send({ t: 'event', kind: 'dev.teleport', data: { x: st.stand.x, z: st.stand.z, yaw: st.stand.yaw } });
  await a.wait((m) => m.t === 'correct');
  a.send({ t: 'event', kind: 'puz.claim', data: { s: st.idx } });
  await a.wait((m) => m.t === 'puz' && m.open);
  await walkTo(a, st.stand, { x: st.stand.x, z: st.stand.z + (st.stand.z > 0 ? -4.5 : 4.5) });
  await a.wait((m) => m.t === 'puz' && m.closed === 'far', 4000);
  void me;
  a.close();
});

// ---- The Doctor's Filing System ---------------------------------------------

test('filing: welcome hides the rules; take, drop, wrong spits, right shelves, race, disconnect', async () => {
  const { BUILT } = await import('../shared/lab-layout.js');
  const a = await client('Filer');
  const b = await client('Fetcher');
  const wa = await a.wait((m) => m.t === 'welcome');
  const wb = await b.wait((m) => m.t === 'welcome');
  const f = wa.filing;
  assert.equal(f.cabs.length, BUILT.cabinets.length);
  assert.ok(f.items.length > 150);
  assert.ok(!JSON.stringify(f.cabs).includes('rule'), 'rules must not be sent');
  const looseIdx = f.st.findIndex((s) => s[0] === 0);
  const st = f.st[looseIdx];
  const tp = (c, x, z) => c.send({ t: 'event', kind: 'dev.teleport', data: { x, z, yaw: 0 } });
  const filMsg = (c, pred) => c.wait((m) => m.t === 'fil' && m.u && pred(m), 3000);

  // Too far: nothing happens.
  tp(a, st[1] + 6, st[3]);
  await a.wait((m) => m.t === 'correct');
  a.send({ t: 'event', kind: 'fil.take', data: { i: looseIdx } });
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(!a.msgs.some((m) => m.t === 'fil' && m.u?.some((u) => u[0] === looseIdx && u[1] === 1)));

  // Near: picked up, and the other player can't take it.
  a.msgs.length = 0;
  tp(a, st[1] + 0.5, st[3]);
  await a.wait((m) => m.t === 'correct');
  a.send({ t: 'event', kind: 'fil.take', data: { i: looseIdx } });
  await filMsg(a, (m) => m.u.some((u) => u[0] === looseIdx && u[1] === 1 && u[2] === wa.id));
  tp(b, st[1] + 0.5, st[3]);
  await b.wait((m) => m.t === 'correct');
  b.send({ t: 'event', kind: 'fil.take', data: { i: looseIdx } });
  await new Promise((r) => setTimeout(r, 250));
  assert.ok(!b.msgs.some((m) => m.t === 'fil' && m.u?.some((u) => u[0] === looseIdx && u[1] === 1 && u[2] === wb.id)));

  // A station can't be claimed with full hands.
  const stn = STATIONS[0];
  tp(a, stn.stand.x, stn.stand.z);
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: 'event', kind: 'puz.claim', data: { s: stn.idx } });
  await a.wait((m) => m.t === 'puz' && m.err === 'hands');

  // Drop lands loose on a walkable spot.
  a.msgs.length = 0;
  a.send({ t: 'event', kind: 'fil.drop' });
  const drop = await filMsg(a, (m) => m.u.some((u) => u[0] === looseIdx && u[1] === 0));
  const d = drop.u.find((u) => u[0] === looseIdx);
  assert.ok(BUILT.reach[BUILT.grid.idx(d[2], d[4])], 'dropped somewhere walkable');

  // Pick it up again and ask where it goes.
  tp(a, d[2] + 0.3, d[4]);
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: 'event', kind: 'fil.take', data: { i: looseIdx } });
  await filMsg(a, (m) => m.u.some((u) => u[0] === looseIdx && u[1] === 1));
  a.send({ t: 'event', kind: 'dev.answer' });
  const ans = (await a.wait((m) => m.t === 'fil' && m.answer)).answer;
  const cab = BUILT.cabinets[ans.c];
  tp(a, cab.stand.x, cab.stand.z);
  await new Promise((r) => setTimeout(r, 150));

  // Wrong slot (another cabinet's free slot is wrong for sure): spat out.
  const other = BUILT.cabinets.find((c) => c.idx !== ans.c && Math.hypot(c.stand.x - cab.stand.x, c.stand.z - cab.stand.z) < 30) ?? cab;
  // Place into a taken slot first: refused, item stays held.
  const takenSlot = f.st.find((s) => s[0] === 2 && s[1] === ans.c);
  a.send({ t: 'event', kind: 'fil.place', data: { c: ans.c, s: takenSlot[2] } });
  await a.wait((m) => m.t === 'fil' && m.err === 'taken');
  // Wrong compartment of the right cabinet: spat out.
  const g = f.cabs[ans.c].grid;
  const { compOf } = await import('../shared/filing/cabinet.js');
  const occupied = new Set(f.st.filter((s) => s[0] === 2 && s[1] === ans.c).map((s) => s[2]));
  const wrong = [...Array(g.PR * g.PC).keys()].find((s) => !occupied.has(s) && compOf(g, s) !== compOf(g, ans.s));
  a.msgs.length = 0;
  a.send({ t: 'event', kind: 'fil.place', data: { c: ans.c, s: wrong } });
  const spit = await a.wait((m) => m.t === 'fil' && m.fx?.some((x) => x[0] === looseIdx && x[1] === 'spit'), 3000);
  const sp = spit.u.find((u) => u[0] === looseIdx);
  assert.equal(sp[1], 0);
  assert.ok(BUILT.reach[BUILT.grid.idx(sp[2], sp[4])], 'spat out somewhere walkable');
  void other;

  // Fetch it and shelve it properly.
  tp(a, sp[2] + 0.3, sp[4]);
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: 'event', kind: 'fil.take', data: { i: looseIdx } });
  await filMsg(a, (m) => m.u.some((u) => u[0] === looseIdx && u[1] === 1));
  tp(a, cab.stand.x, cab.stand.z);
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: 'event', kind: 'fil.place', data: { c: ans.c, s: ans.s } });
  await a.wait((m) => m.t === 'fil' && m.fx?.some((x) => x[0] === looseIdx && x[1] === 'ok'), 3000);

  // Disconnect while carrying: the item drops where you stood.
  const next = f.st.findIndex((s, i) => s[0] === 0 && i !== looseIdx);
  const ns = f.st[next];
  tp(b, ns[1] + 0.4, ns[3]);
  await new Promise((r) => setTimeout(r, 150));
  b.send({ t: 'event', kind: 'fil.take', data: { i: next } });
  await filMsg(a, (m) => m.u.some((u) => u[0] === next && u[1] === 1));
  b.close();
  await filMsg(a, (m) => m.u.some((u) => u[0] === next && u[1] === 0));
  a.send({ t: 'event', kind: 'dev.reset' });
  a.close();
});

test('library: G drops the stack where you stand, the other player sees the pile, F at a station works after', async () => {
  const { BUILT } = await import('../shared/lab-layout.js');
  const a = await client('Reader');
  const b = await client('Watcher');
  const wa = await a.wait((m) => m.t === 'welcome');
  await b.wait((m) => m.t === 'welcome');
  const st = wa.library.st;
  const tp = (c, x, z, yaw = 0) => c.send({ t: 'event', kind: 'dev.teleport', data: { x, z, yaw } });
  const libMsg = (c, pred) => c.wait((m) => m.t === 'lib' && m.u && pred(m), 3000);
  // The top book of some pile on the floor.
  const top = st.findIndex((s, i) => s[0] === 0 && s[2] < 0.5 && !st.some((o, j) => j !== i && o[0] === 0 && o[2] > s[2] && Math.hypot(o[1] - s[1], o[3] - s[3]) < 0.16));
  tp(a, st[top][1] + 0.4, st[top][3]);
  await a.wait((m) => m.t === 'correct');
  a.send({ t: 'event', kind: 'lib.take', data: { b: top } });
  await libMsg(a, (m) => m.u.some((u) => u[0] === top && u[1] === 1));

  // Carry it to a station and put it down there: lib.drop then puz.claim, in that order.
  const stn = STATIONS.find((s) => s.type === 'shards') ?? STATIONS[1];
  tp(a, stn.stand.x, stn.stand.z, stn.stand.yaw);
  await new Promise((r) => setTimeout(r, 150));
  a.msgs.length = 0;
  b.msgs.length = 0;
  a.send({ t: 'event', kind: 'lib.drop', data: { side: 1 } });
  a.send({ t: 'event', kind: 'puz.claim', data: { s: stn.idx } });
  const open = await a.wait((m) => m.t === 'puz' && m.s === stn.idx && (m.open || m.err), 5000);
  assert.ok(open.open && !open.err, `claim: ${open.err}`);
  const seen = await libMsg(b, (m) => m.u.some((u) => u[0] === top && u[1] === 0));
  const d = seen.u.find((u) => u[0] === top);
  assert.ok(BUILT.reach[BUILT.grid.idx(d[2], d[4])], 'pile on a walkable spot');
  assert.ok(Math.hypot(d[2] - stn.stand.x, d[4] - stn.stand.z) < 4);
  a.send({ t: 'event', kind: 'puz.release' });

  // And it can be picked up again.
  tp(a, d[2] + 0.4, d[4]);
  await new Promise((r) => setTimeout(r, 150));
  a.send({ t: 'event', kind: 'lib.take', data: { b: top } });
  await libMsg(b, (m) => m.u.some((u) => u[0] === top && u[1] === 1));
  a.send({ t: 'event', kind: 'dev.reset' });
  a.close();
  b.close();
});
