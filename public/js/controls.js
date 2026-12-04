// MMO-style third-person controls (WoW / FFXIV "legacy" style).
//
//   W / S          forward / backpedal
//   A / D          strafe
//   Left / Right   turn (arrow keys)
//   Left drag      orbit the camera around the character
//   Right drag     turn the character and camera together
//   Left + Right   run forward
//   Wheel          zoom
//   Space          jump
//   F / G          use / put down what you carry (one-shot, read by main.js)
import { MOVE, PLAYER_RADIUS, clampToRoom, hitsCollider, groundHeight, wrapAngle } from '/shared/lab-layout.js';

const MOUSE_SENS = 0.005;
// Keys reported once per press (movement keys too: they step you away from a station).
const ONE_SHOT = new Set(['KeyF', 'KeyG', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
const PITCH_MIN = -0.35;
const PITCH_MAX = 1.35;
const ZOOM_MIN = 1.5;
const ZOOM_MAX = 14;

export class Controls {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.left = false;
    this.right = false;
    this.camYaw = 0; // absolute yaw of the camera around the player
    this.camPitch = 0.35;
    this.distance = 6;
    this.vy = 0;
    this.onGround = true;
    this.pressed = []; // one-shot keys (F, Esc, 1, 2, 3) consumed by main loop
    this.enabled = true; // false while working at a puzzle station

    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 0) this.left = true;
      if (e.button === 2) this.right = true;
      if (e.button === 0 || e.button === 2) this.lockPointer();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.left = false;
      if (e.button === 2) this.right = false;
      if (!this.left && !this.right) this.unlockPointer();
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.left && !this.right) return;
      // Some browsers report one huge jump right after pointer lock engages.
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.camYaw -= e.movementX * MOUSE_SENS;
      this.camPitch = clamp(this.camPitch + e.movementY * MOUSE_SENS, PITCH_MIN, PITCH_MAX);
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (!this.enabled) return;
        this.distance = clamp(this.distance * (e.deltaY > 0 ? 1.1 : 1 / 1.1), ZOOM_MIN, ZOOM_MAX);
      },
      { passive: false },
    );
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space') e.preventDefault();
      if (!e.repeat && ONE_SHOT.has(e.code)) this.pressed.push(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.left = this.right = false;
      this.unlockPointer();
    });
  }

  lockPointer() {
    // Hides the cursor while dragging, like the MMOs do. Failure is fine:
    // movementX/Y still work without a lock.
    if (document.pointerLockElement !== this.canvas) {
      try {
        const p = this.canvas.requestPointerLock?.();
        p?.catch?.(() => {});
      } catch {}
    }
  }

  unlockPointer() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  takePressed() {
    const p = this.pressed;
    this.pressed = [];
    return p;
  }

  // Advances the local player. `player` has x, y, z, yaw. Returns horizontal speed.
  update(player, dt, boxes) {
    const k = (c) => this.enabled && this.keys.has(c);

    let fwd = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    if (this.left && this.right && fwd === 0) fwd = 1;
    const strafe = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    const turnKeys = (k('ArrowLeft') ? 1 : 0) - (k('ArrowRight') ? 1 : 0);

    if (this.right && this.enabled) {
      // Mouse steering: character faces where the camera faces.
      player.yaw = this.camYaw;
    } else if (turnKeys) {
      const d = turnKeys * MOVE.turn * dt;
      player.yaw += d;
      if (!this.left) this.camYaw += d; // camera follows unless you're looking around
    }
    const moving = fwd !== 0 || strafe !== 0;

    // Camera swings back behind the character when walking (unless dragging).
    if (moving && !this.left && !this.right) {
      this.camYaw += wrapAngle(player.yaw - this.camYaw) * Math.min(1, dt * 2.5);
    }

    let speed = 0;
    if (moving) {
      const sin = Math.sin(player.yaw);
      const cos = Math.cos(player.yaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      let vx = -sin * fwd + cos * strafe;
      let vz = -cos * fwd - sin * strafe;
      const len = Math.hypot(vx, vz) || 1;
      speed = fwd < 0 ? MOVE.back : MOVE.run;
      vx = (vx / len) * speed;
      vz = (vz / len) * speed;

      // Slide along obstacles by resolving each axis separately, in small
      // sub-steps so low frame rates don't stop you short of a wall.
      const steps = Math.max(1, Math.ceil((speed * dt) / 0.05));
      const sdt = dt / steps;
      for (let i = 0; i < steps; i++) {
        const nx = player.x + vx * sdt;
        if (!hitsCollider(nx, player.z, player.y, boxes)) player.x = nx;
        const nz = player.z + vz * sdt;
        if (!hitsCollider(player.x, nz, player.y, boxes)) player.z = nz;
      }
      [player.x, player.z] = clampToRoom(player.x, player.z, PLAYER_RADIUS);
    }

    // Jumping and gravity (you can hop onto benches).
    if (k('Space') && this.onGround) {
      this.vy = MOVE.jump;
      this.onGround = false;
    }
    const prevY = player.y;
    this.vy -= MOVE.gravity * dt;
    player.y += this.vy * dt;
    // Use the height before this frame's fall so fast landings can't tunnel into a bench.
    const ground = groundHeight(player.x, player.z, Math.max(prevY, 0), boxes);
    if (player.y <= ground) {
      player.y = ground;
      this.vy = 0;
      this.onGround = true;
    } else if (player.y > ground + 0.05) {
      this.onGround = false;
    }

    return speed;
  }
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
