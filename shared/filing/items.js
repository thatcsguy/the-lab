// The Doctor's Filing System: what a piece of glassware can look like.
// Every attribute is something you can see from a few metres away.
//
// An item is [shape, size, stopper, necks, liquid, livery], all small ints.
//   shape    0 round flask, 1 conical flask, 2 square bottle, 3 tall tube
//   size     0 small, 1 medium, 2 large
//   stopper  colour index (COLORS)
//   necks    0..2  (one, two or three necks, each with its own stopper)
//   liquid   colour index (COLORS)
//   livery   which cabinet's catalogue tag it carries (LIVERIES)

export const ATTRS = ['shape', 'size', 'stopper', 'necks', 'liquid'];
export const A = { shape: 0, size: 1, stopper: 2, necks: 3, liquid: 4, livery: 5 };
export const VALUES = { shape: 4, size: 3, stopper: 6, necks: 3, liquid: 6 };

export const SHAPES = ['round', 'conical', 'square', 'tube'];
export const SIZE_SCALE = [0.72, 1.0, 1.38];
// Apothecary tones (oxblood, cobalt, tincture yellow, bile green, laudanum
// violet, rust orange): muted, but still six colours you can tell apart.
export const COLORS = ['#b03a30', '#3d6db0', '#d8b23a', '#5f9a3e', '#8a52a8', '#cc6e2a'];

// Catalogue tags: a glyph on a coloured card. Cabinet i wears LIVERIES[i] as
// its crest, and every item that belongs in it carries the same tag.
export const GLYPHS = ['circle', 'triangle', 'square', 'diamond', 'star', 'crescent', 'cross'];
export const CARDS = [
  { bg: '#d6cbb0', ink: '#1e1a14' }, // bone enamel
  { bg: '#8e3229', ink: '#e8dcc0' }, // oxblood
  { bg: '#2f4c78', ink: '#e8dcc0' }, // indigo
  { bg: '#1f2220', ink: '#c9a04a' }, // black and brass
];
export const LIVERIES = [
  [4, 3], [0, 0], [1, 1], [2, 2], [3, 0], [5, 2], [6, 1], [0, 3], [1, 0], [2, 1], [3, 2], [5, 3], [6, 0],
].map(([glyph, card]) => ({ glyph, card }));

// Draws a livery (card + glyph) into a 2D canvas context, filling w x h.
export function paintLivery(g, livery, w, h, border = true) {
  const L = LIVERIES[livery];
  const card = CARDS[L.card];
  g.fillStyle = card.bg;
  g.fillRect(0, 0, w, h);
  if (border) {
    g.strokeStyle = card.ink;
    g.lineWidth = Math.max(2, w * 0.05);
    g.strokeRect(w * 0.06, h * 0.06, w * 0.88, h * 0.88);
  }
  g.fillStyle = card.ink;
  g.strokeStyle = card.ink;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.3;
  g.beginPath();
  switch (GLYPHS[L.glyph]) {
    case 'circle':
      g.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    case 'triangle':
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r * 1.05, cy + r * 0.8);
      g.lineTo(cx - r * 1.05, cy + r * 0.8);
      break;
    case 'square':
      g.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
      break;
    case 'diamond':
      g.moveTo(cx, cy - r * 1.15);
      g.lineTo(cx + r * 0.85, cy);
      g.lineTo(cx, cy + r * 1.15);
      g.lineTo(cx - r * 0.85, cy);
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r * 1.1;
        g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      break;
    case 'crescent':
      g.arc(cx, cy, r, Math.PI * 0.3, Math.PI * 1.7, false);
      g.arc(cx + r * 0.55, cy, r * 0.8, Math.PI * 1.6, Math.PI * 0.4, true);
      break;
    case 'cross':
      g.rect(cx - r * 0.32, cy - r, r * 0.64, r * 2);
      g.rect(cx - r, cy - r * 0.32, r * 2, r * 0.64);
      break;
  }
  g.closePath();
  g.fill();
}
