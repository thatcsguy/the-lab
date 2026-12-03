# The Lab: plan for 300 puzzle stations (Decanting Rack, Patch Panel, Shard Table)

Based on the repo at `/home/user/the-lab` (commit af0e1fb) and `/mnt/project-files/puzzle-prototypes/puzzle-bench.html`. I did not read `controls.js` or `avatar.js` in full, so check the two hooks I ask for there (`controls.enabled`, `motion.working`) against the real code.

## 0. Decisions in one screen

- **Puzzle logic** is pure and shared in `shared/puzzles/<type>.js`. The server is authoritative, and the client never generates puzzles: it receives `def` + `view` on claim.
- **One player per station.** Everyone gets a coarse progress step (0..10) and the occupant id per station. Only the occupant gets the puzzle state.
- **Layout** is a declarative list of zones with generators in `shared/layout/lab.js`, expanded deterministically by `shared/layout/build.js` into furniture, stations and colliders.
- **Zoomed-in UI** is a DOM/SVG overlay panel over a camera dolly-in. The prototypes are already SVG, so the port is cheap and crisp.
- **Rendering** is instanced: about 20 draw calls for all 300 stations, with no per-station lights.
- **Generation is lazy** (first claim, plus a background warm-up), so boot is instant.

## 1. Code structure

```
shared/
  rng.js                  mulberry32 RNG (copy RNG() from the prototype) + hashSeed(str) (FNV-1a)
  puzzles/index.js        export const PUZZLES = { decant, patch, shard }
  puzzles/decant.js | patch.js | shard.js
  layout/lab.js           the DATA file people edit
  layout/build.js         buildLayout(LAYOUT) -> { room, spawn, furniture, stations, colliders, hash }
  lab-layout.js           keeps MOVE/NET/helpers; re-exports ROOM, SPAWN, FURNITURE, STATIONS, colliders() from the built layout
  protocol.js             add the new messages to the doc header
server/
  stations.js             StationManager: lazy generate, claim/release/move/restart, coalesced broadcast, snapshot, dev commands
  events.js               registers the puz.* and dev.* handlers (thin, delegate to StationManager)
  game.js                 welcome payload, release on disconnect/walk-away, flush station updates on the snap tick
public/js/
  stations.js             instanced station rendering + setStation(idx, step, occ)
  puzzle-ui.js            overlay panel shell, open/close, restart, celebration, camera mode
  puzzles/index.js        export const PUZZLE_UI = { decant, patch, shard }
  puzzles/decant.js | patch.js | shard.js
  hud.js                  cleanliness pill
  dev.js                  URL flags + window.lab.dev
```

**Shared module interface** (default export of each `shared/puzzles/<type>.js`):

```js
{ type, name, tiers: [{ id, weight, ...cfg }],
  generate(seed, tierIdx) -> { def, state, solution },  // def is immutable JSON; solution is server-only
  applyMove(def, state, move) -> boolean,               // validates, mutates state, false = rejected
  restart(def, state),                                  // mutate back to initial
  isSolved(def, state), progress(def, state) -> 0..1,
  view(def, state) -> JSON for the occupant,
  devSolve(def, state, solution, fraction) }            // dev: push towards solved
```

**Client module interface** (`public/js/puzzles/<type>.js`):

```js
{ mount(el, { def, view, send(move), info(text) }) -> { update(view), destroy() },
  prop: { base(), mess: [g1, g2, g3], clean() } }       // merged BufferGeometries with vertex colours
```

Adding puzzle #4 is then one shared file, one client file, two registry lines and a zone in `lab.js`.

## 2. Layout data

**Room:** one AABB, `x: -42..42, z: -24..24` (84 x 48 m), height 5. The server's bounds check stays as it is. Interior partitions are furniture of type `wall` (h = 5, colliders).

