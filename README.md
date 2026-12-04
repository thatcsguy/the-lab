# The Lab

A multiplayer browser game about being the cleaning crew for a mad scientist's lab.

The lab is one 92 x 52 m room and it is a genuine mess. 100 each of three puzzle stations,
the **Decanting Rack**, the **Patch Panel** and the **Shard Table**, stand in small clusters of
one to four on whatever furniture was handy (benches, carts, islands, cabinet rows, light tables),
mixed in with each other, partition baffles, overloaded shelving, junk piles, barrels, crates and
litter. The break room is a calmer corner with the scoreboard and the staff notice.
Walk up to a station, press <kbd>F</kbd> and the camera moves in to your own eyes at the bench:
you work the real 3D objects with the mouse (lift and pour vials, pull and swap plugs, drag shards
on the light table). There are no panels, counters or hint text. Other players see you working
there and the station's progress lamp, but not the puzzle itself. Solved stations come clean,
the litter around them disappears, and the whole lab brightens as it gets cleaner.

**Fuse boxes** hang on the walls all around the lab: 44 breaker cabinets with their doors folded
back, on the outer walls, the partition baffles and the outside of the break-room and reading-room
walls (18 small, 16 medium and 6 large ones, the small ones nearest the break room). Each is
Lights Out: a grid of modules (3x3, 4x4 or 5x5), each with a lamp over a toggle switch. A switch
flips its own lamp and its neighbours'; light them all. The rule is drawn, with no words, on the
inside of the door and on the strip over the board. A raised switch uncovers a bright window on
its plate, so you can see what you have thrown. Point at a switch and its copper traces glow, with
sparks running to the lamps it drives, which pulse toward the state they would take; point at a
lamp and the traces that feed it glow blue. The restart lever sticks out of the side of the box. A
box's lamps show their real state to everyone in the room (the server sends a lit-lamp mask with
its station updates). A fixed box lights its caged wall lamp and throws a warm pool of
light on the wall and floor around it; broken ones sputter. Four heavy, hazard-striped boxes have
odd wiring (knight and king moves along a hidden order: a dark lamp with one unsettled feeder
forces it, which settles most of the box, with a couple of spots where two lamps must be compared) and each powers something big through a thick conduit painted in its colour:
the mega vat, the server tower, the kiln and a bank of work lights. They stay dead, with a red
status lamp blinking on their junction box and the ceiling panels over them dark, until their box
is fixed; then they flash on.

**The Doctor's Filing System** is the room-scale job. 116 bits of glassware (round flasks,
conical flasks, square bottles and tubes in three sizes, with one to three necks, coloured
stoppers and coloured liquids) lie all over the lab. Each wears a catalogue tag that matches the
crest on one of 13 filing cabinets, so you know which cabinet; which compartment is the puzzle.
Every cabinet sorts by its own rule, and the only clue is what the doctor already shelved:
- **A** cabinets show their rule in how they are built (painted silhouettes, enamel dots, brass studs).
- **B** cabinets sort by one thing, and the two examples in each compartment differ in everything else.
- **C** cabinets nest two rules: rows by one thing, columns by another (top row and left column shown).
- **D**, the big one in the middle of the storage wall, does the same with more cubbies and a red herring.

Pick an item up with <kbd>F</kbd> (you carry it in both hands, everyone sees it), walk it to its
cabinet, press <kbd>F</kbd> facing the cabinet and point at a compartment: the item floats to the
first free slot. Click. If it's right it stays; if not, the cabinet spits it back onto the floor.
Any number of people can shelve into the same cabinet. <kbd>F</kbd> anywhere else puts it down.

