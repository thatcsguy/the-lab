import * as THREE from 'three';
import { buildLab } from './scene.js';
import { buildStations } from './stations.js';
import { createAvatar } from './avatar.js';
import { Controls } from './controls.js';
import { Net } from './net.js';
import { PuzzleUI } from './puzzle-ui.js';
import { Hud } from './hud.js';
import { setupDev } from './dev.js';
import { PUZZLES } from '/shared/puzzles/index.js';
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
const rosterEl = document.getElementById('roster');
const promptEl = document.getElementById('prompt');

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
const stations = buildStations(lab.scene);
const boxes = colliders();
const tallBoxes = boxes.filter((b) => b.h >= 0.6);
// Everything the camera must not end up inside: all furniture and clutter, plus
// things that hang from the ceiling (minY > 0).
const camBoxes = [
  ...boxes,
  ...FURNITURE.filter((f) => f.type === 'kiln').map((f) => ({ minX: f.x - 1.7, maxX: f.x + 1.7, minZ: f.z - 1.7, maxZ: f.z + 1.7, minY: 3.0, h: ROOM.height })),
];
const controls = new Controls(canvas);
const hud = new Hud();

// ---- State ----------------------------------------------------------------

const params = new URLSearchParams(location.search);
const myName = params.get('name') || localStorage.getItem('lab.name') || `Janitor ${Math.floor(Math.random() * 900 + 100)}`;
try {
  localStorage.setItem('lab.name', myName);
} catch {}

const me = { id: null, x: 0, y: 0, z: 0, yaw: 0, avatar: null, station: null };
const remotes = new Map(); // id -> { info, avatar, buffer: [{time, x, y, z, yaw}], last: {x, z} }
const workingAt = new Map(); // playerId -> station idx
let world = {};
let walkTo = null; // { x, z, yaw } while auto-walking to a station
let camMode = { k: 0, target: 0, lift: 0 }; // 0 = follow camera, 1 = station close-up

const ui = new PuzzleUI({
  send: (m) => me.station != null && net.send({ t: 'event', kind: 'puz.move', data: { s: me.station, m } }),
  onClose: (reason) => leaveStation(reason),
});

// ---- Networking -----------------------------------------------------------