```js
export const LAYOUT = {
  seed: 'lab-v1', room: {...}, spawn: { x: 0, z: 17 },
  walls: [ { x: -14, z0: -24, z1: 24, doors: [-14, 4, 18], doorW: 4 },
           { x: 14, ...same },
           { z: 7, x0: -14, x1: 14, doors: [-8, 8], doorW: 5 } ],
  zones: [
    { id: 'dec', name: 'Wet Lab', puzzle: 'decant', color: '#2ec4b6',
      rect: { x0: -42, x1: -14, z0: -24, z1: 24 }, count: 100,
      gen: { kind: 'islands', cols: 4, rows: 7, pitchX: 6.5, pitchZ: 6,
             origin: [-37.5, -18], perIsland: 4, skip: [[1, 3], [2, 0], [3, 6]], jitter: 0.35 },
      tiers: [30, 25, 20, 25], tierOrder: 'nearSpawnEasy',
      clutter: { density: 0.5, kinds: ['barrel', 'bucket', 'puddle', 'crate'] } },
    { id: 'pat', name: 'Switch Room', puzzle: 'patch', color: '#ff9f43', rect: {...east...}, count: 100,
      gen: [ { kind: 'banks', cols: [18.5, 24.5, 30.5, 36.5], rows: [-13, 1], perSide: 5 },   // 80
             { kind: 'wallRow', wall: 'east', z0: -20, z1: 20, n: 20 } ],                      // 20
      tiers: [35, 40, 25], clutter: { kinds: ['spool', 'cableHeap', 'crate'] } },
    { id: 'shd', name: 'Glassworks', puzzle: 'shard', color: '#b388ff',
      rect: { x0: -14, x1: 14, z0: -24, z1: 7 }, count: 100,
      gen: { kind: 'pods', cols: 5, rows: 5, pitchX: 5.4, pitchZ: 5.8, origin: [-10.8, -20.5], perPod: 4, jitter: 0.3 },
      tiers: [35, 30, 35], clutter: { kinds: ['glassBin', 'crate', 'broom'] } },
    { id: 'hub', name: 'Break Room', rect: { x0: -14, x1: 14, z0: 7, z1: 24 } },
  ],
  props: [ /* hand-placed: pedestal + alarm button at (3, 14), coil, tank, shelves along hub walls, progress board */ ],
};
```

**Generators** in `build.js` are each `(zone, gen, rng) -> { furniture[], stations[] }`. They exist to give the three wings different silhouettes:

- **`islands`** (Wet Lab): bench islands 3.6 x 1.8 x 0.95 m, long axis on X. Each holds 4 racks, two per long side, facing +z or -z. 28 slots minus 3 skips gives 25 islands, so 100 stations. Skipped slots get a feature prop (vat or sink). Row aisles are 4.2 m.
- **`banks`** (Switch Room): upright cabinets 1.0 x 0.6 x 2.1 m, back to back, 5 per side along Z. Each bank is 10 stations and reads as a server-hall aisle. `wallRow` mounts the remaining panels on the east wall.
- **`pods`** (Glassworks): 4 light tables (1.4 x 1.0 x 0.9 m) in a pinwheel around a glass bin, each rotated 90 degrees from the last.

Rotation is quarter turns only (`rot` 0..3), so colliders stay AABBs. Position jitter comes from the zone RNG. If a generator yields a different number of stations than `count`, `build.js` throws with a clear message, which the layout test catches.

**Station record:** `{ idx, id: 'dec-017', type, tier, seed: hashSeed(LAYOUT.seed + id), x, z, rot, h, stand: { x, z, yaw }, zone }`.

- `idx` is the position in `STATIONS` (zones in order) and is what goes on the wire.
- `id` is `<zone>-<n>`, and persistence keys on it.
- `stand` is 0.75 m in front of the station.
- **Tiers:** with `nearSpawnEasy`, sort the zone's stations by `dist(spawn) + rng * 8` and hand out tiers in order per the `tiers` counts. Otherwise use a seeded shuffle.
- `hash` is FNV of `JSON.stringify(stations)`. It goes in `welcome`, and the client reloads on mismatch.

**Colliders:** one per furniture item (islands, banks, tables, walls, solid clutter). That is about 250 boxes, and the existing linear `hitsCollider` copes with that.

**Camera collision:** replace the mesh raycast for furniture with an analytic ray-vs-AABB slab test over `colliders()` (skip boxes with h < 1.2). Keep the mesh raycast for the floor, walls and ceiling only.

## 3. Networking

**Why one occupant.** Moves on these puzzles are not commutative, hidden layers are per-station knowledge, and exclusivity makes validation trivial. Friends can still stand beside you. 300 stations for a handful of players means no contention.

**Client to server** (existing `event` envelope, existing 10/s token bucket):