**The Reading Room** is the Doctor's library, walled off in the south-east corner. About 250 of
his books (310 in all, in 63 series) are scattered over the lab in piles: under benches, on crates,
on the reading tables. Twelve walnut bookcases along the shelf wall each hold one field, six of
them respectable (Chemistry, Physics, Astronomy, Botany, Anatomy, Geology) and six of them why he
lost his university post (Reanimation, Alchemy, Cryptozoology, Galvanism, Mesmerism, Infernal
Engineering), with a brass plaque on each. A thirteenth little case holds what he borrowed from
the village library and never returned. Every series has one shelf, volumes in order, and one
volume of each is already in place.

The only clues are the books themselves: title, volume, subtitle, cover. Easy series wear their
field's emblem (the same pictogram as the plaque); others have their own picture; the hard ones
have titles that could belong to another field, so you read the subtitles.

<kbd>F</kbd> on a pile lifts its top book into your arms (up to 5). <kbd>G</kbd> puts the whole
stack down as a pile wherever you stand, to pick up again later; <kbd>F</kbd> at a puzzle station with
your arms full sets them down beside you and steps up. <kbd>F</kbd> with books and
nothing in front of you holds them up to read (click or scroll for the next). <kbd>F</kbd> at a
bookcase or one of the two staging trolleys moves you in front of it: point at a gap and the book
you're holding slides in for a look, click to leave it there; click a book on the shelf to take it
back. Nothing is ever refused. A book in its exact place glints gold and stays put; one in the right
bookcase but the wrong place glints faintly; anywhere else it just sits there. A finished series
lights its shelf lamp, and a finished bookcase loses its cobwebs.

## Run it locally

You need Node.js 20 or newer.

```sh
npm install
npm start
```

Open http://localhost:3000 in two browser windows (or on two machines on the same network
using your computer's IP address) to see multiplayer. Add `?name=Igor` to the URL to pick a
name. Otherwise you get a random "Janitor 123" name, which is remembered in localStorage.

`npm run dev` restarts the server when server files change. Client files are served
straight from disk, so refreshing the browser picks them up. There is no build step.
Set `PORT` or `HOST` to change where it listens.

`npm test` runs the server, layout and puzzle tests.

Progress is saved to `data/lab-state.json` a few seconds after each change (and on Ctrl+C).
`LAB_RESET=1 npm start` starts from a dirty lab again, `LAB_PERSIST=0` turns saving off.

### Dev and screenshot helpers

Dev commands are on unless `LAB_DEV=0` or `NODE_ENV=production`.

| URL flag | Effect |
| --- | --- |
| `?station=dec-017` | Join next to that station (`&open=1` also starts working on it) |
| `?solve=120&partial=60` | Fully solve 120 random stations and half-solve 60 more |
| `?cam=overview` | Top-down view of the whole lab |
| `?file=60` | Shelve 60 random loose glassware items where they belong |
| `?fuse=12&power=4` | Fix 12 random normal fuse boxes and 4 chaotic ones (their features power up) |
| `?power=1&powers=kiln` | Fix only the chaotic box that powers the kiln (or `megaVat`, `serverTower`, `workLights`) |
| `?cab=cab-03` | Join in front of that filing cabinet |
| `?item=42&hold=1` | Join next to loose item 42 (and pick it up) |
| `?lib=80` | Shelve 80 random loose books where they belong |
| `?case=case-chem` | Join in front of that bookcase (`trolley-1`, `case-overdue` too) |
| `?book=12&hold=1` | Join next to loose book 12 (and pick it up) |
| `?hud=0` | No-op (there is no HUD any more) |

From the browser console: `lab.dev.goto('pat-004')`, `lab.dev.open('shd-010')`,
`lab.dev.solve(50, 20)`, `lab.dev.fuse(12, 4)`, `lab.dev.reset()`, `lab.dev.overviewOn(true)`, `lab.dev.file(40)`,
`lab.dev.gotoCab('cab-01')`, `lab.dev.gotoItem(42)`, `lab.dev.answer()` (where the held item goes),
`lab.dev.lib(100)`, `lab.dev.gotoCase('case-astro')`, `lab.dev.gotoBook(12)`, `lab.HOME[b]` (where book b belongs).

