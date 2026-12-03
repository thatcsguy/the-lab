// Two first-person views for the Reading Room.
//
// ShelfView: F at a bookcase (or a staging trolley) moves the camera to your
// eyes in front of it. The books you carry sit in your arms at the lower
// right, the one you've picked held up so you can read its cover. Point at a
// gap on a shelf and it slides in for a look; click to put it there. Point at
// a book on the shelf and it eases out; click to take it (books in their
// exact place are locked and only wobble). Click a book in your arms, or
// scroll, to hold up a different one. The camera holds a fixed framing; a
// tall case has an upper and a lower one, and resting the pointer on the top
// or bottom edge over the case glides to the other.
//
// ReadView: F with books in your arms and nothing in front of you. Your eyes
// drop to the book in your hands. Click or scroll to turn to the next one.
//
// Leave either with Esc, F, right click or any movement key.
import * as THREE from 'three';
import { BUILT } from '/shared/lab-layout.js';
import { BOOKS } from '/shared/library/catalogue.js';
import { CASE_DIMS, innerOf, rowY, rowPitch, SHELF_T, STACK_MAX } from '/shared/library/shelf.js';
import { CASE_SLOTS, caseMatrix, LIE, FACE_ME } from './books.js';

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const HERO_AT = [0.33, -0.1, -0.56];
const SHELF_FOV = 50;
const SHELF_DIST = 1.32;
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const TILT_BACK = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.14);

// Places the books you carry in camera space: the chosen one held up, the
// rest in a pile under it with their spines toward you.
function placeHands(camera, books, stack, sel, layout) {
  const camQ = camera.quaternion;
  // The top of the pile sits at layout.pile; the rest go down out of view.
  let y = 0;
  const pile = stack.filter((b) => b !== sel).reverse();
  pile.forEach((b) => {
    const B = BOOKS[b];
    _v.set(layout.pile[0], layout.pile[1] - y - B.t / 2, layout.pile[2]).applyQuaternion(camQ).add(camera.position);
    _q.copy(camQ).multiply(TURN).multiply(LIE); // cover the right way up to you
    books.setOverride(b, _v, _q, false);
    y += B.t + 0.003;
  });
}

// The hero glides between your hands and a shelf slot.
class HeroMotion {
  constructor() {
    this.p = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.has = false;
  }
  to(mesh, pos, quat, dt, rate = 14) {
    if (!this.has) {
      this.p.copy(pos);
      this.q.copy(quat);
      this.has = true;
    }
    const k = Math.min(1, dt * rate);
    this.p.lerp(pos, k);
    this.q.slerp(quat, k);
    mesh.position.copy(this.p);
    mesh.quaternion.copy(this.q);
  }
}

class HandsBase {
  constructor({ camera, canvas, books, lib, onClose }) {
    Object.assign(this, { camera, canvas, books, lib, onClose });
    this.mouse = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.open_ = false;
    this.handHover = -1;
    this.clock = 0;
  }
  get isOpen() {
    return this.open_;
  }
  ndc(e) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  // Which of your own books the pointer is over (pile or held up), or -1.
  pickHands() {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const stack = this.lib.myStack();
    const sel = this.lib.sel();
    if (sel >= 0 && this.books.hero.mesh.visible && !this.previewing) {
      if (this.raycaster.intersectObject(this.books.hero.mesh, false).length) return sel;
    }
    const hits = this.raycaster.intersectObject(this.books.mesh, false);
    for (const h of hits) if (stack.includes(h.instanceId) && h.instanceId !== sel) return h.instanceId;
    return -1;
  }
  cycle(dir = 1) {
    const stack = this.lib.myStack();
    if (stack.length < 2) return;
    const i = stack.indexOf(this.lib.sel());
    this.lib.select(stack[(i + dir + stack.length) % stack.length]);
  }
  releaseHands() {
    for (const b of this.lib.myStack()) this.books.setOverride(b, null, null, false);
    this.books.hero.show(-1);
    for (const b of this.lib.myStack()) this.books.setHidden(b, false);
  }
}

export class ShelfView extends HandsBase {
  constructor(opts) {
    super(opts);
    this.send = opts.send;
    this.c = -1;
    this.hover = null; // { s, kind: 'place' | 'pull' | 'locked', b }
    this.pending = -1;
    this.wobble = null;
    this.hero = new HeroMotion();
    this.camY = 1.2;
    canvas(opts.canvas, this);
  }

