// Standing at a filing cabinet. F moves the camera to your eyes in front of
// it. Empty-handed you just study it (what's on which shelf, the crest, the
// painted hints). Carrying something, it follows the mouse to the first free
// slot of whichever compartment you point at; click to shelve it. The cabinet
// decides: it stays, or it gets spat back out onto the floor.
// Leave with Esc, F, right click or any movement key.
import * as THREE from 'three';
import { BUILT } from '/shared/lab-layout.js';
import { compOf, compRect, slotCount, inner } from '/shared/filing/cabinet.js';
import { cabMatrix } from './items.js';

const FOV = 60;

export class CabinetView {
  constructor({ camera, canvas, items, filing, slotsOf, holding, send, onClose }) {
    Object.assign(this, { camera, canvas, items, filing, slotsOf, holding, send, onClose });
    this.c = -1;
    this.mouse = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.hover = -1; // slot the held item is previewed in
    this.pending = false;
    this.closeAt = 0;
    this.clock = 0;
    const ndc = (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    canvas.addEventListener('pointermove', (e) => {
      ndc(e);
      if (this.isOpen) this.pick();
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      ndc(e);
      if (e.button === 2) {
        this.close('user');
        return;
      }
      if (e.button !== 0) return;
      this.pick();
      const i = this.holding();
      if (i < 0 || this.hover < 0 || this.pending) return;
      this.pending = true;
      this.send({ t: 'event', kind: 'fil.place', data: { c: this.c, s: this.hover } });
    });
  }

  get isOpen() {
    return this.c >= 0;
  }

  open(c) {
    this.c = c;
    this.cab = BUILT.cabinets[c];
    this.grid = this.filing.cabs[c].grid;
    this.M = cabMatrix(this.cab);
    this.inv = this.M.clone().invert();
    this.hover = -1;
    this.pending = false;
    this.closeAt = 0;
    this.lastPose = this.pose();
    this.restHeld();
    this.pick();
  }

  // The held item waits low in front of you until you point at a compartment.
  restHeld() {
    const i = this.holding();
    if (i < 0) return;
    const p = new THREE.Vector3(this.cab.w / 2 - 0.1, 0.55, this.cab.d / 2 + 0.75).applyMatrix4(this.M);
    const q = new THREE.Quaternion().setFromRotationMatrix(this.M);
    this.items.setOverride(i, p, q);
  }

  pick() {
    if (!this.isOpen || this.pending) return;
    const i = this.holding();
    if (i < 0) return;
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const ray = this.raycaster.ray.clone().applyMatrix4(this.inv);
    // Intersect the cabinet's front plane (local z = d/2).
    const z0 = this.cab.d / 2;
    if (Math.abs(ray.direction.z) < 1e-6) return;
    const t = (z0 - ray.origin.z) / ray.direction.z;
    const x = ray.origin.x + ray.direction.x * t;
    const y = ray.origin.y + ray.direction.y * t;
    const g = this.grid;
    let comp = -1;
    for (let k = 0; k < g.R * g.C; k++) {
      const r = compRect(g, this.cab, k);
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) comp = k;
    }
    let slot = -1;
    if (comp >= 0) {
      const taken = this.slotsOf(this.c);
      // The free slot of that compartment nearest the pointer.
      let bd = Infinity;
      for (let s = 0; s < slotCount(g); s++) {
        if (compOf(g, s) !== comp || taken[s] >= 0) continue;
        const L = this.filing.slotLocal(this.c, s);
        const d = Math.hypot(L.x - x, L.y + 0.12 - y);
        if (d < bd) [bd, slot] = [d, s];
      }
    }
    if (slot === this.hover) return;
    this.hover = slot;
    if (slot < 0) this.restHeld();
    else {
      const P = this.items.slotPose(this.c, slot);
      P.pos.add(new THREE.Vector3(0, 0.015, 0.1).applyQuaternion(P.quat)); // hovering just proud of the shelf
      this.items.setOverride(i, P.pos, P.quat);
    }
  }

  // The server answered a placement (or someone else filled the slot).
  resolved(ok) {
    this.pending = false;
    this.hover = -1;
    if (this.holding() < 0) this.closeAt = this.clock + (ok ? 0.9 : 1.1);
    else {
      this.restHeld();
      this.pick();
    }
  }

  pose() {
    if (!this.isOpen) return this.lastPose;
    const c = this.cab;
    // Far enough back that the whole front fits, from the plinth to the top of
    // the crest (taller on the grand tier D cabinet).
    const t = Math.tan(((FOV / 2) * Math.PI) / 180);
    const top = c.h + (c.tier === 'D' ? 0.62 : 0.5);
    const bot = 0.12;
    const fitH = top - bot;
    const mid = (top + bot) / 2;
    const back = Math.max(fitH / 2 / t, (c.w + 0.3) / 2 / (t * this.camera.aspect)) * 1.06;
    const pos = new THREE.Vector3(this.mouse.x * 0.08, mid + this.mouse.y * 0.04, c.d / 2 + back).applyMatrix4(this.M);
    const look = new THREE.Vector3(this.mouse.x * 0.1, mid + this.mouse.y * 0.06, c.d / 2).applyMatrix4(this.M);
    return (this.lastPose = { pos, look, fov: FOV });
  }

  tick(dt) {
    this.clock += dt;
    if (this.isOpen && this.closeAt && this.clock > this.closeAt) this.close('done');
  }

  close(reason) {
    if (!this.isOpen) return;
    this.lastPose = this.pose();
    const i = this.holding();
    if (i >= 0) this.items.setOverride(i, null);
    this.c = -1;
    this.onClose(reason);
  }
}

export { inner };