## Controls

These follow the WoW / FFXIV "legacy" layout:

| Input | Action |
| --- | --- |
| W / S | Forward / backpedal (slower) |
| A / D | Strafe |
| Left / Right arrows | Turn |
| Left drag | Orbit the camera without turning the character |
| Right drag | Turn the character and camera together |
| Both mouse buttons | Run forward |
| Mouse wheel | Zoom |
| Space | Jump (you can hop onto benches) |
| 1 / 2 / 3 | Wave / cheer / shrug |
| F | Work on the station you're next to, pick up or put down glassware, open a filing cabinet (or press the big red button) |
| G | Put down what you carry (the whole stack of books, or the bottle) |
| Left click / drag | At a station: pick up, pour, swap, drag. Wheel turns a shard on the rotated tier |
| Hold the red lever | Restart the station (0.6 s hold) |
| Left click at a cabinet | Shelve what you're carrying in the compartment you point at |
| Esc, F, right click or any movement key | Step away from a station or cabinet |

The only on-screen help is a pictogram staff notice on the break-room wall, and a small F
keycap over a station for your first few visits (a G keycap when your arms are full).

The camera swings back behind you as you walk, unless you're holding a mouse button. It
also pulls in when a wall or shelf is in the way.

## How it's put together

```
server/index.js      HTTP static server + WebSocket endpoint at /ws, save file setup
server/game.js       GameServer: players, snapshots, validation, event dispatch
server/events.js     Discrete event handlers (emotes, alarm, puz.*, dev.*)
server/stations.js   StationManager: one occupant per station, moves, progress, saving
server/filing.js     FilingManager: who holds what, shelving, spitting out, saving
server/filing-gen.js The cabinets' hidden rules, examples and loose items (server only)
shared/              Loaded by both Node and the browser
  layout/lab.js      THE LAYOUT: room, jobs, hub, landmarks, mess settings, cabinets. Edit this.
  layout/mess.js     The mess generator: clusters, baffles, cabinets, junk, litter, item spots
  layout/templates.js Cluster templates (1 to 4 stations of a kind on their furniture)
  layout/grid.js     Occupancy grid + flood fill (the reachability check)
  layout/build.js    Wraps the generator output into stations, colliders and a hash
  filing/*.js        Glassware attributes and liveries, cabinet grid geometry
  lab-layout.js      Movement/network constants + the built layout
  puzzles/*.js       Puzzle rules: generate(seed, tier), apply(state, move), progress, view
  protocol.js        Message format (documented at the top of the file)
public/              The client (plain ES modules, Three.js via an import map)
  js/main.js         Wiring, networking callbacks, interpolation, camera, main loop
  js/scene.js        Room shell, furniture, clutter, signs, scoreboard, grime, lighting
  js/stations.js     Instanced station props + progress beacons (about 30 draw calls)
  js/fuse-areas.js   Fuse box wall lamps, light pools, lit board lamps, conduits to the features they power
  js/items.js        Instanced glassware: loose, carried or shelved, with glide/spit animations
  js/filing.js       Filing cabinets: carcass per grid, crest, hints, mess, lamp
  js/cabinet-view.js Standing at a cabinet: eye-level camera, pointing, shelving
  js/props.js        The 3D props per puzzle type (base, 3 mess layers, clean layer)
  js/station-view.js Working at a station in the world: close-up camera, picking, lever, solve
  js/puzzles/*.js    One live 3D station per puzzle type (kit3d.js holds the shared bits)
  js/dev.js          Dev/screenshot helpers
docs/                Design notes and plans
test/                node:test tests
```

Three.js is served from `node_modules/three` at `/vendor/three/`, so there's no bundler or CDN.

### Layout