  open(c) {
    this.c = c;
    this.cab = BUILT.bookcases[c];
    this.kind = this.cab.kind;
    this.D = CASE_DIMS[this.kind];
    this.M = caseMatrix(c);
    this.inv = this.M.clone().invert();
    this.Q = new THREE.Quaternion().setFromRotationMatrix(this.M);
    this.hover = null;
    this.pending = -1;
    this.open_ = true;
    this.hero.has = false;
    // Start on the upper shelves, under the brass plaque.
    this.stop = 0;
    this.edgeT = 0;
    this.camY = this.kind === 'trolley' ? 1.3 : this.stops()[0];
    this.lastPose = this.pose();
  }

  close(reason) {
    if (!this.open_) return;
    this.lastPose = this.pose();
    this.unhover();
    this.releaseHands();
    this.open_ = false;
    this.c = -1;
    this.onClose(reason);
  }

  unhover() {
    if (this.hover?.kind === 'pull' || this.hover?.kind === 'locked') this.books.setOverride(this.hover.b, null, null, true);
    this.hover = null;
    this.books.hoverMark(-1);
  }

  // Pointer in case-local coordinates on the front plane.
  local() {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const ray = this.raycaster.ray.clone().applyMatrix4(this.inv);
    const z0 = this.D.d / 2;
    if (Math.abs(ray.direction.z) < 1e-6) return null;
    const t = (z0 - ray.origin.z) / ray.direction.z;
    if (t < 0) return null;
    return { x: ray.origin.x + ray.direction.x * t, y: ray.origin.y + ray.direction.y * t };
  }

  pick() {
    if (!this.open_) return;
    this.handHover = this.pickHands();
    let next = null;
    if (this.handHover < 0) {
      const p = this.local();
      if (p) {
        const slots = CASE_SLOTS[this.c];
        const pitch = rowPitch(this.kind);
        let bd = Infinity;
        for (let s = 0; s < slots.length; s++) {
          const sl = slots[s];
          const y0 = rowY(this.kind, sl.row);
          if (p.y < y0 - 0.02 || p.y > y0 + pitch - SHELF_T) continue;
          const d = Math.abs(p.x - sl.x);
          if (d > Math.max(sl.w / 2 + 0.012, 0.03) || d >= bd) continue;
          bd = d;
          const b = this.lib.slots(this.c)[s];
          if (b >= 0) next = { s, b, kind: this.lib.isHome(b, this.c, s) ? 'locked' : 'pull' };
          else next = this.lib.sel() >= 0 ? { s, b: -1, kind: 'place' } : null;
        }
      }
    }
    const same = (a, b) => (a && b ? a.s === b.s && a.kind === b.kind : a === b);
    if (same(next, this.hover)) return;
    this.unhover();
    this.hover = next;
    this.books.hoverMark(next?.kind === 'place' ? this.c : -1, next?.s ?? -1);
    if (next && (next.kind === 'pull' || next.kind === 'locked')) {
      // Ease the book out of the shelf for a better look.
      const P = this.books.slotWorld(this.c, next.s, next.b);
      P.pos.add(_v.set(0, next.kind === 'locked' ? 0.002 : 0.012, next.kind === 'locked' ? 0.045 : 0.07).applyQuaternion(this.Q));
      P.quat.premultiply(_q.setFromAxisAngle(UP, next.kind === 'locked' ? 0.12 : 0.25));
      this.books.setOverride(next.b, P.pos, P.quat, true);
    }
  }

  click(button) {
    if (!this.open_) return;
    if (button === 2) return this.close('user');
    if (button !== 0) return;
    this.pick();
    if (this.handHover >= 0) {
      if (this.handHover === this.lib.sel()) this.cycle(1);
      else this.lib.select(this.handHover);
      return;
    }
    const h = this.hover;
    if (!h || this.pending >= 0) return;
    if (h.kind === 'place') {
      const b = this.lib.sel();
      if (b < 0) return;
      this.pending = b;
      this.send({ t: 'event', kind: 'lib.place', data: { b, c: this.c, s: h.s } });
    } else if (h.kind === 'pull') {
      if (this.lib.myStack().length >= STACK_MAX) {
        this.wobble = { b: h.b, t: 0 };
        return;
      }
      this.pending = h.b;
      this.books.setOverride(h.b, null, null, false);
      this.hover = null;
      this.send({ t: 'event', kind: 'lib.pull', data: { c: this.c, s: h.s } });
    } else if (h.kind === 'locked') this.wobble = { b: h.b, t: 0 };
  }