| kind | data | server checks |
| --- | --- | --- |
| `puz.claim` | `{ s }` | station exists, not solved, no occupant, player has no station, `dist(player, stand) <= 2.75` |
| `puz.move` | `{ m }` | `player.station === s`; `applyMove` validates shape and legality |
| `puz.restart` | `{}` | is occupant |
| `puz.release` | `{}` | is occupant |

**Server to client:**

- **`puz` (occupant only):** `{ t: 'puz', s, def?, view, step, solved, err? }`. `def` is sent only on claim. Every move or restart gets a reply with a fresh `view`. Decant and patch are not optimistic; shard is local-first.
- **Claim refused:** `{ t: 'puz', s, err: 'busy' | 'far' | 'solved' }`.
- **`st` (everyone):** `{ t: 'st', u: [[idx, step, occId], ...] }`. `StationManager.touch(idx)` adds to a dirty set that is flushed on the 15 Hz snapshot tick. Only changes to the quantised step or the occupant are sent.
- **Solve event:** `{ t: 'event', kind: 'puz.solved', by, data: { s } }`.
- **`welcome`** gains `stations: { hash, steps: [300 ints], occ: [[idx, playerId]] }`, about 1 KB. Layout is never sent; both sides import it.

**Step** is `solved ? 10 : min(9, floor(progress * 10))`, so 10 is reserved for solved.

**Release** happens on:

- an explicit `puz.release`;
- solve (the server clears the occupant immediately);
- disconnect;
- walking away (`onState`: more than 3.5 m from `stand`);
- 5 minutes without a move (send `puz` with `err: 'idle'`).

Puzzle state persists across release, so anyone can continue it later.

**Walking to the station.** The server rejects jumps over about 1 m, so on F the client auto-walks `me` to `stand` at `MOVE.run` (under 0.5 s) and turns to `stand.yaw`. Do not snap.

**Seeing others work.** The client keeps `occBy: Map<playerId, idx>` from `st`. Pass `working: true` in the motion object for those avatars, and add a small arms-forward fiddle loop in `avatar.js`.

## 4. Station visuals and rendering

**Budget:** under 120 draw calls and under 350k triangles in view, no shadows.

**Props** are built from boxes and cylinders, merged per type with `mergeGeometries` (`three/addons/utils/BufferGeometryUtils.js`), using vertex colours and one shared `MeshStandardMaterial({ vertexColors: true })`.

| | Base | Mess layers (3) | Clean layer |
| --- | --- | --- | --- |
| Decanting | Wooden rack with 6 chunky glass vials on the island top | Tipped vials, coloured puddles, drip stains, a toppled flask | Vials upright with single-colour fills in rainbow order |
| Patch Panel | Cabinet with a pegboard face | Spaghetti cables in loud colours hanging out, a loose heap at the foot, an open door | Short parallel cable arcs, door shut |
| Shard Table | Light table with a glowing top | Shards strewn on the top and floor, a cracked flask stub | One whole flask standing on the table |

**Instancing:**

- Per type: 1 base, 3 mess and 1 clean `InstancedMesh`. That is 15 calls.
- Mess layer k is hidden (zero-scale matrix) once `step >= 3 / 6 / 10`. Clean is shown at step 10.
- Mess instances get a seeded yaw and offset so no two stations look alike.

**Beacon** (readable from a distance) is shared across all types:

- A pole to 2.6 m with a lamp sphere (r = 0.16). One `InstancedMesh`, `MeshBasicMaterial`, `instanceColor` lerping red `#ff4d4d`, amber `#ffc93c`, green `#5be37a`.
- A progress tube on the pole: an instanced cylinder with scaleY = step / 10.
- An occupied halo: an instanced torus above the lamp, white-blue, zero-scale when free. Its pulse comes from one shared material uniform, not per-instance updates.
- That is 3 calls.

`stations.js` exposes `setStation(idx, step, occ)`, which writes matrices and colours and sets `needsUpdate`, and `pop(idx)`, a 0.4 s scale bounce on solve.

**Room dressing:**

- Clutter is instanced per kind (about 8 kinds).
- Floor grime is one instanced decal-quad mesh with a `CanvasTexture` blotch. About 400 quads are biased into aisles, and each zone's grime opacity scales with `1 - zoneSolved / 100`.
- Aisle floor stripes take the zone colour.
- Hanging zone signs are canvas-texture planes reading "WET LAB · 37/100", redrawn when the count changes.
- Ceiling light strips are unlit instanced boxes.

**Lighting and fog:**

