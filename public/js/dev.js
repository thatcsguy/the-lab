// Developer helpers for testing and screenshots. URL flags:
//   ?station=dec-017     teleport next to that station on join
//   &open=1              ...and start working on it
//   ?solve=120&partial=60  fully solve 120 random stations and half-solve 60 more
//   ?cam=overview        top-down view of the whole lab
//   ?file=60             shelve 60 random loose filing items where they belong
//   ?cab=cab-03          join in front of that filing cabinet (&open=1 opens it)
//   ?item=12             join next to loose item 12 (&hold=1 picks it up)
//   ?lib=80              shelve 80 random loose books where they belong
//   ?case=case-chem      join in front of that bookcase (or trolley-1)
//   ?book=12&hold=1      join next to loose book 12 (and pick it up)
//   ?fuse=12&power=4     fix 12 random normal fuse boxes and 4 chaotic ones (their features power up)
//   &powers=kiln         ...only the chaotic box that powers that feature
//   ?meta=0.4            force the monster machine's charge (jars, toroids); ?meta=1 plays the finale
//   ?hud=0               no-op (there is no HUD any more); kept so old URLs work
// From the console: lab.dev.goto('pat-004'), lab.dev.open('shd-010'),
// lab.dev.solve(50, 20), lab.dev.reset(), lab.dev.overviewOn(true),
// lab.dev.file(40), lab.dev.gotoCab('cab-01'), lab.dev.gotoItem(12), lab.dev.answer(),
// lab.dev.meta(0.4) / lab.dev.meta(1) (the finale) / lab.dev.meta(null) (back to the real progress)
import { STATIONS, BUILT } from '/shared/lab-layout.js';

export function setupDev({ net, me, lab, params }) {
  const byId = new Map(STATIONS.map((s) => [s.id, s]));
  const dev = {
    overview: params.get('cam') === 'overview',
    goto(id) {
      const s = byId.get(id);
      if (!s) return false;
      net.send({ t: 'event', kind: 'dev.teleport', data: { x: s.stand.x, z: s.stand.z, yaw: s.stand.yaw } });
      return true;
    },
    open(id) {
      const s = byId.get(id);
      if (!s || !dev.goto(id)) return false;
      setTimeout(() => net.send({ t: 'event', kind: 'puz.claim', data: { s: s.idx } }), 350);
      return true;
    },
    solve(n = 0, partial = 0, seed = 1) {
      net.send({ t: 'event', kind: 'dev.solve', data: { n, partial, seed } });
    },
    // fuse(0, 1, 1, 'kiln') fixes just the box that powers the kiln.
    fuse(n = 0, chaotic = 0, seed = 1, powers = null) {
      net.send({ t: 'event', kind: 'dev.fuse', data: { n, chaotic, seed, powers } });
    },
    reset() {
      net.send({ t: 'event', kind: 'dev.reset' });
    },
    file(n = 0, seed = 1) {
      net.send({ t: 'event', kind: 'dev.file', data: { n, seed } });
    },
    gotoCab(id) {
      const c = BUILT.cabinets.find((c) => c.id === id);
      if (!c) return false;
      net.send({ t: 'event', kind: 'dev.teleport', data: { x: c.stand.x, z: c.stand.z, yaw: c.stand.yaw } });
      return true;
    },
    gotoItem(i) {
      const st = window.lab.fil?.state[i];
      if (!st || st[0] !== 0) return false;
      net.send({ t: 'event', kind: 'dev.teleport', data: { x: st[1] + 0.6, z: st[3], yaw: Math.PI / 2 } });
      return true;
    },
    lib(n = 0, seed = 1) {
      net.send({ t: 'event', kind: 'dev.lib', data: { n, seed } });
    },
    gotoCase(id) {
      const c = BUILT.bookcases.find((c) => c.id === id);
      if (!c) return false;
      net.send({ t: 'event', kind: 'dev.teleport', data: { x: c.stand.x, z: c.stand.z, yaw: c.stand.yaw } });
      return true;
    },
    gotoBook(b) {
      const st = window.lab.lib?.state[b];
      if (!st || st[0] !== 0) return false;
      net.send({ t: 'event', kind: 'dev.teleport', data: { x: st[1] + 0.7, z: st[3], yaw: Math.PI / 2 } });
      return true;
    },
    // Asks the server where the held item belongs; the reply lands in dev.lastAnswer.
    answer() {
      dev.lastAnswer = null;
      net.send({ t: 'event', kind: 'dev.answer' });
    },
    lastAnswer: null,
    // Force the monster machine's charge, 0..1 (1 throws the switch); null = real progress.
    meta(k = null) {
      lab.monster.setMeta(k);
    },
    overviewOn(on = true) {
      dev.overview = on;
      lab.setOverview(on);
    },
    onWelcome() {
      if (dev.overview) lab.setOverview(true);
      const meta = params.get('meta');
      if (meta != null && meta !== '') dev.meta(Number(meta));
      const solve = Number(params.get('solve')) || 0;
      const partial = Number(params.get('partial')) || 0;
      if (solve || partial) dev.solve(solve, partial, Number(params.get('seed')) || 1);
      const fuseN = Number(params.get('fuse')) || 0;
      const power = Number(params.get('power')) || 0;
      if (fuseN || power) dev.fuse(fuseN, power, 1, params.get('powers'));
      const file = Number(params.get('file')) || 0;
      if (file) dev.file(file);
      const libN = Number(params.get('lib')) || 0;
      if (libN) dev.lib(libN);
      const cs = params.get('case');
      if (cs) dev.gotoCase(cs);
      const book = params.get('book');
      if (book != null) {
        setTimeout(() => dev.gotoBook(Number(book)), 200);
        if (params.get('hold') === '1') setTimeout(() => net.send({ t: 'event', kind: 'lib.take', data: { b: Number(book) } }), 600);
      }
      const cab = params.get('cab');
      if (cab) dev.gotoCab(cab);
      const item = params.get('item');
      if (item != null) {
        dev.gotoItem(Number(item));
        if (params.get('hold') === '1') setTimeout(() => net.send({ t: 'event', kind: 'fil.take', data: { i: Number(item) } }), 400);
      }
      const id = params.get('station');
      if (id) {
        if (params.get('open') === '1') setTimeout(() => dev.open(id), 300);
        else dev.goto(id);
      }
    },
    me,
  };
  // Helpers for automated screenshots.
  window.__stations = STATIONS;
  window.__pick = (type, tier, k = 0) => {
    const free = STATIONS.filter((s) => s.type === type && s.tier === tier && window.lab.stations.steps[s.idx] < 10 && !window.lab.stations.occ[s.idx]);
    return free[k]?.id;
  };
  return dev;
}