`shared/layout/lab.js` is plain data: the jobs (with counts and tier mixes), the hub rectangle and
its stub walls, landmarks, mess settings (cluster sizes, how often clusters back onto a wall or
sit next to their own kind, clutter counts) and where the filing cabinets go.
`shared/layout/mess.js` turns that into the room, stage by stage, each stage with its own random
stream: walls and landmarks, baffles and shelf runs, cabinets, station clusters (best-candidate
placement with an aisle of at least 1.1 m between pieces of furniture), junk piles and solid junk,
a flood fill from spawn that knocks out junk until every stand point is reachable, loose item
spots and litter. Furniture can be rotated, so colliders can be oriented boxes. Tiers lean easy
near the break room but every corner is mixed. Both server and client build the same layout,
and the client reloads itself if the server's layout hash differs. Changing the seed renumbers
everything and starts a fresh save.

### Networking model

The server holds the authoritative state, but it stays light so it is easy to change.

- **Movement:** each client simulates its own movement and collision locally so it feels
  instant, then sends `{ t: 'state', x, y, z, yaw }` about 15 times a second, only when
  something changed. The server rejects poses that leave the room or move faster than
  `MAX_SPEED`, and sends a `correct` message that snaps the client back.
- **Snapshots:** the server broadcasts every player's pose about 15 times a second, only when
  something moved. Clients draw other players 120 ms in the past and interpolate between the
  two surrounding snapshots, which hides network jitter.
- **Discrete events:** actions are sent as `{ t: 'event', kind, data }`. The server looks up
  `eventHandlers[kind]`, validates it (for example, "are you close enough to the button?"),
  updates the shared `world` state and broadcasts a small `world` patch. Players who join
  later get the full `world` in their `welcome` message. Events are rate limited per player.

### Puzzle stations

- `puz.claim { s }` is accepted if you're within reach of the station's stand point and nobody
  else is working there. The reply (`{ t: 'puz', open: true, view }`) goes to you only.
- `puz.move { s, m }` is validated by the shared puzzle module and answered with a fresh `view`.
  Decanting and patch panel moves are tiny (`pour a→b`, `swap a,b`); shard drags stay local
  and only drops are sent.
- Everyone gets `{ t: 'st', u: [[station, step, occupant], ...] }` on the snapshot tick, where
  `step` is 0 to 10 (10 = solved). Hidden decanting colours never leave the server.
- Walking more than 3.5 m away, disconnecting or solving releases the station.

### Filing

- `welcome.filing` carries every item's looks, the cabinets' grids and tier A hints, and where
  everything is. The rules and each item's home never leave the server.
- `fil.take { i }` (within 1.6 m, empty hands, not at a station), `fil.drop`, and
  `fil.place { c, s }` (within reach of the cabinet). A taken slot answers `{ t: 'fil', err }`
  and you keep the item; a wrong compartment spits it out to a walkable spot in front of the
  cabinet.
- Everyone gets `{ t: 'fil', u: [[item, ...state]], fx }` on the snapshot tick. State is
  `[0, x, y, z, ry, lie]` loose, `[1, playerId]` carried or `[2, cab, slot]` shelved; `fx`
  says which placements were right (`ok`) or spat out (`spit`), for the animations.
- Disconnecting drops what you carried. Filing state is saved in the same file as the stations.

### Adding a puzzle

1. Write `shared/puzzles/<type>.js` with `generate`, `apply`, `progress`, `view`, `devSolve`
   and register it in `shared/puzzles/index.js`.
2. Write the live station in `public/js/puzzles/<type>.js` (see the contract at the top of
   `station-view.js`) and register it in `public/js/puzzles/index.js`.
3. Add a prop builder in `public/js/props.js` (base, three mess layers, clean) and a beacon anchor.
4. Add a job for it in `shared/layout/lab.js` and cluster templates in `shared/layout/templates.js`.

## Known gaps

- The server only checks room bounds and speed, not furniture collisions.
- Shard Table trusts the client's drop position (the server still decides the snap).
- There are no rooms or lobbies: everyone who connects to a server shares one lab.
- There is no reconnect. Refresh the page if you get disconnected.
