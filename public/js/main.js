import * as THREE from 'three';
import { buildLab } from './scene.js';
import { buildStations } from './stations.js';
import { buildFuseAreas } from './fuse-areas.js';
import { createAvatar } from './avatar.js';
import { Controls } from './controls.js';
import { Net } from './net.js';
import { StationView } from './station-view.js';
import { setupDev } from './dev.js';
import { buildItems } from './items.js';
import { buildCabinets } from './filing.js';
import { CabinetView } from './cabinet-view.js';
import { slotCount } from '/shared/filing/cabinet.js';
import { buildBooks, CASE_SLOTS } from './books.js';
import { buildLibrary } from './library.js';
import { ShelfView, ReadView } from './shelf-view.js';
import { STACK_MAX } from '/shared/library/shelf.js';
import { BOOKS } from '/shared/library/catalogue.js';
import {
  NET,
  ALARM_BUTTON,
  STATIONS,
  STATION_REACH,
  BUILT,
  LAYOUT,
  ROOM,
  FURNITURE,
  colliders,
  groundHeight,
  wrapAngle,
} from '/shared/lab-layout.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 160);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const lab = buildLab();
// The crew lantern: a small warm light that goes where you go, so whatever is
// right in front of you stays readable in the dark hall (and at a station).
const lantern = new THREE.PointLight(0xffd9a0, 6, 7, 1.6);
lantern.position.set(0, -10, 0);
lab.scene.add(lantern);
const stations = buildStations(lab.scene);
const fuse = buildFuseAreas({ scene: lab.scene, stations, lab });
const boxes = colliders();
const tallBoxes = boxes.filter((b) => b.h >= 0.6);
// Everything the camera must not end up inside: all furniture and clutter, plus
// things that hang from the ceiling (minY > 0).
const camBoxes = [
  ...boxes,
  ...FURNITURE.filter((f) => f.type === 'kiln').map((f) => ({ minX: f.x - 1.7, maxX: f.x + 1.7, minZ: f.z - 1.7, maxZ: f.z + 1.7, minY: 3.0, h: ROOM.height })),
  ...lab.monster.camBoxes, // the ring over the slab and the pylon toroids
];
const controls = new Controls(canvas);

// ---- State ----------------------------------------------------------------

const params = new URLSearchParams(location.search);
const myName = params.get('name') || localStorage.getItem('lab.name') || `Janitor ${Math.floor(Math.random() * 900 + 100)}`;
try {
  localStorage.setItem('lab.name', myName);
} catch {}

const me = { id: null, x: 0, y: 0, z: 0, yaw: 0, avatar: null, station: null, holding: -1, cab: -1 };
const remotes = new Map(); // id -> { info, avatar, buffer: [{time, x, y, z, yaw}], last: {x, z} }
const workingAt = new Map(); // playerId -> station idx
let world = {};
let walkTo = null; // { x, z, yaw } while auto-walking to a station
let camMode = { k: 0, target: 0, lift: 0 }; // 0 = follow camera, 1 = station or cabinet close-up
let activeView = null; // whichever close-up the camera is easing toward / away from

// The Doctor's Filing System (set up from the welcome message).
const TAKE_REACH = 1.6;
const CAB_REACH = 1.6;
let fil = null; // { data, items, cabinets, view, state: [], slots: [[]], holders: Map }

// The Reading Room (set up from the welcome message).
const CASE_REACH = 1.6;
let lib = null; // { books, room, state: [], slots: [[]], stacks: Map(pid -> [b]), sel, pre: Set, shelf, read }

// A station's public look goes to whatever draws that kind of station.
function setLook(idx, look) {
  if (STATIONS[idx]?.type === 'decanting') stations.setLook(idx, look);
  else fuse.setLook(idx, look);
}

const ui = new StationView({
  scene: lab.scene,
  camera,
  canvas,
  stations,
  send: (m) => me.station != null && net.send({ t: 'event', kind: 'puz.move', data: { s: me.station, m } }),
  onClose: (reason) => leaveStation(reason),
});
activeView = ui;

// ---- Networking -----------------------------------------------------------