- Hemisphere 1.5, one directional, and 6 `PointLight`s (two per wing, in the zone tint).
- `Fog(color, 28, 95)`, camera far 150.
- Lerp the fog and background colour and the hemisphere intensity from murky (`#0b0f0d`, 1.2) to clean (`#1a2a2e`, 1.9) by global cleanliness, so the lab visibly brightens.
- Replace `GridHelper` with a tiled canvas floor texture.

## 5. Zoomed-in UI

**Recommendation: a DOM/SVG overlay, not in-world 3D.** It reuses the prototype code, gives crisp chunky vector art and trivial mouse handling, and never leaks puzzle details to other clients.

**Flow:**

1. Within 2 m of a `stand` (nearest unsolved station), the prompt shows "F · Decanting Rack #017 · tricky". For a busy station it shows "Igor is working here".
2. F sends `puz.claim`.
3. On the `puz` reply:
   - set `controls.enabled = false` (add the flag: `update()` ignores movement and mouse-look, but the Esc and F keys still pass through);
   - auto-walk to `stand`;
   - tween the camera over 0.45 s (ease-out cubic) to an over-shoulder close-up: position is `stand` + 0.9 m back + 2.0 m up, looking at the station top;
   - fade in the panel.
4. Exit is Esc, F or the X button. It sends `puz.release`, reverses the tween and re-enables controls. The 3D station needs nothing special, because it is driven by the same `st` updates.

**Look:**

- **Panel:** centred, `min(1100px, 92vw) x min(760px, 86vh)`, on a 35% dark backdrop so the scene stays visible. Fill `#f4efe2` ("work-order clipboard"), 4 px outline `#16211d`, radius 22 px, hard offset shadow `0 8px 0 #16211d55`.
- **Header:** a zone-colour tab with "WO-01 Decanting Rack · #017", tier pips, an info line (for example "3 crossings left"), a chunky Restart button (confirm on second click within 2 s) and a close button.
- **Play area:** SVG on a dark bench mat `#1b2a25`, radius 14 px.
- **Type:** `ui-rounded, "Nunito", "Trebuchet MS", system-ui`, weight 700. No web fonts.
- **Art:** 4-5 px strokes, flat fills with one highlight band, hit targets of at least 56 px, 120-180 ms transitions, hover lift.

**Solved:**

- In the panel: a green rotated "CLEAN!" stamp scales in and about 40 CSS confetti divs fall. The panel auto-closes after 1.6 s.
- In the world: the lamp turns green, the station does `pop(idx)`, and the solver's avatar plays `cheer` for everyone via `puz.solved`.

## 6. Puzzle specs

### Decanting Rack (`decant`)

- **Rules:** capacity 4. A pour moves the top run of one colour onto the same colour or into an empty vial, as much as fits. Solved when every vial is empty or holds 4 of one colour.
- **Tiers** (colours + empty vials, share of 100): 4+2 (30), 6+2 (25), 8+2 (20), 6+2 hidden (25).
- **Generation:** as in the prototype. Shuffle the units, run the DFS `solve` (limit 60k nodes, up to 30 reshuffles), and require the start to be unsolved. Keep the path as `solution`.
- **Data shape.** Every unit has an identity `u` (its index in the initial flat fill):
  - `def = { cap: 4, n, colors: [colour per unit], init: [[u...]...], hidden }`
  - `state = { vials: [[u...]], seen: [bool per unit] }`
- **Revealed stays revealed.** Initially `seen[u]` is true for the top unit of each vial. After every pour, mark the new top of every vial and all moved units. `restart` resets `vials` to `init` and keeps `seen`. There is no undo.
- **View:** `{ vials: [[colour or -1]] }`, with -1 for hidden-tier units not yet seen (drawn grey with "?"). Hidden colours never reach the client.
- **Move:** `{ a, b }`, validated with `canPour`. The client flow is click a vial (it lifts 14 px), click a target, send; then animate the pour from the diff when the reply arrives.
- **Progress:** `(pairs - pairs0) / (n * 3 - pairs0)` clamped to 0..1, where `pairs` counts adjacent same-colour units within vials.

### Patch Panel (`patch`), swap redesign

**Board:** 720 x 460 units. `N` holes at fixed positions, with `N` plugs sitting in them at all times. Cables join plug pairs. The player clicks two pegs to swap them.

**Tiers** (plugs, share of 100, minimum cycle distance): 8 (35, 3 swaps), 12 (40, 5 swaps), 16 (25, 7 swaps).

