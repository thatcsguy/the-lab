// Painting the Doctor's books: covers, spines, the field plaques and the
// little pictograms on them. Everything is drawn into 2D canvases at any size,
// so the same painter makes the atlas for every book in the room and the big
// readable cover for the one in your hands.
import { FIELDS, SERIES, BOOKS, roman } from '/shared/library/catalogue.js';
import { rng } from '/shared/rng.js';

export const SERIF = 'Georgia, "Iowan Old Style", "Palatino Linotype", "Book Antiqua", "DejaVu Serif", "Times New Roman", serif';

// ---- Pictograms ---------------------------------------------------------------
// Drawn in a unit box (-1..1, y down) and filled or stroked with the current colour.

const ICONS = {
  flask(g) {
    g.beginPath();
    g.moveTo(-0.22, -0.95);
    g.lineTo(0.22, -0.95);
    g.lineTo(0.22, -0.3);
    g.lineTo(0.8, 0.75);
    g.quadraticCurveTo(0.85, 0.95, 0.6, 0.95);
    g.lineTo(-0.6, 0.95);
    g.quadraticCurveTo(-0.85, 0.95, -0.8, 0.75);
    g.lineTo(-0.22, -0.3);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(-0.15, 0.55, 0.12, 0, 7);
    g.arc(0.25, 0.35, 0.08, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
  heartbolt(g) {
    heart(g, 0.95);
    g.globalCompositeOperation = 'destination-out';
    bolt(g, 0.55);
    g.globalCompositeOperation = 'source-over';
  },
  planet(g) {
    g.beginPath();
    g.arc(0, 0, 0.55, 0, 7);
    g.fill();
    g.lineWidth = 0.14;
    g.beginPath();
    g.ellipse(0, 0, 0.98, 0.3, -0.35, 0.15 * Math.PI, 1.05 * Math.PI, true);
    g.stroke();
  },
  alembic(g) {
    // The old symbol: a circle in a triangle, with a bar.
    g.lineWidth = 0.13;
    g.beginPath();
    g.moveTo(0, -0.95);
    g.lineTo(0.88, 0.7);
    g.lineTo(-0.88, 0.7);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(0, 0.2, 0.33, 0, 7);
    g.stroke();
    g.beginPath();
    g.moveTo(-0.95, 0.95);
    g.lineTo(0.95, 0.95);
    g.stroke();
  },
  leaf(g) {
    g.beginPath();
    g.moveTo(0, -0.95);
    g.bezierCurveTo(0.95, -0.5, 0.75, 0.55, 0, 0.8);
    g.bezierCurveTo(-0.75, 0.55, -0.95, -0.5, 0, -0.95);
    g.fill();
    g.lineWidth = 0.1;
    g.beginPath();
    g.moveTo(0, -0.6);
    g.lineTo(0, 1.0);
    g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(0, -0.6);
    g.lineTo(0, 0.75);
    for (const y of [-0.3, 0.05, 0.4]) {
      g.moveTo(0, y + 0.15);
      g.lineTo(0.4, y - 0.1);
      g.moveTo(0, y + 0.15);
      g.lineTo(-0.4, y - 0.1);
    }
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  },
  footprint(g) {
    g.beginPath();
    g.ellipse(0, 0.3, 0.42, 0.62, 0, 0, 7);
    g.fill();
    [[-0.5, -0.5, 0.17], [-0.2, -0.72, 0.17], [0.13, -0.76, 0.16], [0.42, -0.62, 0.15], [0.6, -0.35, 0.13]].forEach(([x, y, r]) => {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    });
  },
  atom(g) {
    g.lineWidth = 0.09;
    for (const a of [0, Math.PI / 3, -Math.PI / 3]) {
      g.beginPath();
      g.ellipse(0, 0, 0.95, 0.34, a, 0, 7);
      g.stroke();
    }
    g.beginPath();
    g.arc(0, 0, 0.17, 0, 7);
    g.fill();
  },
  coil(g) {
    g.lineWidth = 0.12;
    g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      const y = -0.85 + t * 1.5;
      const x = Math.sin(t * Math.PI * 10) * 0.5;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.fillRect(-0.7, 0.68, 1.4, 0.25);
    bolt(g, 0.35, 0.55, -0.75);
  },
  bone(g) {
    g.save();
    g.rotate(-0.7);
    g.fillRect(-0.6, -0.14, 1.2, 0.28);
    for (const x of [-0.68, 0.68]) for (const y of [-0.2, 0.2]) {
      g.beginPath();
      g.arc(x, y, 0.24, 0, 7);
      g.fill();
    }
    g.restore();
  },
  spiral(g) {
    g.lineWidth = 0.11;
    g.beginPath();
    for (let i = 0; i <= 200; i++) {
      const a = i * 0.12;
      const r = 0.06 + a * 0.04;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  },
  crystal(g) {
    g.beginPath();
    g.moveTo(0, -0.98);
    g.lineTo(0.5, -0.45);
    g.lineTo(0.42, 0.85);
    g.lineTo(-0.42, 0.85);
    g.lineTo(-0.5, -0.45);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(0, -0.98);
    g.lineTo(0.05, 0.85);
    g.moveTo(-0.5, -0.45);
    g.lineTo(0.05, -0.2);
    g.lineTo(0.5, -0.45);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  },
  cog(g) {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 0.7 : 0.95;
      const a0 = a - 0.18;
      const a1 = a + 0.18;
      g.lineTo(Math.cos(a0) * r, Math.sin(a0) * r);
      g.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
    }
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(0, 0, 0.3, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
  stamp(g) {
    g.lineWidth = 0.1;
    g.beginPath();
    g.arc(0, 0, 0.9, 0, 7);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, 0.68, 0, 7);
    g.stroke();
    // A tiny open book in the middle.
    g.beginPath();
    g.moveTo(0, -0.15);
    g.quadraticCurveTo(-0.25, -0.3, -0.45, -0.2);
    g.lineTo(-0.45, 0.3);
    g.quadraticCurveTo(-0.25, 0.2, 0, 0.35);
    g.quadraticCurveTo(0.25, 0.2, 0.45, 0.3);
    g.lineTo(0.45, -0.2);
    g.quadraticCurveTo(0.25, -0.3, 0, -0.15);
    g.fill();
  },
  // ---- Motifs (medium and hard covers) ----
  grid(g) {
    g.lineWidth = 0.07;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
      if ((i === 1 || i === 2 || i === 3) && j === 0) continue;
      g.strokeRect(-0.95 + i * 0.38, -0.7 + j * 0.38, 0.34, 0.34);
    }
  },
  drop(g) {
    g.beginPath();
    g.moveTo(0, -0.95);
    g.bezierCurveTo(0.35, -0.4, 0.7, 0.0, 0.7, 0.35);
    g.arc(0, 0.35, 0.7, 0, Math.PI);
    g.bezierCurveTo(-0.7, 0.0, -0.35, -0.4, 0, -0.95);
    g.fill();
  },
  teacup(g) {
    g.beginPath();
    g.moveTo(-0.75, -0.2);
    g.lineTo(0.55, -0.2);
    g.quadraticCurveTo(0.5, 0.55, -0.1, 0.6);
    g.quadraticCurveTo(-0.7, 0.55, -0.75, -0.2);
    g.fill();
    g.lineWidth = 0.12;
    g.beginPath();
    g.arc(0.6, 0.12, 0.22, -1.4, 1.4);
    g.stroke();
    g.fillRect(-0.95, 0.68, 1.75, 0.12);
    g.lineWidth = 0.07;
    for (const x of [-0.35, 0.05]) {
      g.beginPath();
      g.moveTo(x, -0.4);
      g.bezierCurveTo(x + 0.15, -0.55, x - 0.15, -0.7, x, -0.9);
      g.stroke();
    }
  },
  nose(g) {
    g.lineWidth = 0.13;
    g.beginPath();
    g.moveTo(-0.05, -0.9);
    g.bezierCurveTo(0.1, -0.3, 0.55, 0.2, 0.45, 0.45);
    g.bezierCurveTo(0.35, 0.65, 0.05, 0.55, -0.1, 0.5);
    g.stroke();
    g.lineWidth = 0.06;
    for (const y of [-0.5, -0.2]) {
      g.beginPath();
      g.moveTo(-0.6, y);
      g.bezierCurveTo(-0.45, y - 0.15, -0.75, y - 0.25, -0.6, y - 0.4);
      g.stroke();
    }
  },
  lightning(g) {
    bolt(g, 1);
  },
  frog(g) {
    g.beginPath();
    g.ellipse(0, 0.2, 0.75, 0.5, 0, 0, 7);
    g.fill();
    for (const x of [-0.42, 0.42]) {
      g.beginPath();
      g.arc(x, -0.3, 0.25, 0, 7);
      g.fill();
    }
    g.globalCompositeOperation = 'destination-out';
    for (const x of [-0.42, 0.42]) {
      g.beginPath();
      g.arc(x, -0.32, 0.1, 0, 7);
      g.fill();
    }
    g.lineWidth = 0.06;
    g.beginPath();
    g.arc(0, 0.05, 0.4, 0.3, Math.PI - 0.3);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(s * 0.7, 0.68, 0.3, 0.1, 0, 0, 7);
      g.fill();
    }
  },
  heart(g) {
    heart(g, 0.9);
  },
  moon(g) {
    g.beginPath();
    g.arc(0, 0, 0.8, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(0.38, -0.22, 0.68, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
  star(g) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.4 : 0.98;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  },
  telescope(g) {
    g.save();
    g.rotate(-0.45);
    g.fillRect(-0.85, -0.17, 1.4, 0.34);
    g.fillRect(0.5, -0.24, 0.38, 0.48);
    g.fillRect(-0.98, -0.11, 0.2, 0.22);
    g.restore();
    g.lineWidth = 0.08;
    g.beginPath();
    g.moveTo(0, 0.1);
    g.lineTo(-0.45, 0.95);
    g.moveTo(0, 0.1);
    g.lineTo(0.45, 0.95);
    g.moveTo(0, 0.1);
    g.lineTo(0, 0.95);
    g.stroke();
  },
  sun(g) {
    g.beginPath();
    g.arc(0, 0, 0.45, 0, 7);
    g.fill();
    g.lineWidth = 0.1;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.6, Math.sin(a) * 0.6);
      g.lineTo(Math.cos(a) * 0.95, Math.sin(a) * 0.95);
      g.stroke();
    }
  },
  pebble(g) {
    g.beginPath();
    g.ellipse(0, 0.15, 0.85, 0.6, -0.15, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.ellipse(-0.3, -0.05, 0.22, 0.1, -0.4, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.lineWidth = 0.06;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.95, -0.75 + Math.sin(a) * 0.12);
      g.lineTo(Math.cos(a) * 0.8, -0.65 + Math.sin(a) * 0.1);
      g.stroke();
    }
  },
  potion(g) {
    g.fillRect(-0.15, -0.95, 0.3, 0.15);
    g.fillRect(-0.12, -0.8, 0.24, 0.3);
    g.beginPath();
    g.arc(0, 0.25, 0.68, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(0, 0.25, 0.52, Math.PI * 1.05, Math.PI * 1.95);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
  seed(g) {
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(0, 0.95);
    g.lineTo(0, -0.2);
    g.stroke();
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + ((i - 4) / 4) * 1.2;
      g.beginPath();
      g.moveTo(0, -0.2);
      g.lineTo(Math.cos(a) * 0.8, -0.2 + Math.sin(a) * 0.75);
      g.stroke();
      g.beginPath();
      g.arc(Math.cos(a) * 0.82, -0.2 + Math.sin(a) * 0.77, 0.07, 0, 7);
      g.fill();
    }
  },
  tree(g) {
    g.fillRect(-0.1, 0.2, 0.2, 0.75);
    for (const [x, y, r] of [[0, -0.45, 0.5], [-0.42, -0.05, 0.4], [0.42, -0.05, 0.4], [0, 0.05, 0.38]]) {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
  },
  feather(g) {
    g.save();
    g.rotate(0.5);
    g.beginPath();
    g.moveTo(0, -0.98);
    g.bezierCurveTo(0.45, -0.5, 0.4, 0.4, 0, 0.75);
    g.bezierCurveTo(-0.4, 0.4, -0.45, -0.5, 0, -0.98);
    g.fill();
    g.lineWidth = 0.06;
    g.beginPath();
    g.moveTo(0, -0.7);
    g.lineTo(0, 1.0);
    g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 0.04;
    g.beginPath();
    g.moveTo(0, -0.7);
    g.lineTo(0, 0.7);
    for (let y = -0.5; y < 0.6; y += 0.2) {
      g.moveTo(0, y);
      g.lineTo(0.35, y - 0.15);
      g.moveTo(0, y);
      g.lineTo(-0.35, y - 0.15);
    }
    g.stroke();
    g.globalCompositeOperation = 'source-over';
    g.restore();
  },
  serpent(g) {
    g.lineWidth = 0.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-0.95, 0.5);
    g.bezierCurveTo(-0.6, -0.1, -0.3, 0.9, 0.05, 0.3);
    g.bezierCurveTo(0.3, -0.2, 0.5, 0.6, 0.65, -0.2);
    g.lineTo(0.62, -0.6);
    g.stroke();
    g.beginPath();
    g.ellipse(0.72, -0.7, 0.22, 0.14, -0.3, 0, 7);
    g.fill();
    g.lineWidth = 0.08;
    g.beginPath();
    g.moveTo(-1, 0.85);
    g.quadraticCurveTo(-0.5, 0.7, 0, 0.85);
    g.quadraticCurveTo(0.5, 1.0, 1, 0.85);
    g.stroke();
    g.lineCap = 'butt';
  },
  claw(g) {
    for (const x of [-0.5, 0, 0.5]) {
      g.beginPath();
      g.moveTo(x - 0.15, 0.9);
      g.quadraticCurveTo(x - 0.2, -0.3, x + 0.25, -0.95);
      g.quadraticCurveTo(x + 0.05, -0.2, x + 0.17, 0.9);
      g.fill();
    }
  },
  key(g) {
    g.lineWidth = 0.15;
    g.beginPath();
    g.arc(-0.5, 0, 0.35, 0, 7);
    g.stroke();
    g.fillRect(-0.15, -0.08, 1.05, 0.16);
    g.fillRect(0.55, 0.05, 0.12, 0.3);
    g.fillRect(0.78, 0.05, 0.12, 0.22);
  },
  prism(g) {
    g.beginPath();
    g.moveTo(0, -0.7);
    g.lineTo(0.55, 0.45);
    g.lineTo(-0.55, 0.45);
    g.closePath();
    g.fill();
    g.lineWidth = 0.06;
    g.beginPath();
    g.moveTo(-1, 0.0);
    g.lineTo(-0.25, -0.05);
    g.stroke();
    for (const [dy, a] of [[-0.05, 1], [0.05, 0.75], [0.15, 0.5]]) {
      g.globalAlpha = a;
      g.beginPath();
      g.moveTo(0.3, -0.05 + dy);
      g.lineTo(1, 0.2 + dy * 3);
      g.stroke();
    }
    g.globalAlpha = 1;
  },
  wave(g) {
    g.lineWidth = 0.12;
    for (const y of [-0.45, 0, 0.45]) {
      g.beginPath();
      for (let i = 0; i <= 40; i++) {
        const x = -0.95 + (i / 40) * 1.9;
        const yy = y + Math.sin((i / 40) * Math.PI * 3) * 0.17;
        if (i) g.lineTo(x, yy);
        else g.moveTo(x, yy);
      }
      g.stroke();
    }
  },
  apple(g) {
    g.beginPath();
    g.arc(-0.25, 0.2, 0.55, 0, 7);
    g.arc(0.25, 0.2, 0.55, 0, 7);
    g.fill();
    g.fillRect(-0.04, -0.6, 0.08, 0.35);
    g.beginPath();
    g.ellipse(0.25, -0.55, 0.25, 0.1, -0.5, 0, 7);
    g.fill();
  },
  skull(g) {
    g.beginPath();
    g.arc(0, -0.15, 0.7, Math.PI * 0.85, Math.PI * 0.15);
    g.lineTo(0.42, 0.75);
    g.lineTo(-0.42, 0.75);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    for (const x of [-0.28, 0.28]) {
      g.beginPath();
      g.arc(x, -0.05, 0.18, 0, 7);
      g.fill();
    }
    g.beginPath();
    g.moveTo(0, 0.18);
    g.lineTo(0.09, 0.36);
    g.lineTo(-0.09, 0.36);
    g.fill();
    g.lineWidth = 0.05;
    for (const x of [-0.2, 0, 0.2]) {
      g.beginPath();
      g.moveTo(x, 0.55);
      g.lineTo(x, 0.75);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
  },
  hand(g) {
    g.beginPath();
    g.ellipse(0, 0.35, 0.48, 0.5, 0, 0, 7);
    g.fill();
    for (const [x, len] of [[-0.36, 0.55], [-0.12, 0.75], [0.12, 0.8], [0.35, 0.65]]) g.fillRect(x - 0.09, 0.1 - len, 0.18, len);
    g.save();
    g.translate(-0.45, 0.3);
    g.rotate(-0.8);
    g.fillRect(-0.09, -0.5, 0.18, 0.5);
    g.restore();
  },
  tooth(g) {
    g.beginPath();
    g.moveTo(-0.6, -0.5);
    g.quadraticCurveTo(-0.65, -0.9, -0.25, -0.85);
    g.quadraticCurveTo(0, -0.75, 0.25, -0.85);
    g.quadraticCurveTo(0.65, -0.9, 0.6, -0.5);
    g.quadraticCurveTo(0.55, 0.0, 0.4, 0.9);
    g.quadraticCurveTo(0.2, 0.95, 0.12, 0.3);
    g.quadraticCurveTo(0, 0.15, -0.12, 0.3);
    g.quadraticCurveTo(-0.2, 0.95, -0.4, 0.9);
    g.quadraticCurveTo(-0.55, 0.0, -0.6, -0.5);
    g.fill();
  },
  eye(g) {
    g.beginPath();
    g.moveTo(-0.98, 0);
    g.quadraticCurveTo(0, -0.85, 0.98, 0);
    g.quadraticCurveTo(0, 0.85, -0.98, 0);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(0, 0, 0.36, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.beginPath();
    g.arc(0, 0, 0.18, 0, 7);
    g.fill();
  },
  pendulum(g) {
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-0.6, -0.95);
    g.lineTo(0.6, -0.95);
    g.moveTo(0, -0.95);
    g.lineTo(0.35, 0.45);
    g.stroke();
    g.beginPath();
    g.arc(0.4, 0.6, 0.27, 0, 7);
    g.fill();
    g.lineWidth = 0.05;
    g.setLineDash([0.08, 0.08]);
    g.beginPath();
    g.arc(0, -0.95, 1.5, Math.PI / 2 - 0.5, Math.PI / 2 + 0.5);
    g.stroke();
    g.setLineDash([]);
  },
  rings(g) {
    g.lineWidth = 0.09;
    for (const r of [0.15, 0.38, 0.6, 0.85]) {
      g.beginPath();
      g.arc(0, 0, r, 0, 7);
      g.stroke();
    }
  },
  mountain(g) {
    g.beginPath();
    g.moveTo(-1, 0.85);
    g.lineTo(-0.3, -0.55);
    g.lineTo(-0.05, -0.2);
    g.lineTo(0.25, -0.8);
    g.lineTo(1, 0.85);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.moveTo(0.25, -0.8);
    g.lineTo(0.43, -0.42);
    g.lineTo(0.3, -0.48);
    g.lineTo(0.18, -0.38);
    g.lineTo(0.08, -0.47);
    g.closePath();
    g.fill();
    g.globalCompositeOperation = 'source-over';
  },
  shell(g) {
    g.lineWidth = 0.1;
    g.beginPath();
    for (let i = 0; i <= 160; i++) {
      const a = i * 0.11;
      const r = 0.9 * Math.exp(-a * 0.13);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    for (let i = 0; i < 14; i++) {
      const a = i * 0.9;
      const r = 0.9 * Math.exp(-a * 0.13);
      const r2 = 0.9 * Math.exp(-(a + Math.PI * 2) * 0.13);
      g.beginPath();
      g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      g.stroke();
    }
  },
  lantern(g) {
    g.fillRect(-0.4, -0.75, 0.8, 0.14);
    g.fillRect(-0.45, 0.72, 0.9, 0.16);
    g.lineWidth = 0.08;
    g.strokeRect(-0.35, -0.6, 0.7, 1.32);
    g.beginPath();
    g.arc(0, -0.85, 0.18, Math.PI, 0);
    g.stroke();
    g.beginPath();
    g.moveTo(0, -0.25);
    g.quadraticCurveTo(0.2, 0.15, 0, 0.4);
    g.quadraticCurveTo(-0.2, 0.15, 0, -0.25);
    g.fill();
  },
  cloud(g) {
    for (const [x, y, r] of [[-0.45, 0.15, 0.38], [0, -0.15, 0.5], [0.45, 0.1, 0.4], [0, 0.25, 0.35]]) {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
    g.lineWidth = 0.08;
    for (const x of [-0.4, 0, 0.4]) {
      g.beginPath();
      g.moveTo(x, 0.7);
      g.lineTo(x - 0.12, 0.95);
      g.stroke();
    }
  },
  jar(g) {
    g.fillRect(-0.45, -0.85, 0.9, 0.22);
    g.beginPath();
    g.moveTo(-0.5, -0.55);
    g.lineTo(0.5, -0.55);
    g.quadraticCurveTo(0.7, -0.4, 0.65, 0.2);
    g.lineTo(0.6, 0.8);
    g.quadraticCurveTo(0.55, 0.95, 0.4, 0.95);
    g.lineTo(-0.4, 0.95);
    g.quadraticCurveTo(-0.55, 0.95, -0.6, 0.8);
    g.lineTo(-0.65, 0.2);
    g.quadraticCurveTo(-0.7, -0.4, -0.5, -0.55);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.fillRect(-0.4, -0.05, 0.8, 0.42);
    g.globalCompositeOperation = 'source-over';
  },
  yarn(g) {
    g.beginPath();
    g.arc(0, 0.1, 0.72, 0, 7);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.lineWidth = 0.06;
    for (const a of [-0.6, -0.2, 0.2, 0.6]) {
      g.beginPath();
      g.ellipse(0, 0.1, 0.72, 0.3, a + 0.8, 0, 7);
      g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(-0.95, -0.7);
    g.lineTo(0.5, 0.55);
    g.moveTo(-0.7, -0.95);
    g.lineTo(0.6, 0.4);
    g.stroke();
  },
};

function heart(g, s) {
  g.beginPath();
  g.moveTo(0, 0.85 * s);
  g.bezierCurveTo(-1.1 * s, 0.05 * s, -0.7 * s, -0.95 * s, 0, -0.42 * s);
  g.bezierCurveTo(0.7 * s, -0.95 * s, 1.1 * s, 0.05 * s, 0, 0.85 * s);
  g.fill();
}

function bolt(g, s, ox = 0, oy = 0) {
  g.beginPath();
  const P = [[0.15, -1], [-0.5, 0.1], [-0.05, 0.1], [-0.2, 1], [0.5, -0.15], [0.05, -0.15], [0.3, -1]];
  P.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](ox + x * s, oy + y * s));
  g.closePath();
  g.fill();
}

export function drawIcon(g, name, cx, cy, r, color) {
  const fn = ICONS[name];
  if (!fn) return;
  g.save();
  g.translate(cx, cy);
  g.scale(r, r);
  g.fillStyle = color;
  g.strokeStyle = color;
  fn(g);
  g.restore();
}

// ---- Text -----------------------------------------------------------------------

// Wraps text into at most maxLines lines no wider than maxW, shrinking the
// font until it fits. Returns { lines, size }.
export function fitText(g, text, maxW, size, maxLines, font = (s) => `700 ${s}px ${SERIF}`, minSize = 6) {
  const words = text.split(' ');
  for (let s = size; s >= minSize; s -= Math.max(1, s * 0.06)) {
    g.font = font(s);
    const lines = [];
    let cur = '';
    let ok = true;
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (g.measureText(t).width <= maxW) cur = t;
      else {
        if (!cur) {
          ok = false;
          break;
        }
        lines.push(cur);
        cur = w;
        if (g.measureText(cur).width > maxW) {
          ok = false;
          break;
        }
      }
    }
    if (cur) lines.push(cur);
    if (ok && lines.length <= maxLines) return { lines, size: s };
  }
  g.font = font(minSize);
  return { lines: [text], size: minSize };
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// Cheap paper/cloth grain so covers aren't flat colour.
function grain(g, x, y, w, h, seed, amount = 0.06) {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const n = Math.round((w * h) / 90);
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${amount})` : `rgba(255,255,255,${amount * 0.7})`;
    g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * (w / 90), 1 + rnd() * (w / 120));
  }
}

// ---- Covers ------------------------------------------------------------------------

// Front cover of book b, into the rectangle (x, y, w, h) of g.
export function paintCover(g, b, x, y, w, h) {
  const book = BOOKS[b];
  const s = SERIES[book.series];
  const L = s.look;
  const field = FIELDS[s.fieldIdx];
  const u = w / 100; // design units: a cover is 100 wide
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = L.bg;
  g.fillRect(x, y, w, h);
  grain(g, x, y, w, h, b * 7919 + 13, 0.05);
  // Worn darker edges, and the hinge by the spine (left).
  const edge = g.createLinearGradient(x, 0, x + w, 0);
  edge.addColorStop(0, 'rgba(0,0,0,0.35)');
  edge.addColorStop(0.07, 'rgba(0,0,0,0.0)');
  edge.addColorStop(0.92, 'rgba(0,0,0,0.0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = edge;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x + 5 * u, y, 1.2 * u, h);

  const ink = L.ink;
  const cx = x + w / 2 + 2.5 * u;
  const tw = w - 24 * u;
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  let titleTop = y + 12 * u;
  if (L.design === 'frame') {
    g.lineWidth = 1.6 * u;
    g.strokeRect(x + 9 * u, y + 6 * u, w - 14 * u, h - 12 * u);
    g.lineWidth = 0.7 * u;
    g.strokeRect(x + 11.5 * u, y + 8.5 * u, w - 19 * u, h - 17 * u);
    titleTop = y + 15 * u;
  } else if (L.design === 'band') {
    g.fillStyle = ink;
    g.globalAlpha = 0.92;
    g.fillRect(x + 6.5 * u, y + 10 * u, w - 6.5 * u, 46 * u);
    g.globalAlpha = 1;
    g.fillStyle = ink;
    titleTop = y + 14 * u;
  } else if (L.design === 'corners') {
    g.lineWidth = 1.2 * u;
    g.strokeRect(x + 10 * u, y + 7 * u, w - 15 * u, h - 14 * u);
    for (const [px, py] of [[x + 10 * u, y + 7 * u], [x + w - 5 * u, y + 7 * u], [x + 10 * u, y + h - 7 * u], [x + w - 5 * u, y + h - 7 * u]]) {
      g.beginPath();
      g.arc(px, py, 4.5 * u, 0, 7);
      g.fill();
    }
    titleTop = y + 15 * u;
  } else {
    g.lineWidth = 0.6 * u;
    g.beginPath();
    g.moveTo(x + 14 * u, y + h - 19.5 * u);
    g.lineTo(x + w - 9 * u, y + h - 19.5 * u);
    g.stroke();
  }

  // Title.
  const band = L.design === 'band';
  let t = fitText(g, s.title.toUpperCase(), tw, 11.5 * u, 4, (sz) => `700 ${sz}px ${SERIF}`, 4 * u);
  for (let sz = t.size; band && t.lines.length * t.size * 1.12 > 42 * u && sz > 4 * u; sz *= 0.92) t = fitText(g, s.title.toUpperCase(), tw, sz, 4, (q) => `700 ${q}px ${SERIF}`, 4 * u);
  g.fillStyle = band ? L.bg : ink;
  g.font = `700 ${t.size}px ${SERIF}`;
  const lh = t.size * 1.12;
  const tBlock = t.lines.length * lh;
  const tTop = band ? y + 10 * u + (46 * u - tBlock) / 2 : titleTop;
  t.lines.forEach((ln, i) => g.fillText(ln, cx, tTop + lh * (i + 0.5)));
  const after = band ? y + 56 * u : tTop + tBlock;

  // Volume.
  g.fillStyle = ink;
  g.font = `600 ${6 * u}px ${SERIF}`;
  const volY = after + 7.5 * u;
  g.fillText(`—  VOLUME ${roman(book.vol)}  —`, cx, volY);

  // Picture: the field's emblem on easy series, the series' own motif otherwise.
  const pic = s.tier === 'easy' ? field.emblem : L.motif;
  const sub = fitText(g, book.sub, tw, 8.5 * u, 3, (sz) => `italic 400 ${sz}px ${SERIF}`, 4 * u);
  const subBlock = sub.lines.length * sub.size * 1.15;
  const authorY = y + h - 13.5 * u;
  const picTop = volY + 6 * u;
  const picBot = authorY - 10 * u - subBlock;
  if (pic && picBot - picTop > 18 * u) {
    const r = Math.min(27 * u, (picBot - picTop) / 2 - 1.5 * u);
    const cy = (picTop + picBot) / 2;
    if (L.design === 'frame' || L.design === 'corners') {
      // A stamped medallion: the motif in the cover colour on an inked disc.
      g.fillStyle = ink;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = L.bg;
      g.lineWidth = 1.2 * u;
      g.beginPath();
      g.arc(cx, cy, r - 2.2 * u, 0, Math.PI * 2);
      g.stroke();
      drawIcon(g, pic, cx, cy, r * 0.68, L.bg);
    } else drawIcon(g, pic, cx, cy, r, ink);
  }
  // Subtitle.
  g.fillStyle = ink;
  g.font = `italic 400 ${sub.size}px ${SERIF}`;
  sub.lines.forEach((ln, i) => g.fillText(ln, cx, picBot + 3 * u + sub.size * 1.15 * (i + 0.5)));
  // Author.
  const a = fitText(g, s.author, tw, 6 * u, 1, (sz) => `400 ${sz}px ${SERIF}`, 3 * u);
  g.font = `400 ${a.size}px ${SERIF}`;
  g.fillText(a.lines[0], cx, authorY);

  // Borrowed from the village library: the stamp, slightly crooked.
  if (field.overdue) {
    g.save();
    g.translate(x + w * 0.7, y + h * 0.58);
    g.rotate(-0.3);
    g.globalAlpha = 0.75;
    g.strokeStyle = '#5b2a7a';
    g.fillStyle = '#5b2a7a';
    g.lineWidth = 1.2 * u;
    g.strokeRect(-24 * u, -8 * u, 48 * u, 16 * u);
    g.font = `700 ${4.2 * u}px ${SERIF}`;
    g.fillText('LITTLE WENDING', 0, -3.2 * u);
    g.fillText('PUBLIC LIBRARY', 0, 3.2 * u);
    g.restore();
  }
  g.restore();
}

// Back cover strip and page edges (plain colours, for the atlas).
export function paintPlain(g, b, x, y, w, h) {
  const s = SERIES[BOOKS[b].series];
  g.fillStyle = shade(s.look.bg, 0.88);
  g.fillRect(x, y, w, h / 2);
  // Page edges (sampled across the book's thickness, x): foxed parchment with
  // fine page lines, darker toward both boards, and a few damp stains.
  const r = rng(b * 7919 + 13);
  for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / w;
    const edge = Math.min(1, Math.abs(u - 0.5) * 2) ** 3;
    const k = 0.95 + r() * 0.07 - edge * 0.4;
    g.fillStyle = `rgb(${Math.round(162 * k)},${Math.round(148 * k)},${Math.round(118 * k)})`;
    g.fillRect(x + i, y + h / 2, 1, h / 2);
  }
  for (let i = 0; i < 3; i++) {
    g.fillStyle = `rgba(80,60,36,${0.06 + r() * 0.08})`;
    g.fillRect(x, y + h / 2 + r() * (h / 2 - 30), w, 14 + r() * 24);
  }
}

// Spine of book b into (x, y, w, h), upright. The title runs top to bottom.
export function paintSpine(g, b, x, y, w, h) {
  const book = BOOKS[b];
  const s = SERIES[book.series];
  const L = s.look;
  const field = FIELDS[s.fieldIdx];
  const ink = L.ink;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = shade(L.bg, 0.92);
  g.fillRect(x, y, w, h);
  grain(g, x, y, w, h, b * 104729 + 7, 0.05);
  const round = g.createLinearGradient(x, 0, x + w, 0);
  round.addColorStop(0, 'rgba(0,0,0,0.3)');
  round.addColorStop(0.35, 'rgba(255,255,255,0.06)');
  round.addColorStop(0.65, 'rgba(255,255,255,0.0)');
  round.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = round;
  g.fillRect(x, y, w, h);
  const u = h / 100; // spine units: 100 tall
  g.fillStyle = ink;
  // Raised bands top and bottom.
  for (const by of [4, 8.5, 91.5, 87]) g.fillRect(x, y + by * u, w, 0.9 * u);
  // Volume number in a little box near the foot.
  const nb = Math.min(w * 0.8, 9 * u);
  g.lineWidth = Math.max(1, 0.5 * u);
  g.strokeStyle = ink;
  g.strokeRect(x + (w - nb) / 2, y + 74 * u, nb, 10.5 * u);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const vt = fitText(g, roman(book.vol), nb * 0.85, 7 * u, 1, (sz) => `700 ${sz}px ${SERIF}`, 2);
  g.font = `700 ${vt.size}px ${SERIF}`;
  g.fillText(roman(book.vol), x + w / 2, y + 79.5 * u);
  // Easy series carry the field emblem at the head, medium ones their own
  // cover motif (which may mislead), hard ones nothing.
  let top = 11 * u;
  const icon = s.tier === 'easy' || field.overdue ? field.emblem : s.tier === 'medium' ? L.motif : null;
  if (icon) {
    const r = Math.min(w * 0.33, 4.2 * u);
    drawIcon(g, icon, x + w / 2, y + 15 * u, r, ink);
    top = 21 * u;
  }
  // Title, rotated to read top to bottom.
  g.save();
  g.translate(x + w / 2, y + top);
  g.rotate(Math.PI / 2);
  const len = 72 * u - top;
  const lines = w / h > 0.16 ? 2 : 1;
  const tt = fitText(g, s.title, len, Math.min(w * 0.42, 7 * u), lines, (sz) => `700 ${sz}px ${SERIF}`, 2);
  g.font = `700 ${tt.size}px ${SERIF}`;
  g.textAlign = 'left';
  const lh = tt.size * 1.05;
  tt.lines.forEach((ln, i) => g.fillText(ln, 0, (i - (tt.lines.length - 1) / 2) * lh));
  g.restore();
  g.restore();
}

// ---- Bookcase plaques -------------------------------------------------------------------

// A brass plate: the field's pictogram and its name, hand-lettered.
export function paintPlaque(g, field, w, h) {
  const F = FIELDS[field];
  const brass = g.createLinearGradient(0, 0, 0, h);
  brass.addColorStop(0, '#f1d48a');
  brass.addColorStop(0.5, '#c99a43');
  brass.addColorStop(1, '#8f6526');
  g.fillStyle = brass;
  g.beginPath();
  g.roundRect(2, 2, w - 4, h - 4, h * 0.18);
  g.fill();
  g.strokeStyle = '#5a3c14';
  g.lineWidth = h * 0.04;
  g.beginPath();
  g.roundRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16, h * 0.12);
  g.stroke();
  for (const sx of [h * 0.17, w - h * 0.17]) {
    g.fillStyle = '#6b4a1a';
    g.beginPath();
    g.arc(sx, h / 2, h * 0.045, 0, 7);
    g.fill();
  }
  const ink = '#2a1c0c';
  drawIcon(g, F.emblem, h * 0.62, h / 2, h * 0.3, ink);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const name = F.overdue ? 'Please Return' : F.name;
  const t = fitText(g, name, w - h * 1.3, h * 0.5, 2, (sz) => `italic 700 ${sz}px ${SERIF}`, 6);
  g.font = `italic 700 ${t.size}px ${SERIF}`;
  const lh = t.size * 1.05;
  t.lines.forEach((ln, i) => g.fillText(ln, w / 2 + h * 0.32, h / 2 + (i - (t.lines.length - 1) / 2) * lh));
}
