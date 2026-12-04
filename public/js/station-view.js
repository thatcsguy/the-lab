// Working at a station, in the world. Pressing F moves the camera in to your
// own eye position at the bench, the instanced prop of that station is swapped
// for a live Group built from the puzzle view, and you click or drag the real
// objects. No DOM, no text: restart is the lever, leaving is Esc / F / right
// click / any movement key.
//
// Puzzle modules (./puzzles/<type>.js) export
//   mount({ group, view, send, zoneColor }) -> {
//     frame(view)  { target:[x,y,z], elev, w, h, lever:[x,y,z], leverRot?, leverScale? }  (station-local metres)
//     update(view, msg), tick(dt, now),
//     down(hit, ev), move(hit, ev), up(hit, ev), wheel?(hit, ev)
//        hit = { local: Ray in station space, world: Ray }
//     busy()  true while something is still animating
//     flourish()  the short solved animation (0.9 s)
//     cursor()  'default' | 'grab' | 'grabbing' | 'pointer'
//     destroy()
//   }
import * as THREE from 'three';
import { PUZZLE_3D } from './puzzles/index.js';
import { LAYOUT } from '/shared/lab-layout.js';
import { makeLever, disposeTree, ease, clamp01 } from './puzzles/kit3d.js';

const FOV = 40;
const FLOURISH_MS = 900;
const SETTLE_MS = 600; // a dirty station stands a few degrees askew: it squares up during the flourish