  // A book just pulled off the shelf starts its trip to your hands from there.
  heroFrom(pose) {
    if (!pose || !this.open_) return;
    this.hero.p.copy(pose.pos);
    this.hero.q.copy(pose.quat);
    this.hero.has = true;
    this.lastSel = this.lib.sel();
  }

  // The server moved one of the books this view cares about.
  changed(b) {
    if (b === this.pending) this.pending = -1;
    if (this.hover && (this.hover.b === b || this.lib.slots(this.c)[this.hover.s] !== (this.hover.b ?? -1))) {
      if (this.hover.kind !== 'place') this.books.setOverride(this.hover.b, null, null, false);
      this.hover = null;
    }
    this.pick();
  }

  // Camera heights of the fixed framings, top first. One if the case fits.
  stops() {
    const half = SHELF_DIST * Math.tan(((SHELF_FOV / 2) * Math.PI) / 180);
    const bot = innerOf(this.kind).y0 - 0.04;
    const top = this.D.h + 0.04;
    if (top - bot <= 2 * half) return [(top + bot) / 2];
    return [top - half, bot + half];
  }

  // Pointer resting in the top or bottom edge band, over the case, for a
  // moment: glide to the next framing that way.
  edgeScroll(dt) {
    const n = this.kind === 'trolley' ? 1 : this.stops().length;
    const band = Math.abs(this.mouse.y) > 0.86 && this.handHover < 0 ? Math.sign(this.mouse.y) : 0;
    const p = band ? this.local() : null;
    const over = p && Math.abs(p.x) < this.D.w / 2 + 0.05;
    const next = this.stop - (over ? band : 0);
    if (!over || next < 0 || next >= n) {
      this.edgeT = 0;
      return;
    }
    this.edgeT += dt;
    if (this.edgeT > 0.18) {
      this.stop = next;
      this.edgeT = 0;
    }
  }

  pose() {
    if (!this.open_) return this.lastPose;
    const FOV = SHELF_FOV;
    let pos;
    let at;
    if (this.kind === 'trolley') {
      // Looking down onto the trolley's two tiers.
      pos = new THREE.Vector3(0, 1.3, this.D.d / 2 + 0.95).applyMatrix4(this.M);
      at = new THREE.Vector3(0, 0.45, 0).applyMatrix4(this.M);
    } else {
      // A tall case is seen in two fixed framings (upper and lower shelves).
      // The camera holds still; it only glides to the other framing when you
      // rest the pointer at the top or bottom edge over the case.
      const want = this.stops()[this.stop] ?? this.camY;
      const now = performance.now();
      const dt = Math.min(0.1, (now - (this.poseT ?? now)) / 1000);
      this.poseT = now;
      this.camY += (want - this.camY) * (1 - Math.exp(-dt * 7));
      if (Math.abs(want - this.camY) < 1e-4) this.camY = want;
      pos = new THREE.Vector3(0, this.camY, this.D.d / 2 + SHELF_DIST).applyMatrix4(this.M);
      at = new THREE.Vector3(0, this.camY, this.D.d / 2).applyMatrix4(this.M);
    }
    return (this.lastPose = { pos, look: at, fov: FOV });
  }

  // After the camera moved this frame: your arms ride with it.
  afterCamera(dt) {
    if (!this.open_) return;
    this.clock += dt;
    this.edgeScroll(dt);
    this.pick();
    const sel = this.lib.sel();
    if (sel !== this.lastSel) {
      this.hero.has = false;
      this.lastSel = sel;
    }
    const preview = this.hover?.kind === 'place' && sel >= 0;
    this.previewing = preview;
    placeHands(this.camera, this.books, this.lib.myStack(), sel, { pile: [0.335, -0.26, -0.64] });
    for (const b of this.lib.myStack()) this.books.setHidden(b, b === sel);
    if (sel >= 0) {
      this.books.hero.show(sel);
      if (preview) {
        const P = this.books.slotWorld(this.c, this.hover.s, sel);
        P.pos.add(_v.set(0, 0.015, 0.05).applyQuaternion(this.Q));
        this.hero.to(this.books.hero.mesh, P.pos, P.quat, dt);
      } else {
        _v.set(...HERO_AT).applyQuaternion(this.camera.quaternion).add(this.camera.position);
        _q.copy(this.camera.quaternion).multiply(TILT_BACK).multiply(FACE_ME);
        this.hero.to(this.books.hero.mesh, _v, _q, dt, 18);
      }
    } else this.books.hero.show(-1);
    // A locked book shakes its head; so does one you can't fit in your arms.
    if (this.wobble) {
      this.wobble.t += dt;
      const s = this.lib.slotOf(this.wobble.b);
      const P = s >= 0 ? this.books.slotWorld(this.c, s, this.wobble.b) : null;
      if (this.wobble.t > 0.4 || !P) {
        if (P && this.hover?.b !== this.wobble.b) this.books.setOverride(this.wobble.b, null, null, false);
        this.wobble = null;
      }
      else {
        P.pos.add(_v.set(Math.sin(this.wobble.t * 40) * 0.008, 0.01, 0.025).applyQuaternion(this.Q));
        this.books.setOverride(this.wobble.b, P.pos, P.quat, false);
      }
    }
  }

