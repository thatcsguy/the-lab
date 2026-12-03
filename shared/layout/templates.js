// Cluster templates: small groups of 1 to 4 stations of one puzzle type on
// their own furniture, in local coordinates. The mess generator (mess.js)
// rotates and drops them around the room.
//
// Local frame: a station with ry = 0 faces +z (the player stands on the +z
// side). `back` is how far the cluster reaches behind the origin (-z), used to
// push one-sided clusters flush against a wall.
//
// Returns { furn: [{ type, x, z, w, d, h, ry, render }], stations: [{ x, z, ry, y, depth }],
//           decor: [{ kind, x, z }], back, oneSided }

const DEC = { y: 0.95, pitch: 1.8 };
const PAT = { w: 1.0, d: 0.6, h: 1.8 };
const SHD = { w: 1.4, d: 0.9, h: 0.9 };

function decBench(n, d = 0.9) {
  const w = n * DEC.pitch;
  return {
    furn: [{ type: 'bench', x: 0, z: 0, w, d, h: DEC.y, ry: 0 }],
    stations: [...Array(n)].map((_, k) => ({ x: (k - (n - 1) / 2) * DEC.pitch, z: 0, ry: 0, y: DEC.y, depth: d })),
    back: d / 2,
    oneSided: true,
  };
}

function patRow(n) {
  return {
    furn: [{ type: 'bank', x: 0, z: 0, w: n * PAT.w, d: PAT.d, h: PAT.h, ry: 0, render: false }],
    stations: [...Array(n)].map((_, k) => ({ x: (k - (n - 1) / 2) * PAT.w, z: 0, ry: 0, y: PAT.h, depth: PAT.d })),
    back: PAT.d / 2,
    oneSided: true,
  };
}

function patBackToBack(n) {
  const per = n / 2;
  const stations = [];
  for (const side of [1, -1]) {
    for (let k = 0; k < per; k++) {
      stations.push({ x: (k - (per - 1) / 2) * PAT.w * side, z: side * PAT.d / 2, ry: side > 0 ? 0 : Math.PI, y: PAT.h, depth: PAT.d });
    }
  }
  return {
    furn: [{ type: 'bank', x: 0, z: 0, w: per * PAT.w, d: PAT.d * 2, h: PAT.h, ry: 0, render: false }],
    stations,
    back: PAT.d,
    oneSided: false,
  };
}

function shdTable(x, z, ry) {
  const odd = Math.abs(Math.sin(ry)) > 0.5;
  return {
    furn: { type: 'lightTable', x, z, w: odd ? SHD.d : SHD.w, d: odd ? SHD.w : SHD.d, h: SHD.h, ry: 0, render: false },
    station: { x, z, ry, y: SHD.h, depth: SHD.d },
  };
}

function shdGroup(list, extra = {}) {
  const t = list.map(([x, z, ry]) => shdTable(x, z, ry));
  return { furn: t.map((a) => a.furn), stations: t.map((a) => a.station), ...extra };
}

export const TEMPLATES = {
  decanting: {
    1: [() => ({ furn: [{ type: 'cart', x: 0, z: 0, w: 1.4, d: 0.75, h: DEC.y, ry: 0 }], stations: [{ x: 0, z: 0, ry: 0, y: DEC.y, depth: 0.75 }], back: 0.375, oneSided: true })],
    2: [
      () => decBench(2),
      () => ({
        furn: [{ type: 'island', x: 0, z: 0, w: 1.9, d: 1.8, h: DEC.y, ry: 0 }],
        stations: [
          { x: 0, z: 0.45, ry: 0, y: DEC.y, depth: 0.9 },
          { x: 0, z: -0.45, ry: Math.PI, y: DEC.y, depth: 0.9 },
        ],
        back: 0.9,
        oneSided: false,
      }),
    ],
    3: [() => decBench(3)],
    4: [
      () => ({
        furn: [{ type: 'island', x: 0, z: 0, w: 3.6, d: 1.8, h: DEC.y, ry: 0 }],
        stations: [
          { x: -0.9, z: 0.45, ry: 0, y: DEC.y, depth: 0.9 },
          { x: 0.9, z: 0.45, ry: 0, y: DEC.y, depth: 0.9 },
          { x: 0.9, z: -0.45, ry: Math.PI, y: DEC.y, depth: 0.9 },
          { x: -0.9, z: -0.45, ry: Math.PI, y: DEC.y, depth: 0.9 },
        ],
        back: 0.9,
        oneSided: false,
      }),
      () => decBench(4),
    ],
  },
  patchpanel: {
    1: [() => patRow(1)],
    2: [() => patRow(2), () => patBackToBack(2)],
    3: [() => patRow(3)],
    4: [() => patRow(4), () => patBackToBack(4)],
  },
  shards: {
    1: [() => shdGroup([[0, 0, 0]], { back: SHD.d / 2, oneSided: true })],
    2: [
      () => shdGroup([[-0.75, 0, 0], [0.75, 0, 0]], { back: SHD.d / 2, oneSided: true }),
      () => shdGroup([[0, SHD.d / 2, 0], [0, -SHD.d / 2, Math.PI]], { back: SHD.d, oneSided: false }),
    ],
    3: [() => shdGroup([[-0.75, 0, 0], [0.75, 0, 0], [1.95, -0.3, Math.PI / 2]], { back: SHD.d / 2 + 0.25, oneSided: false })],
    4: [() => pinwheel()],
  },
};

// Four light tables in a pinwheel around a glass bin (the old Glassworks pod).
export function pinwheel() {
  const list = [];
  for (let k = 0; k < 4; k++) {
    const lx = 0.5;
    const lz = -(SHD.d / 2 + 0.75);
    const a = -(k * Math.PI) / 2;
    list.push([lx * Math.cos(a) + lz * Math.sin(a), -lx * Math.sin(a) + lz * Math.cos(a), Math.PI - (k * Math.PI) / 2]);
  }
  const g = shdGroup(list, { back: 1.7, oneSided: false });
  g.furn.push({ type: 'bin', x: 0, z: 0, w: 0.6, d: 0.6, h: 1.0, ry: 0, render: false });
  g.decor = [{ kind: 'glassBin', x: 0, z: 0 }];
  return g;
}

// How far in front of a station's centre the player stands.
export const STAND_GAP = 0.7;
export function standFor(x, z, ry, depth) {
  const k = depth / 2 + STAND_GAP;
  return { x: x + Math.sin(ry) * k, z: z + Math.cos(ry) * k, yaw: ry };
}

// Wall-mounted fuse boxes (shared/puzzles/fusebox.js). Sizes of the cabinet
// body in metres; `y0` is the bottom edge, the station's `y` is its centre.
// The back of the box stands `standoff` off the wall on brackets (clear of the
// outer walls' wainscot).
export const FUSE = {
  normal: { w: 0.62, h: 0.8, d: 0.16, y0: 1.05 },
  big: { w: 0.95, h: 1.1, d: 0.26, y0: 0.92 },
  standoff: 0.12,
  lampY: { normal: 2.17, big: 2.26 }, // the caged wall lamp above the box
};
export const fuseDims = (tier) => (tier === 'chaotic' ? FUSE.big : FUSE.normal);
