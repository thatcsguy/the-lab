import * as THREE from 'three';
import { buildLab } from './scene.js';
import { createAvatar } from './avatar.js';
import { Controls } from './controls.js';
import { Net } from './net.js';
import { NET, ALARM_BUTTON, colliders, groundHeight, wrapAngle } from '/shared/lab-layout.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const rosterEl = document.getElementById('roster');
const promptEl = document.getElementById('prompt');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 100);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const lab = buildLab();
const boxes = colliders();
const controls = new Controls(canvas);

// ---- State ----------------------------------------------------------------

const params = new URLSearchParams(location.search);
const myName = params.get('name') || localStorage.getItem('lab.name') || `Janitor ${Math.floor(Math.random() * 900 + 100)}`;
try {
  localStorage.setItem('lab.name', myName);
} catch {}

const me = { id: null, x: 0, y: 0, z: 0, yaw: 0, avatar: null };
const remotes = new Map(); // id -> { info, avatar, buffer: [{time, x, y, z, yaw}], last: {x, z} }
let world = {};

// ---- Networking -----------------------------------------------------------

const net = new Net({
  open() {
    statusEl.textContent = 'Connected';
  },
  close() {
    statusEl.textContent = 'Disconnected. Refresh to rejoin.';
  },
  welcome(msg) {
    me.id = msg.id;
    for (const p of msg.players) {
      if (p.id === me.id) {
        Object.assign(me, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
        me.avatar = createAvatar(p.name, p.color, { showTag: false });
        lab.scene.add(me.avatar.root);
        me.name = p.name;
      } else {
        addRemote(p);
      }
    }
    controls.camYaw = me.yaw;
    applyWorld(msg.world);
    updateRoster();
  },
  join(msg) {
    addRemote(msg.player);
    updateRoster();
  },
  leave(msg) {
    const r = remotes.get(msg.id);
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
  },
  world(msg) {
    applyWorld(msg.patch);
  },
  event(msg) {
    if (msg.kind === 'emote') {
      const av = msg.by === me.id ? me.avatar : remotes.get(msg.by)?.avatar;
      av?.showEmote(msg.data.emote, performance.now());
    }
  },
});
net.connect(myName);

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

function updateCamera() {
  const { camYaw, camPitch, distance } = controls;
  camTarget.set(me.x, me.y + 1.5, me.z);
  camDir.set(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch));
  // Pull the camera in if a wall or shelf is between it and the player.
  raycaster.set(camTarget, camDir);
  raycaster.far = distance;
  const hit = raycaster.intersectObjects(lab.obstacles, false)[0];
  const d = hit ? Math.max(0.3, hit.distance - 0.25) : distance;
  camera.position.copy(camTarget).addScaledVector(camDir, d);
  if (camera.position.y < 0.2) camera.position.y = 0.2;
  camera.lookAt(camTarget);
  // Fade own avatar when the camera is very close.
  if (me.avatar) me.avatar.root.visible = d > 0.8;
}

// ---- Animation input ----------------------------------------------------------

// Derives animation state from how a pose changed this frame. Works the same
// for the local player and interpolated remote players. `m` keeps a smoothed speed.
function motionFor(m, prev, pose, dt) {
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
  };
}

// ---- Main loop --------------------------------------------------------------

const clock = new THREE.Clock();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  const now = performance.now();

  if (me.avatar) {
    const prev = { x: me.x, z: me.z };
    controls.update(me, dt, boxes);
    me.avatar.root.position.set(me.x, me.y, me.z);
    me.avatar.root.rotation.y = me.yaw;
    me.motion ??= { speed: 0 };
    me.avatar.animate(dt, motionFor(me.motion, prev, me, dt), now);

    const nearButton = Math.hypot(me.x - ALARM_BUTTON.x, me.z - ALARM_BUTTON.z) < ALARM_BUTTON.reach;
    promptEl.hidden = !nearButton;
    for (const code of controls.takePressed()) {
      if (code === 'KeyF' && nearButton) net.send({ t: 'event', kind: 'alarm.toggle' });
      if (code === 'Digit1') net.send({ t: 'event', kind: 'emote', data: { emote: 'wave' } });
      if (code === 'Digit2') net.send({ t: 'event', kind: 'emote', data: { emote: 'cheer' } });
      if (code === 'Digit3') net.send({ t: 'event', kind: 'emote', data: { emote: 'shrug' } });
    }
  }

  const renderTime = net.serverNow() - NET.interpDelayMs;
  for (const r of remotes.values()) {
    const s = sampleRemote(r, renderTime);
    r.avatar.root.position.set(s.x, s.y, s.z);
    r.avatar.root.rotation.y = s.yaw;
    r.motion ??= { speed: 0 };
    r.avatar.animate(dt, motionFor(r.motion, r.last, s, dt), now);
    r.last = { x: s.x, z: s.z };
  }

  lab.update(t, dt);
  updateCamera();
  renderer.render(lab.scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for debugging from the console.
window.lab = { me, remotes, controls, net };