export class StationView {
  constructor({ scene, camera, canvas, stations, send, onClose }) {
    Object.assign(this, { scene, camera, canvas, stations, send, onClose });
    this.station = null;
    this.mod = null;
    this.group = null;
    this.view = null;
    this.solving = null; // { phase: 'wait' | 'flourish', t0 }
    this.lastPose = null;
    this.mouse = new THREE.Vector2(); // NDC, for picking
    this.raycaster = new THREE.Raycaster();
    this.inv = new THREE.Matrix4();
    this.held = false;
    this.timeScale = 1; // dev: slow motion for screenshots

    const ndc = (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      ndc(e);
      if (e.button === 2) {
        this.close('user');
        return;
      }
      if (e.button !== 0 || this.solving) return;
      canvas.setPointerCapture?.(e.pointerId);
      const hit = this.hit();
      if (this.lever.hits(hit.world)) {
        this.lever.held = true;
        return;
      }
      this.held = true;
      this.mod.down(hit, e);
      this.updateCursor();
    });
    canvas.addEventListener('pointermove', (e) => {
      ndc(e);
      if (!this.isOpen || this.solving) return;
      const hit = this.hit();
      if (this.lever.held && !this.lever.hits(hit.world)) this.lever.held = false;
      this.mod.move(hit, e);
      this.updateCursor(hit);
    });
    canvas.addEventListener('pointerleave', () => {
      if (this.isOpen && !this.solving) this.mod.leave?.();
    });
    window.addEventListener('pointerup', (e) => {
      if (!this.isOpen || e.button !== 0) return;
      this.lever.held = false;
      if (!this.held) return;
      this.held = false;
      if (this.solving) return;
      this.mod.up(this.hit(), e);
      this.updateCursor();
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.isOpen || this.solving) return;
      this.mod.wheel?.(this.hit(), e);
    });
  }

  get isOpen() {
    return this.station != null;
  }

  hit() {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const world = this.raycaster.ray.clone();
    this.group.updateMatrixWorld();
    const local = world.clone().applyMatrix4(this.inv.copy(this.group.matrixWorld).invert());
    return { world, local };
  }

  updateCursor(hit) {
    let c = this.mod?.cursor() ?? 'default';
    if (hit && c === 'default' && this.lever.hits(hit.world)) c = 'pointer';
    this.canvas.style.cursor = c;
  }

  open(station, msg) {
    this.closeNow();
    this.station = station;
    this.view = msg.view;
    const group = new THREE.Group();
    // The camera keeps the framing it opened with, whatever the station does.
    this.anchor = this.stations.matrixOf(station.idx).clone();
    group.applyMatrix4(this.anchor);
    this.group = group;
    this.stations.setActive(station.idx);
    const zone = LAYOUT.jobs.find((z) => z.id === station.job);
    this.mod = PUZZLE_3D[station.type].mount({
      group,
      view: msg.view,
      send: (m) => this.send(m),
      zoneColor: zone?.color ?? '#5be37a',
    });
    this.frame = this.mod.frame(msg.view);
    this.lever = makeLever();
    this.lever.root.position.set(...this.frame.lever);
    if (this.frame.leverRot) this.lever.root.rotation.set(...this.frame.leverRot);
    if (this.frame.leverScale) this.lever.root.scale.setScalar(this.frame.leverScale);
    group.add(this.lever.root);
    this.scene.add(group);
    this.refreshLever();
    this.lastPose = this.pose();
    if (msg.view.solved) this.startSolve();
  }

  refreshLever() {
    const v = this.view;
    const stuck = v.stuck;
    this.lever.set(v.solved ? 'off' : stuck ? 'stuck' : v.moves > 0 ? 'ready' : 'off');
  }

  update(msg) {
    if (!this.mod || !msg.view) return;
    this.view = msg.view;
    this.mod.update(msg.view, msg);
    this.refreshLever();
    if (msg.view.solved) this.startSolve();
  }

  startSolve() {
    if (this.solving) return;
    this.solving = { phase: 'wait', t0: this.clock ?? 0 };
    this.lever.held = false;
    this.canvas.style.cursor = 'default';
  }

  tick(dt, now) {
    if (!this.mod) return;
    dt *= this.timeScale;
    now = this.clock = (this.clock ?? 0) + dt * 1000;
    this.mod.tick(dt, now);
    if (this.lever.tick(dt, now) && !this.solving) this.send({ op: 'restart' });
    const s = this.solving;
    if (s?.phase === 'wait' && !this.mod.busy()) {
      s.phase = 'flourish';
      s.t0 = now;
      this.mod.flourish();
    } else if (s?.phase === 'flourish') {
      this.settle(ease.inOutCubic(clamp01((now - s.t0) / SETTLE_MS)));
      if (now - s.t0 > FLOURISH_MS) this.finishSolve();
    }
  }

  // Move the live station from where it stood while dirty (k = 0) to where
  // the clean station stands (k = 1), so it hands over without a jump.
  settle(k) {
    if (!this.group || !this.anchor) return;
    const a = (this.settleFrom ??= { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() });
    const b = (this.settleTo ??= { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() });
    this.anchor.decompose(a.p, a.q, a.s);
    this.stations.straightOf(this.station.idx).decompose(b.p, b.q, b.s);
    this.group.position.lerpVectors(a.p, b.p, k);
    this.group.quaternion.slerpQuaternions(a.q, b.q, k);
  }

  finishSolve() {
    const idx = this.station.idx;
    this.settle(1);
    this.lastPose = this.pose();
    // A module that can leave its solved object standing (the patch panel)
    // hands the Group over to the station renderer instead of disposing it.
    if (this.mod?.settle?.()) {
      const g = this.group;
      g.remove(this.lever.root);
      disposeTree(this.lever.root);
      this.mod.destroy();
      this.mod = null;
      this.group = null;
      this.stations.keep(idx, g);
    }
    this.closeNow();
    this.stations.celebrate(idx);
    this.onClose('solved');
  }

  // Camera pose in world space: the puzzle's fit box filling the view at FOV.
  // The framing is fixed: the mouse only moves the pointer, never the camera.
  pose(aspect = this.camera.aspect) {
    if (!this.group) return this.lastPose;
    const f = this.frame;
    const t = Math.tan(((FOV / 2) * Math.PI) / 180);
    const d = Math.max(f.w / 2 / (t * aspect), f.h / 2 / t) * 1.08;
    const target = new THREE.Vector3(...f.target);
    const pos = target.clone().add(new THREE.Vector3(0, Math.sin(f.elev), Math.cos(f.elev)).multiplyScalar(d));
    pos.applyMatrix4(this.anchor);
    target.applyMatrix4(this.anchor);
    return (this.lastPose = { pos, look: target, fov: FOV });
  }

  close(reason) {
    if (!this.isOpen) return;
    // Leaving during the solved flourish just skips to the end of it.
    if (this.solving) {
      this.finishSolve();
      return;
    }
    this.lastPose = this.pose();
    this.closeNow();
    this.onClose(reason);
  }

  closeNow() {
    if (this.group) {
      this.mod?.destroy();
      this.scene.remove(this.group);
      disposeTree(this.group);
    }
    if (this.station) this.stations.setActive(-1);
    this.mod = null;
    this.group = null;
    this.station = null;
    this.view = null;
    this.solving = null;
    this.held = false;
    this.canvas.style.cursor = 'default';
  }
}