const net = new Net({
  open() {
    statusEl.textContent = 'Connected';
  },
  close() {
    statusEl.textContent = 'Disconnected. Refresh to rejoin.';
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
      for (const [idx, pid] of msg.stations.occ) {
        stations.setStation(idx, msg.stations.steps[idx], pid, colorOf(pid));
        workingAt.set(pid, idx);
      }
      refreshProgress();
    }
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
    for (const [idx, step, occ] of msg.u) {
      const prevOcc = stations.occ[idx];
      if (prevOcc && workingAt.get(prevOcc) === idx) workingAt.delete(prevOcc);
      if (occ) workingAt.set(occ, idx);
      stations.setStation(idx, step, occ, colorOf(occ));
    }
    refreshProgress();
  },
  puz(msg) {
    const st = STATIONS[msg.s];
    if (!st) return;
    if (msg.err && !msg.view) {
      flashPrompt(
        { busy: 'Someone else is working here', far: 'Get a little closer', solved: 'Already clean ✓', idle: 'You stepped away' }[msg.err] ??
          msg.err,
      );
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
  event(msg) {
    if (msg.kind === 'emote') {
      avatarOf(msg.by)?.showEmote(msg.data.emote, performance.now());
    } else if (msg.kind === 'puz.solved') {
      avatarOf(msg.by)?.showEmote('cheer', performance.now());
      const st = STATIONS[msg.data.s];
      if (st) {
        const label = `${PUZZLES[st.type].name} #${st.id.split('-')[1]}`;
        hud.feed(msg.by === me.id ? `You cleaned ${label}` : `${nameOf(msg.by)} cleaned ${label}`, colorOf(msg.by));
      }
      if (msg.by === me.id) {
        // The solver sees the burst once their panel has closed.
        pendingBurst = msg.data.s;
        setTimeout(firePendingBurst, 2700);
      } else stations.celebrate(msg.data.s);
    }
  },
});
net.connect(myName);

let pendingBurst = null;
function firePendingBurst() {
  if (pendingBurst == null) return;
  stations.celebrate(pendingBurst);
  pendingBurst = null;
}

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

function nameOf(id) {
  return id === me.id ? 'You' : (remotes.get(id)?.info.name ?? 'Someone');
}

function updateRoster() {
  const names = [me.name ? `${me.name} (you)` : null, ...[...remotes.values()].map((r) => r.info.name)].filter(Boolean);
  statusEl.textContent = `Connected · ${names.length} in the lab`;
  rosterEl.replaceChildren(
    ...names.map((n) => {
      const s = document.createElement('span');
      s.textContent = n;
      return s;
    }),
  );
}

// Overall and per-zone progress for the HUD, signs, grime and lighting.
function refreshProgress() {
  const zones = {};
  let sum = 0;
  for (const z of LAYOUT.zones) if (z.puzzle) zones[z.id] = { solved: 0, count: 0, frac: 0, name: z.name, color: z.color };
  for (const s of STATIONS) {
    const step = stations.steps[s.idx];
    const z = zones[s.zone];
    z.count++;
    z.frac += step / 10;
    if (step >= 10) z.solved++;
    sum += step / 10;
  }
  for (const z of Object.values(zones)) z.frac /= Math.max(1, z.count);
  const p = { total: sum / STATIONS.length, zones };
  lab.setProgress(p);
  hud.set(p);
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
  controls.enabled = false;
  controls.left = controls.right = false;
  controls.unlockPointer();
  walkTo = { ...st.stand };
  camMode.target = 1;
  ui.open(st, msg);
}

function leaveStation(reason) {
  if (me.station == null) return;
  if (reason !== 'solved' && reason !== 'server') net.send({ t: 'event', kind: 'puz.release' });
  me.station = null;
  walkTo = null;
  controls.camYaw = me.yaw;
  if (reason === 'solved') {
    setTimeout(firePendingBurst, 150);
    // Hold the close-up for a beat so you see the station come clean.
    camMode.holdUntil = performance.now() + 1300;
    setTimeout(() => {
      if (me.station == null) {
        camMode.target = 0;
        controls.enabled = true;
      }
    }, 1300);
  } else {
    camMode.target = 0;
    controls.enabled = true;
  }
}

let promptFlash = null;
function flashPrompt(text) {
  promptFlash = { text, until: performance.now() + 1600 };
}

function updatePrompt(near) {
  if (ui.isOpen) {
    promptEl.hidden = true;
    return;
  }
  if (promptFlash && performance.now() < promptFlash.until) {
    promptEl.hidden = false;
    promptEl.textContent = promptFlash.text;
    return;
  }
  const nearButton = Math.hypot(me.x - ALARM_BUTTON.x, me.z - ALARM_BUTTON.z) < ALARM_BUTTON.reach;
  if (near) {
    const step = stations.steps[near.idx];
    const occ = stations.occ[near.idx];
    const puz = PUZZLES[near.type];
    const tier = puz.TIERS[near.tier]?.label ?? near.tier;
    promptEl.hidden = false;
    promptEl.classList.toggle('clean', step >= 10);
    if (step >= 10) promptEl.innerHTML = `${puz.name} <b>#${near.id.split('-')[1]}</b> · already clean ✓`;
    else if (occ && occ !== me.id) promptEl.textContent = `${nameOf(occ)} is working on this one`;
    else promptEl.innerHTML = `<kbd>F</kbd> ${puz.name} <b>#${near.id.split('-')[1]}</b> · ${tier}${step ? ` · ${step * 10}% done` : ''}`;
  } else if (nearButton) {
    promptEl.hidden = false;
    promptEl.classList.remove('clean');
    promptEl.innerHTML = 'Press <kbd>F</kbd> to hit the big red button';
  } else {
    promptEl.hidden = true;
  }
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
const stationPos = new THREE.Vector3();
const stationLook = new THREE.Vector3();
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
    camera.position.set(0, 78, 34);
    camera.lookAt(0, 0, 2);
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
  const st = me.station != null ? STATIONS[me.station] : k.last;
  if (st && e > 0.001) {
    k.last = st;
    // Over the right shoulder, so your own janitor doesn't block the view.
    const back = 1.5;
    const side = 0.85;
    stationPos.set(
      st.stand.x + Math.sin(st.ry) * back + Math.cos(st.ry) * side,
      2.75,
      st.stand.z + Math.cos(st.ry) * back - Math.sin(st.ry) * side,
    );
    stationLook.set(st.x, st.y + 0.25, st.z);
    pos = followPos.clone().lerp(stationPos, e);
    lookAt.lerp(stationLook, e);
  }
  // Whatever blend we ended on, never leave the camera inside a prop: walk it
  // back toward the player's head until it's clear.
  pos = clearCamera(camTarget, pos);
  camera.position.copy(pos);
  camera.lookAt(lookAt);
  // Fade own avatar when the camera is very close.
  if (me.avatar) me.avatar.root.visible = camera.position.distanceTo(camTarget) > 0.8 || e > 0.5;
}

// ---- Animation input ----------------------------------------------------------

// Derives animation state from how a pose changed this frame. Works the same
// for the local player and interpolated remote players. `m` keeps a smoothed speed.
function motionFor(m, prev, pose, dt, working) {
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
  };
}

// ---- Main loop --------------------------------------------------------------

const clock = new THREE.Clock();
const dev = setupDev({ net, me, ui, lab, stations, params, hud, controls });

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
    me.motion ??= { speed: 0 };
    me.avatar.animate(dt, motionFor(me.motion, prev, me, dt, me.station != null && !walkTo), now);

    const near = me.station == null ? nearestStation() : null;
    updatePrompt(near);
    const nearButton = Math.hypot(me.x - ALARM_BUTTON.x, me.z - ALARM_BUTTON.z) < ALARM_BUTTON.reach;
    for (const code of controls.takePressed()) {
      if (ui.isOpen) {
        if (code === 'KeyF' || code === 'Escape') ui.close(ui.closing ? 'solved' : 'user');
        continue;
      }
      if (code === 'KeyF') {
        if (near && stations.steps[near.idx] < 10) net.send({ t: 'event', kind: 'puz.claim', data: { s: near.idx } });
        else if (near) flashPrompt('Already clean ✓');
        else if (nearButton) net.send({ t: 'event', kind: 'alarm.toggle' });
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
    r.avatar.animate(dt, motionFor(r.motion, r.last, s, dt, workingAt.has(id)), now);
    r.last = { x: s.x, z: s.z };
  }

  lab.update(t, dt, camera.position);
  updateCamera(dt);
  // Keep the beacon of the station you're working at (or just cleaned) visible.
  stations.update(t, camera.position, camMode.k > 0.02 ? camMode.last?.idx : -1);
  renderer.render(lab.scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for debugging from the console.
window.lab = { me, remotes, controls, net, stations, ui, dev, ROOM, renderer, camera, camMode };