  tick() {}
}

export class ReadView extends HandsBase {
  constructor(opts) {
    super(opts);
    this.me = opts.me;
    this.hero = new HeroMotion();
    // The lab fades back behind the book you're reading.
    this.dim = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: '#0c0a08', transparent: true, opacity: 0, depthWrite: false }));
    this.dim.visible = false;
    this.dim.renderOrder = 3;
    opts.books.mesh.parent.add(this.dim);
    canvas(opts.canvas, this);
  }

  open() {
    this.open_ = true;
    this.dim.material.opacity = 0;
    this.dim.visible = true;
    this.hero.has = false;
    this.lastPose = this.pose();
  }

  close(reason) {
    if (!this.open_) return;
    this.lastPose = this.pose();
    this.releaseHands();
    this.open_ = false;
    this.dim.visible = false;
    this.onClose(reason);
  }

  pick() {
    if (this.open_) this.handHover = this.pickHands();
  }

  click(button) {
    if (!this.open_) return;
    if (button === 2) return this.close('user');
    if (button !== 0) return;
    this.pick();
    if (this.handHover >= 0 && this.handHover !== this.lib.sel()) this.lib.select(this.handHover);
    else this.cycle(1);
  }

  changed() {
    if (!this.lib.myStack().length) this.close('empty');
  }

  pose() {
    if (!this.open_) return this.lastPose;
    const m = this.me;
    const fx = -Math.sin(m.yaw);
    const fz = -Math.cos(m.yaw);
    const pos = new THREE.Vector3(m.x + fx * 0.05, m.y + 1.55, m.z + fz * 0.05);
    const look = new THREE.Vector3(m.x + fx * 1.0, m.y + 1.28, m.z + fz * 1.0);
    return (this.lastPose = { pos, look, fov: 55 });
  }

  afterCamera(dt) {
    if (!this.open_) return;
    const sel = this.lib.sel();
    if (sel !== this.lastSel) {
      this.hero.has = false;
      this.lastSel = sel;
    }
    this.dim.material.opacity += (0.5 - this.dim.material.opacity) * Math.min(1, dt * 4);
    this.dim.position.set(0, 0, -0.75).applyQuaternion(this.camera.quaternion).add(this.camera.position);
    this.dim.quaternion.copy(this.camera.quaternion);
    placeHands(this.camera, this.books, this.lib.myStack(), sel, { pile: [0.0, -0.228, -0.5] });
    for (const b of this.lib.myStack()) this.books.setHidden(b, b === sel);
    if (sel >= 0) {
      this.books.hero.show(sel);
      _v.set(0, 0.0, -0.37).applyQuaternion(this.camera.quaternion).add(this.camera.position);
      _q.copy(this.camera.quaternion).multiply(TILT_BACK).multiply(FACE_ME);
      this.hero.to(this.books.hero.mesh, _v, _q, dt, 16);
    }
  }

  tick() {}
}

// Pointer and wheel wiring shared by both views.
function canvas(el, view) {
  el.addEventListener('pointermove', (e) => {
    view.ndc(e);
    if (view.isOpen) view.pick();
  });
  el.addEventListener('pointerdown', (e) => {
    if (!view.isOpen) return;
    view.ndc(e);
    view.click(e.button);
  });
  el.addEventListener(
    'wheel',
    (e) => {
      if (!view.isOpen) return;
      view.cycle(e.deltaY > 0 ? 1 : -1);
    },
    { passive: true },
  );
}

void UP;
