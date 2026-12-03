import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { ALARM_BUTTON } from '../shared/lab-layout.js';

let srv;
let url;

before(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1' });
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