const net = new Net({
  open() {
    statusEl.hidden = true;
  },
  close() {
    statusEl.textContent = 'Disconnected. Refresh to rejoin.';
    statusEl.hidden = false;
  },
  welcome(msg) {
    if (msg.stations && msg.stations.hash !== BUILT.hash) {
      // Layout changed on the server since this page loaded.
      location.reload();
      return;
    }
    me.id = msg.id;
    for (const p of msg.players) {
      if (p.id === me.id) {
        Object.assign(me, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
        me.avatar = createAvatar(p.name, p.color, { showTag: false });
        lab.scene.add(me.avatar.root);
        me.name = p.name;
        me.color = p.color;
      } else {
        addRemote(p);
      }
    }
    controls.camYaw = me.yaw;
    applyWorld(msg.world);
    if (msg.stations) {
      msg.stations.steps.forEach((step, idx) => stations.setStation(idx, step, 0));
      for (const [idx, look] of msg.stations.looks ?? []) setLook(idx, look);
      for (const [idx, pid] of msg.stations.occ) {
        stations.setStation(idx, msg.stations.steps[idx], pid, colorOf(pid));
        workingAt.set(pid, idx);
      }
      stations.primed(); // from here on, station changes happen live
      refreshProgress();
    }
    if (msg.filing && !fil) initFiling(msg.filing);
    if (msg.library && !lib) initLibrary(msg.library);
    updateRoster();
    dev.onWelcome();
  },
  join(msg) {
    addRemote(msg.player);
    updateRoster();
  },
  leave(msg) {
    const r = remotes.get(msg.id);
    workingAt.delete(msg.id);
    if (!r) return;
    lab.scene.remove(r.avatar.root);
    r.avatar.dispose();
    remotes.delete(msg.id);
    updateRoster();
  },
  snap(msg) {
    for (const [id, x, y, z, yaw] of msg.p) {
      const r = remotes.get(id);
      if (!r) continue;
      r.buffer.push({ time: msg.time, x, y, z, yaw });
      if (r.buffer.length > 30) r.buffer.shift();
    }
  },
  correct(msg) {
    me.x = msg.x;
    me.y = msg.y;
    me.z = msg.z;
    if (Number.isFinite(msg.yaw)) {
      me.yaw = msg.yaw;
      controls.camYaw = msg.yaw;
    }
    walkTo = null;
  },
  world(msg) {
    applyWorld(msg.patch);
  },
  st(msg) {
    for (const [idx, step, occ, look] of msg.u) {
      if (look !== undefined) setLook(idx, look);
      const prevOcc = stations.occ[idx];
      if (prevOcc && workingAt.get(prevOcc) === idx) workingAt.delete(prevOcc);
      if (occ) workingAt.set(occ, idx);
      stations.setStation(idx, step, occ, colorOf(occ));
    }
    refreshProgress(msg.u.map((u) => u[0]));
  },
  puz(msg) {
    const st = STATIONS[msg.s];
    if (!st) return;
    // Refusals (busy, too far, already clean) are silent: nothing happens.
    if (msg.err && !msg.view) {
      if (me.station === msg.s) ui.close('server');
      return;
    }
    if (msg.closed) {
      if (me.station === msg.s) ui.close('server');
      return;
    }
    if (msg.open) {
      enterStation(st, msg);
      return;
    }
    if (me.station === msg.s) ui.update(msg);
  },
  fil(msg) {
    if (!fil) return;
    if (msg.answer) {
      dev.lastAnswer = msg.answer;
      return;
    }
    if (msg.err) {
      // Someone beat you to that slot: it stays in your hands.
      if (fil.view.isOpen) fil.view.resolved(false);
      return;
    }
    const fx = new Map((msg.fx ?? []).map((f) => [f[0], f]));
    const cabs = new Set();
    for (const [i, ...st] of msg.u) {
      const f = fx.get(i);
      const prev = fil.state[i];
      if (prev?.[0] === 2) cabs.add(prev[1]);
      if (st[0] === 2) cabs.add(st[1]);
      let how = 'glide';
      let from = null;
      if (f?.[1] === 'spit') {
        how = 'spit';
        from = fil.items.slotPose(f[2], f[3]);
        fil.cabinets.blink(f[2]);
      }
      applyItem(i, st, how, from);
      if (f && f[4] === me.id && fil.view.isOpen) fil.view.resolved(f[1] === 'ok');
    }
    for (const c of cabs) refreshCab(c);
    refreshProgress([]);
  },
  lib(msg) {
    if (lib) onLibUpdate(msg);
  },
  event(msg) {
    if (msg.kind === 'lib.done') {
      avatarOf(msg.by)?.showEmote('cheer', performance.now());
      const cab = BUILT.bookcases[msg.data.c];
      if (cab) {
        lib?.room.shine(msg.data.c);
        const col = new THREE.Color('#ffcf6b');
        for (const fx of [-0.35, 0, 0.35]) stations.celebrateAt(cab.x + Math.cos(cab.ry) * fx * cab.w, cab.h * 0.75, cab.z - Math.sin(cab.ry) * fx * cab.w, col, 30, 0.5);
      }
      return;
    }
    if (msg.kind === 'fil.done') {
      avatarOf(msg.by)?.showEmote('cheer', performance.now());
      const cab = BUILT.cabinets[msg.data.c];
      if (cab) {
        const col = new THREE.Color(LAYOUT.jobs.find((j) => j.id === 'fil')?.color ?? '#e8c15a');
        for (const fx of [-0.3, 0, 0.3]) stations.celebrateAt(cab.x + Math.cos(cab.ry) * fx * cab.w, cab.h * 0.6, cab.z - Math.sin(cab.ry) * fx * cab.w, col, 30, 0.5);
      }
      return;
    }
    if (msg.kind === 'emote') {
      avatarOf(msg.by)?.showEmote(msg.data.emote, performance.now());
    } else if (msg.kind === 'puz.solved') {
      avatarOf(msg.by)?.showEmote('cheer', performance.now());
      // Your own station sparkles when its close-up ends (StationView does it).
      if (msg.by !== me.id) stations.celebrate(msg.data.s);
    }
  },
});
net.connect(myName);

function avatarOf(id) {
  return id === me.id ? me.avatar : remotes.get(id)?.avatar;
}

function addRemote(info) {
  if (remotes.has(info.id)) return;
  const avatar = createAvatar(info.name, info.color);
  avatar.root.position.set(info.x, info.y, info.z);
  avatar.root.rotation.y = info.yaw;
  lab.scene.add(avatar.root);
  remotes.set(info.id, {
    info,
    avatar,
    buffer: [{ time: net.serverNow(), x: info.x, y: info.y, z: info.z, yaw: info.yaw }],
    last: { x: info.x, z: info.z },
  });
}

function applyWorld(patch) {
  world = { ...world, ...patch };
  lab.setAlarm(!!world.alarm);
}

function colorOf(id) {
  return id === me.id ? me.color : remotes.get(id)?.info.color;
}

// The crew count lives on the break-room scoreboard.
function updateRoster() {
  refreshProgress();
}

// Overall and per-job progress for the scoreboard, lighting and litter.
// `changed` lists stations that moved (null = recheck everything).
function refreshProgress(changed = null) {
  const jobs = {};
  for (const j of LAYOUT.jobs) if (j.puzzle) jobs[j.id] = { solved: 0, count: 0 };
  let sum = 0;
  for (const s of STATIONS) {
    const step = stations.steps[s.idx];
    const z = jobs[s.job];
    z.count++;
    if (step >= 10) z.solved++;
    sum += step / 10;
  }
  const fil = filingProgress();
  if (fil.total) jobs.fil = { solved: fil.shelved, count: fil.total };
  const lp = libraryProgress();
  if (lp.total) jobs.lib = { solved: lp.shelved, count: lp.total };
  const total = (sum + 0.5 * fil.shelved + 0.25 * lp.shelved) / (STATIONS.length + 0.5 * fil.total + 0.25 * lp.total);
  lab.setProgress({ total, jobs, crew: (me.id != null ? 1 : 0) + remotes.size });
  lab.setLocal(stations.steps, changed);
}
function filingProgress() {
  if (!fil) return { shelved: 0, total: 0 };
  let shelved = 0;
  let total = 0;
  fil.state.forEach((st, i) => {
    if (fil.data.example[i]) return;
    total++;
    if (st[0] === 2) shelved++;
  });
  return { shelved, total };
}

// ---- The Reading Room ------------------------------------------------------------

const HOME = BOOKS.map(() => null);
CASE_SLOTS.forEach((slots, c) => slots.forEach((sl, s) => sl.home >= 0 && (HOME[sl.home] = { c, s })));
const isHome = (b, c, s) => !!HOME[b] && HOME[b].c === c && HOME[b].s === s;
const myStack = () => lib?.stacks.get(me.id) ?? [];

function libraryProgress() {
  if (!lib) return { shelved: 0, total: 0 };
  let shelved = 0;
  let total = 0;
  lib.state.forEach((st, b) => {
    if (lib.pre.has(b)) return;
    total++;
    if (st[0] === 2 && isHome(b, st[1], st[2])) shelved++;
  });
  return { shelved, total };
}

function initLibrary(data) {
  const books = buildBooks(lab.scene, { anchorOf: (pid) => avatarOf(pid)?.handAnchor });
  const room = buildLibrary(lab.scene);
  lib = {
    books,
    room,
    state: [],
    slots: CASE_SLOTS.map((l) => new Array(l.length).fill(-1)),
    stacks: new Map(),
    sel: -1,
    pre: new Set(data.pre),
  };
  const api = {
    myStack,
    sel: () => lib.sel,
    select: (b) => (lib.sel = b),
    slots: (c) => lib.slots[c],
    isHome,
    slotOf: (b) => (lib.state[b]?.[0] === 2 ? lib.state[b][2] : -1),
  };
  lib.shelf = new ShelfView({ camera, canvas, books, lib: api, send: (m) => net.send(m), onClose: () => leaveLibView() });
  lib.read = new ReadView({ camera, canvas, books, lib: api, me, onClose: () => leaveLibView() });
  data.st.forEach((st, b) => applyBook(b, st, 'snap'));
  rebuildStacks();
  CASE_SLOTS.forEach((_, c) => refreshCase(c));
}

function applyBook(b, st, how, from) {
  const prev = lib.state[b];
  if (prev?.[0] === 2 && lib.slots[prev[1]][prev[2]] === b) lib.slots[prev[1]][prev[2]] = -1;
  lib.state[b] = st;
  if (st[0] === 2) lib.slots[st[1]][st[2]] = b;
  if (st[0] !== 1) lib.books.setHidden(b, false);
  lib.books.setState(b, st, how, from);
}

function rebuildStacks() {
  lib.stacks.clear();
  lib.state.forEach((st, b) => {
    if (st[0] !== 1) return;
    if (!lib.stacks.has(st[1])) lib.stacks.set(st[1], []);
    lib.stacks.get(st[1])[st[2]] = b;
  });
  for (const [pid, list] of lib.stacks) lib.stacks.set(pid, list.filter((b) => b != null));
  const mine = myStack();
  if (!mine.includes(lib.sel)) lib.sel = mine.length ? mine[mine.length - 1] : -1;
}

function onLibUpdate(msg) {
  if (msg.err) {
    // Someone beat you to that gap: the book stays in your hands.
    lib.shelf.pending = -1;
    lib.shelf.pick();
    return;
  }
  const fx = new Map((msg.fx ?? []).map((f) => [f[0], f]));
  const cases = new Set();
  const hero = lib.books.hero;
  for (const [b, ...st] of msg.u) {
    const prev = lib.state[b];
    if (prev?.[0] === 2) cases.add(prev[1]);
    if (st[0] === 2) cases.add(st[1]);
    let from = null;
    // Your own placement leaves from where you were holding it.
    if (st[0] === 2 && prev?.[0] === 1 && prev[1] === me.id && hero.book === b && hero.mesh.visible) {
      from = { pos: hero.mesh.position.clone(), quat: hero.mesh.quaternion.clone() };
      hero.show(-1);
    }
    // A book you just pulled off a shelf comes into your hand, held up.
    const pulled = st[0] === 1 && st[1] === me.id && prev?.[0] === 2;
    const pose = pulled ? lib.books.poseOf(b) : null;
    applyBook(b, st, 'glide', from);
    if (pulled) {
      lib.sel = b;
      lib.shelf.heroFrom(pose);
    }
    const f = fx.get(b);
    if (f && f[1] !== 'none') lib.books.glint(b, f[1]);
  }
  rebuildStacks();
  for (const c of cases) refreshCase(c);
  if (lib.shelf.isOpen) for (const [b] of msg.u) lib.shelf.changed(b);
  if (lib.read.isOpen) lib.read.changed();
  refreshProgress([]);
}

function refreshCase(c) {
  const slots = CASE_SLOTS[c];
  if (BUILT.bookcases[c].kind === 'trolley') return;
  const rows = new Map();
  slots.forEach((sl, s) => {
    const ok = lib.slots[c][s] === sl.home;
    rows.set(sl.row, (rows.get(sl.row) ?? true) && ok);
  });
  let all = true;
  for (const [r, ok] of rows) {
    lib.room.setRow(c, r, ok);
    all &&= ok;
  }
  lib.room.setDone(c, all);
  lib.doneCases ??= new Set();
  if (all) lib.doneCases.add(c);
  else lib.doneCases.delete(c);
  // Every bookcase finished: the whole room lights up.
  const fields = BUILT.bookcases.filter((cb) => cb.kind !== 'trolley').length;
  const finale = lib.doneCases.size === fields;
  if (finale !== !!lib.finale) {
    lib.finale = finale;
    lib.room.finale(finale);
  }
}

function nearestCase(needFacing) {
  if (!lib) return -1;
  let best = -1;
  let bd = CASE_REACH;
  for (const c of BUILT.bookcases) {
    const d = Math.hypot(me.x - c.stand.x, me.z - c.stand.z);
    if (d > bd) continue;
    if (needFacing) {
      const dx = c.x - me.x;
      const dz = c.z - me.z;
      const l = Math.hypot(dx, dz) || 1;
      if ((-Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz) / l < 0.3) continue;
    }
    bd = d;
    best = c.idx;
  }
  return best;
}

function enterShelf(c) {
  const cab = BUILT.bookcases[c];
  activeView = lib.shelf;
  controls.enabled = false;
  controls.left = controls.right = false;
  controls.unlockPointer();
  walkTo = { ...cab.stand };
  camMode.target = 1;
  lib.books.setFocus(-1);
  lib.shelf.open(c);
}

function enterRead() {
  activeView = lib.read;
  controls.enabled = false;
  controls.left = controls.right = false;
  controls.unlockPointer();
  walkTo = null;
  camMode.target = 1;
  lib.books.setFocus(-1);
  lib.read.open();
}

function leaveLibView() {
  walkTo = null;
  controls.camYaw = me.yaw;
  camMode.target = 0;
  controls.enabled = true;
}

// ---- The Doctor's Filing System -------------------------------------------------

function initFiling(data) {
  const items = buildItems(lab.scene, data, { anchorOf: (pid) => avatarOf(pid)?.handAnchor });
  const cabinets = buildCabinets(lab.scene, data);
  fil = {
    data,
    items,
    cabinets,
    state: [],
    slots: data.cabs.map((c) => new Array(slotCount(c.grid)).fill(-1)),
    holders: new Map(),
  };
  fil.view = new CabinetView({
    camera,
    canvas,
    items,
    filing: { cabs: data.cabs, slotLocal: cabinets.slotLocal },
    slotsOf: (c) => fil.slots[c],
    holding: () => me.holding,
    send: (m) => net.send(m),
    onClose: (reason) => leaveCabinet(reason),
  });
  data.st.forEach((st, i) => applyItem(i, st, 'snap'));
  data.cabs.forEach((_, c) => refreshCab(c));
}

function applyItem(i, st, how, from) {
  const prev = fil.state[i];
  if (prev?.[0] === 2 && fil.slots[prev[1]][prev[2]] === i) fil.slots[prev[1]][prev[2]] = -1;
  if (prev?.[0] === 1 && fil.holders.get(prev[1]) === i) fil.holders.delete(prev[1]);
  fil.state[i] = st;
  if (st[0] === 2) fil.slots[st[1]][st[2]] = i;
  if (st[0] === 1) fil.holders.set(st[1], i);
  fil.items.setState(i, st, how, from);
  me.holding = fil.holders.get(me.id) ?? -1;
}

function refreshCab(c) {
  const slots = fil.slots[c];
  fil.cabinets.set(c, slots.filter((i) => i >= 0).length, slots.length);
}

function nearestCabinet(needFacing) {
  let best = -1;
  let bd = CAB_REACH;
  for (const c of BUILT.cabinets) {
    const d = Math.hypot(me.x - c.stand.x, me.z - c.stand.z);
    if (d > bd) continue;
    if (needFacing) {
      // Facing it? (the player looks along -sin/-cos of yaw)
      const dx = c.x - me.x;
      const dz = c.z - me.z;
      const l = Math.hypot(dx, dz) || 1;
      if ((-Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz) / l < 0.3) continue;
    }
    bd = d;
    best = c.idx;
  }
  return best;
}

function enterCabinet(c) {
  const cab = BUILT.cabinets[c];
  me.cab = c;
  activeView = fil.view;
  controls.enabled = false;
  controls.left = controls.right = false;
  controls.unlockPointer();
  walkTo = { ...cab.stand };
  camMode.target = 1;
  fil.items.setFocus(-1);
  fil.view.open(c);
}

function leaveCabinet() {
  if (me.cab < 0) return;
  me.cab = -1;
  walkTo = null;
  controls.camYaw = me.yaw;
  camMode.target = 0;
  controls.enabled = true;
}

// What F would do right now, standing where you are.
function fAction(near, nearButton) {
  const workable = near && stations.steps[near.idx] < 10;
  const nearStand = workable && Math.hypot(me.x - near.stand.x, me.z - near.stand.z) < 1.0;
  // Hands full at a free station: F sets what you carry down beside you and steps up.
  const free = nearStand && !stations.occ[near.idx];
  if (free && myStack().length) return { kind: 'station', s: near, drop: 'lib' };
  if (free && fil && me.holding >= 0) return { kind: 'station', s: near, drop: 'fil' };
  if (fil && me.holding >= 0) {
    const c = nearestCabinet(true);
    return c >= 0 ? { kind: 'cab', c } : { kind: 'drop' };
  }
  const carried = myStack().length;
  if (carried) {
    // A pile at your feet beats a bookcase further off; otherwise the case.
    const c = nearestCase(true);
    const b = carried < STACK_MAX ? lib.books.nearestLoose(me.x, me.z, me.yaw, TAKE_REACH) : -1;
    const dB = b >= 0 ? Math.hypot(lib.state[b][1] - me.x, lib.state[b][3] - me.z) : Infinity;
    const dC = c >= 0 ? Math.hypot(BUILT.bookcases[c].stand.x - me.x, BUILT.bookcases[c].stand.z - me.z) : Infinity;
    if (b >= 0 && dB < dC) return { kind: 'btake', b };
    if (c >= 0) return { kind: 'case', c };
    return { kind: 'read' };
  }
  if (nearStand) return { kind: 'station', s: near };
  // Whichever loose thing is nearer: a bit of glassware or a book.
  const it = fil ? fil.items.nearestLoose(me.x, me.z, me.yaw, TAKE_REACH) : -1;
  const bk = lib ? lib.books.nearestLoose(me.x, me.z, me.yaw, TAKE_REACH) : -1;
  const dIt = it >= 0 ? Math.hypot(fil.state[it][1] - me.x, fil.state[it][3] - me.z) : Infinity;
  const dBk = bk >= 0 ? Math.hypot(lib.state[bk][1] - me.x, lib.state[bk][3] - me.z) : Infinity;
  if (bk >= 0 && dBk <= dIt) return { kind: 'btake', b: bk };
  if (it >= 0) return { kind: 'take', i: it };
  if (workable) return { kind: 'station', s: near };
  const cs = nearestCase(true);
  if (cs >= 0) return { kind: 'case', c: cs };
  const c = fil ? nearestCabinet(false) : -1;
  if (c >= 0) return { kind: 'cab', c };
  if (nearButton) return { kind: 'button' };
  return null;
}

// Send own pose at NET.sendHz, only when it changed (plus a 1s keepalive).
let lastSent = { x: NaN, y: NaN, z: NaN, yaw: NaN, at: 0 };
setInterval(() => {
  if (me.id === null) return;
  const now = performance.now();
  const changed =
    Math.abs(me.x - lastSent.x) > 0.001 ||
    Math.abs(me.y - lastSent.y) > 0.001 ||
    Math.abs(me.z - lastSent.z) > 0.001 ||
    Math.abs(me.yaw - lastSent.yaw) > 0.001;
  if (!changed && now - lastSent.at < 1000) return;
  net.send({ t: 'state', x: me.x, y: me.y, z: me.z, yaw: wrapAngle(me.yaw) });
  lastSent = { x: me.x, y: me.y, z: me.z, yaw: me.yaw, at: now };
}, 1000 / NET.sendHz);

// ---- Stations -----------------------------------------------------------------

function nearestStation() {
  let best = null;
  let bd = STATION_REACH;
  for (const s of STATIONS) {
    const d = Math.hypot(me.x - s.stand.x, me.z - s.stand.z);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function enterStation(st, msg) {
  me.station = st.idx;
  activeView = ui;
  controls.enabled = false;
  controls.left = controls.right = false;
  controls.unlockPointer();
  walkTo = { ...st.stand };
  camMode.target = 1;
  ui.open(st, msg);
  try {
    localStorage.setItem('lab.fSeen', String(fSeen = fSeen + 1));
  } catch {}
}

function leaveStation(reason) {
  if (me.station == null) return;
  if (reason !== 'solved' && reason !== 'server') net.send({ t: 'event', kind: 'puz.release' });
  me.station = null;
  walkTo = null;
  controls.camYaw = me.yaw;
  if (reason === 'solved') {
    // Hold the close-up for a beat so you see the station come clean.
    setTimeout(() => {
      if (me.station == null) {
        camMode.target = 0;
        controls.enabled = true;
      }
    }, 600);
  } else {
    camMode.target = 0;
    controls.enabled = true;
  }
}

// The wordless F keycap: over a station you can work on (until you've done it
// a few times), or over the big red button.
let fSeen = 0;
try {
  fSeen = Number(localStorage.getItem('lab.fSeen')) || 0;
} catch {}
const cuePos = new THREE.Vector3();
const CUE_TOP = { decanting: 1.6, patchpanel: 2.0, shards: 1.2, fusebox: 2.7 }; // fuse boxes: clear of the caged lamp
let takeSeen = 0;
try {
  takeSeen = Number(localStorage.getItem('lab.takeSeen')) || 0;
} catch {}
let dropSeen = 0; // times you've put something down with G
try {
  dropSeen = Number(localStorage.getItem('lab.dropSeen')) || 0;
} catch {}
// G: put down what you carry, wherever you are (the whole stack of books, or the bottle).
function dropCarried(side = 0) {
  const kind = myStack().length ? 'lib.drop' : fil && me.holding >= 0 ? 'fil.drop' : null;
  if (!kind) return false;
  net.send({ t: 'event', kind, data: side ? { side: 1 } : {} });
  return true;
}
function updateCue(act) {
  fil?.items.setFocus(act?.kind === 'take' && camMode.k < 0.05 ? act.i : -1);
  lib?.books.setFocus(act?.kind === 'btake' && camMode.k < 0.05 ? act.b : -1);
  if (ui.isOpen || fil?.view.isOpen || lib?.shelf.isOpen || lib?.read.isOpen || camMode.k > 0.05 || !act) return stations.setCue(null);
  if (act.kind === 'btake' && takeSeen < 3) {
    const st = lib.state[act.b];
    return stations.setCue(cuePos.set(st[1], st[2] + 0.55, st[3]));
  }
  if (act.kind === 'case' && myStack().length && takeSeen < 4) {
    const cab = BUILT.bookcases[act.c];
    return stations.setCue(cuePos.set(cab.x, cab.h + 0.35, cab.z));
  }
  // Hands full at a station: G puts them down (F does too, and steps up).
  if (act.kind === 'station' && act.drop && dropSeen < 3 && !stations.occ[act.s.idx]) {
    return stations.setCue(cuePos.set(act.s.x, CUE_TOP[act.s.type] ?? 1.5, act.s.z), 'G');
  }
  if (act.kind === 'station' && fSeen < 3 && !stations.occ[act.s.idx]) {
    return stations.setCue(cuePos.set(act.s.x, CUE_TOP[act.s.type] ?? 1.5, act.s.z));
  }
  if (act.kind === 'take' && takeSeen < 3) {
    const st = fil.state[act.i];
    return stations.setCue(cuePos.set(st[1], st[2] + 1.2, st[3])); // clear of a loose bottle at its drawn size
  }
  if (act.kind === 'cab' && me.holding >= 0 && takeSeen < 4) {
    const cab = BUILT.cabinets[act.c];
    return stations.setCue(cuePos.set(cab.x, cab.h + 0.6, cab.z));
  }
  if (act.kind === 'button') return stations.setCue(cuePos.set(ALARM_BUTTON.x, 1.6, ALARM_BUTTON.z));
  stations.setCue(null);
}

// ---- Interpolation ----------------------------------------------------------

// Render remote players NET.interpDelayMs in the past, between two snapshots.
function sampleRemote(r, renderTime) {
  const b = r.buffer;
  while (b.length >= 3 && b[1].time <= renderTime) b.shift();
  if (b.length === 1 || renderTime <= b[0].time) return b[0];
  const [a, c] = b;
  if (renderTime >= c.time) return c;
  const t = (renderTime - a.time) / (c.time - a.time);
  return {
    x: a.x + (c.x - a.x) * t,
    y: a.y + (c.y - a.y) * t,
    z: a.z + (c.z - a.z) * t,
    yaw: a.yaw + wrapAngle(c.yaw - a.yaw) * t,
  };
}

// ---- Camera -----------------------------------------------------------------

const raycaster = new THREE.Raycaster();
const camTarget = new THREE.Vector3();
const camDir = new THREE.Vector3();
const followPos = new THREE.Vector3();
const lookAt = new THREE.Vector3();

// Distance along a ray to the first tall furniture box (slab test), or Infinity.
function rayBoxes(o, d, maxDist, list = tallBoxes) {
  let best = maxDist;
  for (const b of list) {
    let t0 = 0;
    let t1 = best;
    for (const [oo, dd, lo, hi] of [
      [o.x, d.x, b.minX, b.maxX],
      [o.y, d.y, b.minY ?? 0, b.h],
      [o.z, d.z, b.minZ, b.maxZ],
    ]) {
      if (Math.abs(dd) < 1e-9) {
        if (oo < lo || oo > hi) {
          t0 = Infinity;
          break;
        }
        continue;
      }
      let a = (lo - oo) / dd;
      let c = (hi - oo) / dd;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < best && t0 > 0.05) best = t0;
  }
  return best;
}

const _cv = new THREE.Vector3();
function insideBox(p, pad) {
  for (const b of camBoxes) {
    if (p.x > b.minX - pad && p.x < b.maxX + pad && p.z > b.minZ - pad && p.z < b.maxZ + pad && p.y > (b.minY ?? 0) - pad && p.y < b.h + pad) return true;
  }
  return false;
}
function clearCamera(from, to) {
  _cv.subVectors(to, from);
  const len = _cv.length();
  if (len < 1e-4) return to;
  _cv.divideScalar(len);
  const hit = rayBoxes(from, _cv, len, camBoxes);
  let d = hit < len ? Math.max(0.3, hit - 0.3) : len;
  const p = from.clone().addScaledVector(_cv, d);
  while (d > 0.3 && insideBox(p, 0.25)) {
    d -= 0.15;
    p.copy(from).addScaledVector(_cv, d);
  }
  return p;
}

function updateCamera(dt) {
  if (dev.overview) {
    // Straight down (a hair off, north up), the whole hall with a 5% margin.
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const cx = (ROOM.minX + ROOM.maxX) / 2;
    const cz = (ROOM.minZ + ROOM.maxZ) / 2;
    const h = Math.max(((ROOM.maxX - ROOM.minX) / 2) * 1.05 / (t * camera.aspect), ((ROOM.maxZ - ROOM.minZ) / 2) * 1.05 / t);
    camera.position.set(cx, h, cz + h * 0.03);
    camera.lookAt(cx, 0, cz);
    return;
  }
  const { camYaw, camPitch, distance } = controls;
  camTarget.set(me.x, me.y + 1.5, me.z);
  // Pull the camera in if a wall, shelf or cabinet is between it and the player.
  // If that would leave it cramped against the player (backed up to a wall),
  // swing it up and look down over the obstacle instead.
  const reach = (pitch) => {
    camDir.set(Math.sin(camYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(camYaw) * Math.cos(pitch));
    raycaster.set(camTarget, camDir);
    raycaster.far = distance;
    const hit = raycaster.intersectObjects(lab.shell, false)[0];
    const d = hit ? hit.distance : distance;
    return Math.min(d, rayBoxes(camTarget, camDir, d, camBoxes));
  };
  let pitch = camPitch;
  let d = reach(pitch);
  if (d < distance * 0.6) {
    let best = { d, pitch };
    for (let p = camPitch + 0.15; p <= 1.3; p += 0.15) {
      const dd = reach(p);
      if (dd > best.d + 0.3) best = { d: dd, pitch: p };
      if (dd >= distance * 0.6) break;
    }
    camMode.lift += (best.pitch - camPitch - camMode.lift) * Math.min(1, dt * 4);
  } else camMode.lift += (0 - camMode.lift) * Math.min(1, dt * 4);
  pitch = camPitch + camMode.lift;
  d = reach(pitch);
  d = Math.max(0.3, d - 0.25);
  followPos.copy(camTarget).addScaledVector(camDir, d);
  if (followPos.y < 0.2) followPos.y = 0.2;

  // Ease between the follow camera and the station close-up.
  const k = camMode;
  k.k += (k.target - k.k) * Math.min(1, dt * 7);
  const e = k.k * k.k * (3 - 2 * k.k);
  let pos = followPos;
  lookAt.copy(camTarget);
  const pose = e > 0.001 ? activeView?.pose() : null;
  if (pose) {
    pos = followPos.clone().lerp(pose.pos, e);
    lookAt.lerp(pose.look, e);
  }
  const fov = 62 + ((pose?.fov ?? 40) - 62) * (pose ? e : 0);
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  // Whatever blend we ended on, never leave the camera inside a prop: walk it
  // back toward the player's head until it's clear.
  // The authored station close-ups are known to be clear.
  if (e < 0.5) pos = clearCamera(camTarget, pos);
  camera.position.copy(pos);
  camera.lookAt(lookAt);
  // In a close-up you are looking through your own eyes; otherwise hide the
  // avatar only when the camera is right on it.
  if (me.avatar) me.avatar.root.visible = e < 0.5 && camera.position.distanceTo(camTarget) > 0.8;
}

// ---- Animation input ----------------------------------------------------------

// Derives animation state from how a pose changed this frame. Works the same
// for the local player and interpolated remote players. `m` keeps a smoothed speed.
function motionFor(m, prev, pose, dt, working, carrying = false) {
  const vx = dt > 0 ? (pose.x - prev.x) / dt : 0;
  const vz = dt > 0 ? (pose.z - prev.z) / dt : 0;
  m.speed += (Math.hypot(vx, vz) - m.speed) * Math.min(1, dt * 12);
  const forward = -Math.sin(pose.yaw) * vx - Math.cos(pose.yaw) * vz;
  const ground = groundHeight(pose.x, pose.z, pose.y + 0.05, boxes);
  const groundOffset = Math.max(0, pose.y - ground);
  return {
    speed: m.speed,
    backwards: forward < -0.3 * Math.hypot(vx, vz),
    airborne: groundOffset > 0.08,
    groundOffset,
    working,
    carrying,
  };
}

// ---- Main loop --------------------------------------------------------------

const clock = new THREE.Clock();
const dev = setupDev({ net, me, lab, params });
const EXIT_KEYS = new Set(['KeyF', 'Escape', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  const now = performance.now();

  if (me.avatar) {
    const prev = { x: me.x, z: me.z };
    controls.update(me, dt, boxes);
    if (walkTo) {
      // Step up to the station and face it.
      const dx = walkTo.x - me.x;
      const dz = walkTo.z - me.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, 4 * dt);
      if (d > 0.001) {
        me.x += (dx / d) * step;
        me.z += (dz / d) * step;
      }
      me.yaw += wrapAngle(walkTo.yaw - me.yaw) * Math.min(1, dt * 10);
      if (d < 0.01 && Math.abs(wrapAngle(walkTo.yaw - me.yaw)) < 0.01) walkTo = null;
    }
    me.avatar.root.position.set(me.x, me.y, me.z);
    me.avatar.root.rotation.y = me.yaw;
    lantern.position.set(me.x - Math.sin(me.yaw) * 1.1, me.y + 2.5, me.z - Math.cos(me.yaw) * 1.1);
    me.motion ??= { speed: 0 };
    me.avatar.animate(dt, motionFor(me.motion, prev, me, dt, me.station != null && !walkTo, me.holding >= 0 || myStack().length > 0), now);

    const near = me.station == null ? nearestStation() : null;
    const nearButton = Math.hypot(me.x - ALARM_BUTTON.x, me.z - ALARM_BUTTON.z) < ALARM_BUTTON.reach;
    const inLib = lib?.shelf.isOpen || lib?.read.isOpen;
    const act = ui.isOpen || fil?.view.isOpen || inLib ? null : fAction(near, nearButton);
    updateCue(act);
    for (const code of controls.takePressed()) {
      if (ui.isOpen) {
        // Step away: Esc, F, or just start walking.
        if (EXIT_KEYS.has(code)) ui.close('user');
        continue;
      }
      if (fil?.view.isOpen) {
        if (EXIT_KEYS.has(code)) fil.view.close('user');
        continue;
      }
      if (lib?.shelf.isOpen) {
        if (EXIT_KEYS.has(code)) lib.shelf.close('user');
        continue;
      }
      if (lib?.read.isOpen) {
        if (EXIT_KEYS.has(code)) lib.read.close('user');
        continue;
      }
      if (code === 'KeyG' && dropCarried()) {
        try {
          localStorage.setItem('lab.dropSeen', String(++dropSeen));
        } catch {}
      }
      if (code === 'KeyF' && act) {
        if (act.kind === 'station') {
          // The server takes events in order: hands empty first, then the claim.
          if (act.drop) dropCarried(1);
          net.send({ t: 'event', kind: 'puz.claim', data: { s: act.s.idx } });
        } else if (act.kind === 'button') net.send({ t: 'event', kind: 'alarm.toggle' });
        else if (act.kind === 'take') {
          net.send({ t: 'event', kind: 'fil.take', data: { i: act.i } });
          try {
            localStorage.setItem('lab.takeSeen', String(++takeSeen));
          } catch {}
        } else if (act.kind === 'drop') net.send({ t: 'event', kind: 'fil.drop' });
        else if (act.kind === 'cab') enterCabinet(act.c);
        else if (act.kind === 'btake') {
          net.send({ t: 'event', kind: 'lib.take', data: { b: act.b } });
          try {
            localStorage.setItem('lab.takeSeen', String(++takeSeen));
          } catch {}
        } else if (act.kind === 'case') enterShelf(act.c);
        else if (act.kind === 'read') enterRead();
      }
      if (code === 'Digit1') net.send({ t: 'event', kind: 'emote', data: { emote: 'wave' } });
      if (code === 'Digit2') net.send({ t: 'event', kind: 'emote', data: { emote: 'cheer' } });
      if (code === 'Digit3') net.send({ t: 'event', kind: 'emote', data: { emote: 'shrug' } });
    }
  }

  const renderTime = net.serverNow() - NET.interpDelayMs;
  for (const [id, r] of remotes) {
    const s = sampleRemote(r, renderTime);
    r.avatar.root.position.set(s.x, s.y, s.z);
    r.avatar.root.rotation.y = s.yaw;
    r.motion ??= { speed: 0 };
    r.avatar.animate(dt, motionFor(r.motion, r.last, s, dt, workingAt.has(id), !!fil?.holders.has(id) || (lib?.stacks.get(id)?.length ?? 0) > 0), now);
    r.last = { x: s.x, z: s.z };
  }

  ui.tick(dt, now);
  if (fil) {
    fil.view.tick(dt);
    fil.items.update(dt);
    fil.cabinets.update(dt);
  }
  if (lib) {
    lib.books.update(dt);
    lib.room.update(dt);
  }
  lab.monster.timeScale = ui.timeScale; // dev slow motion covers the finale too
  {
    // Once it is awake, the creature looks at whoever is nearest.
    let best = me;
    let bd = Infinity;
    for (const p of [me, ...[...remotes.values()].map((r) => r.avatar?.root?.position).filter(Boolean)]) {
      const d = Math.hypot(p.x - lab.monster.root.position.x, p.z - lab.monster.root.position.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    lab.monster.watch(best.x, best.z);
  }
  lab.update(t, dt, camera.position);
  updateCamera(dt);
  if (lib) {
    camera.updateMatrixWorld();
    lib.shelf.afterCamera(dt);
    lib.read.afterCamera(dt);
  }
  stations.update(t, camera.position, -1);
  fuse.update(dt, camera);
  renderer.render(lab.scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for debugging from the console.
window.lab = { me, remotes, controls, net, stations, ui, dev, monster: lab.monster, ROOM, BUILT, LAYOUT, renderer, camera, camMode, get fil() { return fil; }, get lib() { return lib; }, openCab: (c) => enterCabinet(c), openShelf: (c) => enterShelf(c), openRead: () => enterRead(), HOME, myStack };
