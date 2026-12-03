// Placeholder player model: a coloured capsule with goggles (so you can tell
// which way it faces), a floating name tag and an emote bubble.
import * as THREE from 'three';

const EMOTE_TEXT = { wave: '👋', cheer: '🎉', shrug: '🤷' };

export function createAvatar(name, color, { showTag = true } = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group(); // bobs while walking
  root.add(body);

  const suit = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.7 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.7, 4, 10), suit);
  torso.position.y = 0.65;
  body.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshStandardMaterial({ color: 0xf1d3b3 }));
  head.position.y = 1.45;
  body.add(head);

  // Goggles on the -Z side = forward.
  const goggleMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x00ffaa, emissiveIntensity: 0.6 });
  for (const s of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10), goggleMat);
    g.rotation.x = Math.PI / 2;
    g.position.set(s * 0.09, 1.48, -0.19);
    body.add(g);
  }

  const tag = textSprite(name, 0.25);
  tag.position.y = 2.0;
  if (showTag) root.add(tag);

  let bubble = null;
  let bubbleUntil = 0;

  return {
    root,
    walkPhase: 0,
    showEmote(emote, now) {
      if (bubble) root.remove(bubble);
      bubble = textSprite(EMOTE_TEXT[emote] || '?', 0.5, 'rgba(0,0,0,0)');
      bubble.position.y = 2.5;
      root.add(bubble);
      bubbleUntil = now + 2000;
    },
    // speed in m/s, used for a simple walk bob.
    animate(dt, speed, now) {
      if (speed > 0.2) {
        this.walkPhase += dt * speed * 3;
        body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.08;
        body.rotation.z = Math.sin(this.walkPhase) * 0.05;
      } else {
        body.position.y *= 0.8;
        body.rotation.z *= 0.8;
      }
      if (bubble && now > bubbleUntil) {
        root.remove(bubble);
        bubble = null;
      }
    },
    dispose() {
      root.traverse((o) => {
        o.geometry?.dispose();
        if (o.material?.map) o.material.map.dispose();
      });
    },
  };
}

function textSprite(text, height, bg = 'rgba(0,0,0,0.55)') {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '600 48px system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 32;
  canvas.width = w;
  canvas.height = 64;
  ctx.font = font;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, 64);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.scale.set((w / 64) * height, height, 1);
  return sprite;
}