**Holes** are in general position, so a cable never runs through a third peg:

- Dart-throw points inside a 60/50 margin with minimum spacing 80.
- Reject a candidate if it lies within `clear = 20` of a segment between two existing holes, or if any existing hole lies within `clear` of a segment from the candidate to another hole.
- After 4000 failed darts, restart with `clear *= 0.85`.

**Cables:** the prototype's greedy planar graph on the holes. Take the shortest candidate edges first, with degree at most 4, no proper crossing, and stop at `round(1.5 * N)` edges. Regenerate if any plug has degree 0. Edges are stored between plug ids, and plug `i`'s home is hole `i`, so the identity permutation is planar. That guarantees solvability.

**Scramble:** `state.at[plug] = hole`. Draw random permutations until all of these hold:

1. `N - cycles(perm) >= minSwaps` for the tier.
2. `crossings >= N / 2`.
3. No sequence of 1 or 2 swaps reaches zero crossings. This is an exhaustive check over C(N,2) squared states, about 4M operations at N = 16.

Check 3 is why generation is lazy. Conditions 1 and 2 use distance to the identity; other planar arrangements may exist, and the brute-force check is the real floor: at least 3 swaps are always needed.

**Move:** `{ a, b }` are hole indices, integers, distinct and in range. Swap the plugs in them.

**Solved:** zero proper crossings, by the prototype's strict `cross`; edges that share a plug never count. Any planar permutation wins, not only the identity.

**Progress:** `1 - crossings / crossings0`, clamped.

**Visuals:**

- Dark pegboard with a dot lattice. Holes are sockets with a metal ring.
- Plugs are chunky 18 px caps, each carrying a small number.
- Cables are straight (so they match the crossing test exactly): 7 px round-capped with a 2 px dark outline. Clean cables are lime `#c8f06a`. Crossing cables are red `#ff6b5a` with a slow dash-march.
- Every intersection point gets a pulsing yellow spark burst (a star polygon). The intersection points are computed client-side.
- The selected peg lifts, with a white ring. On swap, the two plugs travel along opposite arcs over 180 ms and the cables follow.
- The info line reads "N crossings left".

### Shard Table (`shard`), kept as is

- **Tiers** (cuts, rotation, share of 100): 3x3 (35), 4x4 (30), 4x5 rotated (35).
- **Outlines must be plain polygons.** The prototype uses `Path2D.isPointInPath`, which Node does not have. Define the 3 silhouettes (flask, beaker, round-bottom) as point lists in the 200 x 260 box, with the curves as 16-24 segment polylines, and use an even-odd point-in-polygon test in JS.
- **Cutting:** the jittered-lattice quads from the prototype. Keep a piece if at least 3 of its 100 sample points fall inside the outline.
- **Data:**
  - `def = { outline: [[x, y]...], pieces: [{ poly, cx, cy }], rotated, scatter: [{ ox, oy }], rot0: [0..3] }`
  - `state = { placed: [bool], rot: [0..3] }`
- **Moves:**
  - `{ k: 'rot', i }`: rotated tier only, piece not placed; `rot[i] = (rot[i] + 1) % 4`.
  - `{ k: 'place', i }`: requires `!placed[i] && rot[i] === 0`.
- **Validation:** the server trusts the client's snap test (18-unit tolerance, as in the prototype). Loose positions are client-only and re-scatter from `def.scatter` on reopen. `restart` clears `placed` and restores `rot0`.
- **Progress:** placed / total.
- **Client:** the prototype's SVG, with a clipPath per piece and the outline as an SVG path built from the polygon. Drag to move; a click without drag rotates. A placed piece flashes and locks.

## 7. HUD, reset, persistence

**HUD** (`hud.js`): a top-centre pill reading "Lab cleanliness 12%" with a bar, where the value is the mean of `step / 10` over all stations. Three chips in the zone colours show "Decanting 14/100", "Patch 3/100" and "Shards 20/100" (solved counts). Everything is computed client-side from `steps`.

**Persistence:**

- `data/lab-state.json` holds `{ layoutSeed, stations: { [id]: { state, solved } } }`.
- Write it debounced 5 s after a change and on SIGINT/SIGTERM. Load at boot and ignore ids that no longer exist.
- `def` is regenerated from the seed. If `applyMove` or `progress` throws on a loaded state, drop that entry.
- `LAB_PERSIST=0` disables it (tests use this). `LAB_RESET=1` ignores the file at boot.
- Add `data/` to `.gitignore`.

