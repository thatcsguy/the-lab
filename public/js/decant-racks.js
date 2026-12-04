// The decanting racks' vials, for every rack at once: glass, rims and the
// restart lever's arm on every rack, and on a solved rack the liquid and
// corks exactly as the solver left them (the server's look: one colour per
// vial, -1 for an empty one). Built from the same parts as the live rack
// (props.js), so stepping back from a rack you just finished changes nothing.
// The racks themselves and their mess are ordinary prop layers (stations.js).
import * as THREE from 'three';
import { STATIONS } from '/shared/lab-layout.js';
import { PALETTE } from '/shared/puzzles/palette.js';
import { Kit, distanceFade } from './geom.js';
import { DECANT, LEVER_UP, decantCount, decantSlotX, decantLeverAt, decantVialGeos, decantLiquid } from './props.js';
import { glassMaterial, outline, toon } from './puzzles/kit3d.js';

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const COLORS = PALETTE.map((p) => new THREE.Color(p.hex));

export function buildDecantRacks(scene) {
  const racks = new Map(); // station idx -> { n, v0 (first vial instance), i (lever instance) }
  let nv = 0;
  let nr = 0;
  for (const s of STATIONS) {
    if (s.type !== 'decanting') continue;
    const n = decantCount(s.tier);
    racks.set(s.idx, { n, v0: nv, i: nr++, shown: null });
    nv += n;
  }
  const G = decantVialGeos();
  // A full vial's liquid in white: the instance colour tints it, and the
  // vertex colours keep the live rack's darker dividers and bright top rim.
  const white = new THREE.Color(1, 1, 1);
  const liquidGeo = decantLiquid(new Kit({ grade: false }), G, [white, white, white, white], 0, 0).build();

  const meshes = [];
  const mk = (geo, mat, count, { ink = false, order = 0, colors = false } = {}) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
    m.count = count;
    m.frustumCulled = false;
    m.renderOrder = order;
    for (let i = 0; i < count; i++) m.setMatrixAt(i, ZERO);
    if (colors) m.setColorAt(0, white);
    scene.add(m);
    meshes.push(m);
    if (ink) {
      const ol = new THREE.InstancedMesh(geo, outline, Math.max(1, count));
      ol.count = count;
      ol.frustumCulled = false;
      ol.instanceMatrix = m.instanceMatrix;
      scene.add(ol);
    }
    return m;
  };
  const glassGeo = mergeTwo(G.tube, G.bowl);
  const glass = mk(glassGeo, glassMaterial(), nv, { order: 2 });
  // Liquid and highlight are unlit, so they fade with distance (geom.js).
  const shine = mk(G.shine, distanceFade(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false })), nv, { order: 3 });
  const rims = mk(G.rim, toon('#6f7c74'), nv, { ink: true });
  const liquid = mk(liquidGeo, distanceFade(new THREE.MeshBasicMaterial({ vertexColors: true })), nv, { colors: true });
  const corks = mk(G.cork, toon('#c79a64'), nv, { ink: true });
  // The lever's bare arm and its unlit lamp (plate and knob are in the prop).
  const armGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8).translate(0, 0.045, 0);
  const arms = mk(armGeo, toon('#8d99a6'), nr);
  const lamps = mk(new THREE.SphereGeometry(0.011, 12, 8), new THREE.MeshBasicMaterial({ color: '#333a40' }), nr);
  const ARM = new THREE.Matrix4().makeTranslation(0, 0.014, 0.02).multiply(new THREE.Matrix4().makeRotationX(LEVER_UP));
  const LAMP = new THREE.Matrix4().makeTranslation(0, 0.018, -0.035);

  const m4 = new THREE.Matrix4();
  const at = new THREE.Matrix4();
  let dirty = false;

  return {
    // Draw rack `idx` at station matrix `m` (null: a live rack is there now),
    // with the solved look `look` (null: unsolved, no liquid of its own).
    set(idx, m, look) {
      const R = racks.get(idx);
      if (!R) return;
      const key = m ? `${m.elements.join(',')}|${look ?? ''}` : '';
      if (key === R.shown) return;
      R.shown = key;
      dirty = true;
      for (let i = 0; i < R.n; i++) {
        const v = R.v0 + i;
        if (!m) {
          for (const mesh of [glass, shine, rims, liquid, corks]) mesh.setMatrixAt(v, ZERO);
          continue;
        }
        m4.copy(m).multiply(at.makeTranslation(decantSlotX(R.n, i), DECANT.RIM_Y, 0));
        glass.setMatrixAt(v, m4);
        shine.setMatrixAt(v, m4);
        rims.setMatrixAt(v, m4);
        const c = look?.[i] ?? -1;
        const full = c >= 0 && COLORS[c];
        liquid.setMatrixAt(v, full ? m4 : ZERO);
        corks.setMatrixAt(v, full ? m4 : ZERO);
        if (full) liquid.setColorAt(v, COLORS[c]);
      }
      if (!m) {
        arms.setMatrixAt(R.i, ZERO);
        lamps.setMatrixAt(R.i, ZERO);
      } else {
        const L = at.makeTranslation(...decantLeverAt(R.n));
        arms.setMatrixAt(R.i, m4.copy(m).multiply(L).multiply(ARM));
        lamps.setMatrixAt(R.i, m4.copy(m).multiply(L).multiply(LAMP));
      }
    },
    flush() {
      if (!dirty) return;
      dirty = false;
      for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
      liquid.instanceColor.needsUpdate = true;
    },
  };
}

function mergeTwo(a, b) {
  const k = new Kit({ grade: false });
  k.add(a.clone(), '#ffffff').add(b.clone(), '#ffffff');
  return k.build();
}