**Dev commands** are enabled when `LAB_DEV !== '0'` and `NODE_ENV !== 'production'`:

- `dev.reset`
- `dev.solve { n, partial }`: seeded pick, fully solves n stations and partially advances `partial` more via `devSolve`.
- `dev.teleport { x, z, yaw }`: sets the server pose and replies `correct`.

## 8. Testing and screenshot hooks

**`test/puzzles.test.js`:**

- For each type and tier, over 25 seeds: `generate` is deterministic (deep-equal on two runs), not solved at start, and progress is 0.
- Decant: replaying `solution` through `applyMove` reaches `isSolved`. Illegal pours are rejected. `seen` survives `restart`. `view` never exposes an unseen colour.
- Patch: the identity has 0 crossings. The start has at least N/2 crossings. No single swap solves it. Bad indices are rejected.
- Shard: every piece polygon has samples inside the outline. Placing with `rot != 0` is rejected. Placing all pieces solves it.
- A time budget: generating all 300 takes under 10 s.

**`test/layout.test.js`:**

- 100 stations per type, with unique ids.
- Every `stand` is inside the room and not inside any collider.
- No two furniture colliders overlap.
- Spawn is free.
- The tier counts match.

**`test/server.test.js` additions:**

- Claim succeeds near and fails far.
- A second player gets `busy`.
- A move from a non-occupant is ignored.
- `st` is broadcast to the other client without puzzle state.
- Release on disconnect.
- Solve sets step 10 and locks the station.
- `welcome.stations.steps.length === 300`.

**Client dev hooks** (`dev.js`): `window.lab.dev = { goto(id), open(id), solve(n, partial), reset(), overview() }`, plus URL flags:

- `?station=dec-017`: teleport to that station.
- `&open=1`: auto-claim it.
- `?solve=120&partial=60`: mixed progress across the lab.
- `?cam=overview`: top-down ortho-like camera at y = 70, fog off, ceiling hidden.
- `?hud=0`: hide the HUD.

## 9. Build sequence

1. `shared/rng.js`, the three `shared/puzzles/*` modules and their tests. No UI.
2. Layout: `lab.js`, `build.js`, the layout test, resize the room, plain-box furniture and walls, analytic camera collision, fog and far plane. Check walking with `?cam=overview`.
3. Server: `StationManager`, the `puz.*` handlers, `welcome`, `st`, release rules and tests.
4. Client plumbing: prompt, claim, panel shell, camera tween, `controls.enabled`, and a debug JSON view of the puzzle.
5. The three puzzle UIs, ported from the prototype with the playtest changes.
6. Instanced station props, beacons, mess and clean layers, the working animation and the solve pop.
7. HUD, zone signs, grime and ambience lerp, clutter.
8. Persistence, dev commands, URL flags, README update.

## Risks

- **Patch Panel difficulty is the least proven part.** Swap-only at 16 plugs may be too hard, or just fiddly. Keep `tiers` as plain data so N and `minSwaps` can be retuned after a playtest.
- **Generation cost:** the decant DFS at 8 colours and the patch 2-swap check can take 50-300 ms each. Lazy generation plus a `setImmediate` warm-up queue keeps the event loop responsive; the test budget guards regressions.
- **Readability in the Switch Room:** 2.1 m cabinets hide beacons in neighbouring aisles. The 2.6 m poles and hanging signs are the mitigation; if that is not enough, lower the cabinets to 1.7 m in data.
- **Instanced updates:** always write through `setStation` and set `instanceMatrix.needsUpdate` once per frame, not once per message.
- **Layout churn against saved state:** saves key on station id, so reordering zones is safe. Changing a zone's generator renumbers its stations and shuffles their saved progress, which is acceptable in development (use `LAB_RESET=1`).
- **Stale clients after a layout edit:** the `hash` check in `welcome` forces a reload.

### Critical Files for Implementation
- /home/user/the-lab/shared/lab-layout.js
- /home/user/the-lab/server/game.js
- /home/user/the-lab/server/events.js
- /home/user/the-lab/public/js/main.js
- /home/user/the-lab/public/js/scene.js
- /mnt/project-files/puzzle-prototypes/puzzle-bench.html (reference for the ports, lines 120-248)