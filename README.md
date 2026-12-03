# The Lab

A multiplayer browser game about being the cleaning crew for a mad scientist's lab.

The lab is a 92 x 52 m room with three wings and a break room. Each wing holds 100 puzzle
stations of one kind: the **Wet Lab** (Decanting Rack), the **Switch Room** (Patch Panel) and
the **Glassworks** (Shard Table). Everything starts filthy. Walk up to a station, press
<kbd>F</kbd> and the camera moves in to your own eyes at the bench: you work the real 3D
objects with the mouse (lift and pour vials, pull and swap plugs, drag shards on the light
table). There are no panels, counters or hint text. Other players see you working there and
the station's progress lamp, but not the puzzle itself.
Solved stations turn green, lose their mess, and the whole lab brightens as it gets cleaner.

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
| `?hud=0` | No-op (there is no HUD any more) |

From the browser console: `lab.dev.goto('pat-004')`, `lab.dev.open('shd-010')`,
`lab.dev.solve(50, 20)`, `lab.dev.reset()`, `lab.dev.overviewOn(true)`.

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
| F | Work on the station you're next to (or press the big red button) |
| Left click / drag | At a station: pick up, pour, swap, drag. Wheel turns a shard on the rotated tier |
| Hold the red lever | Restart the station (0.6 s hold) |
| Esc, F, right click or any movement key | Step away from a station |

The only on-screen help is a pictogram staff notice on the break-room wall, and a small F
keycap over a station for your first few visits.

The camera swings back behind you as you walk, unless you're holding a mouse button. It
also pulls in when a wall or shelf is in the way.

## How it's put together

```
server/index.js      HTTP static server + WebSocket endpoint at /ws, save file setup
server/game.js       GameServer: players, snapshots, validation, event dispatch
server/events.js     Discrete event handlers (emotes, alarm, puz.*, dev.*)
server/stations.js   StationManager: one occupant per station, moves, progress, saving
shared/              Loaded by both Node and the browser
  layout/lab.js      THE LAYOUT: room, walls, zones, generators, tiers. Edit this to rearrange.
  layout/build.js    Expands the layout into furniture, stations, clutter and colliders
  lab-layout.js      Movement/network constants + the built layout
  puzzles/*.js       Puzzle rules: generate(seed, tier), apply(state, move), progress, view
  protocol.js        Message format (documented at the top of the file)
public/              The client (plain ES modules, Three.js via an import map)
  js/main.js         Wiring, networking callbacks, interpolation, camera, main loop
  js/scene.js        Room shell, furniture, clutter, signs, scoreboard, grime, lighting
  js/stations.js     Instanced station props + progress beacons (about 30 draw calls)
  js/props.js        The 3D props per puzzle type (base, 3 mess layers, clean layer)
  js/station-view.js Working at a station in the world: close-up camera, picking, lever, solve
  js/puzzles/*.js    One live 3D station per puzzle type (kit3d.js holds the shared bits)
  js/dev.js          Dev/screenshot helpers
docs/                Design notes and plans
test/                node:test tests
```

Three.js is served from `node_modules/three` at `/vendor/three/`, so there's no bundler or CDN.

### Layout

`shared/layout/lab.js` is plain data. Zones own a rectangle and a generator (`islands`,
`banks` or `pods`) with grid origin, pitch, skips and jitter. Tiers are counts per difficulty;
`nearSpawnEasy` puts the easy ones closest to the break room. Both server and client build the
same layout from it, and the client reloads itself if the server's layout hash differs. Saved
progress is keyed by station id (`dec-017`), so changing a zone's generator renumbers its
stations; use `LAB_RESET=1` after big layout changes.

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

### Adding a puzzle

1. Write `shared/puzzles/<type>.js` with `generate`, `apply`, `progress`, `view`, `devSolve`
   and register it in `shared/puzzles/index.js`.
2. Write the live station in `public/js/puzzles/<type>.js` (see the contract at the top of
   `station-view.js`) and register it in `public/js/puzzles/index.js`.
3. Add a prop builder in `public/js/props.js` (base, three mess layers, clean) and a beacon anchor.
4. Add a zone for it in `shared/layout/lab.js`.

## Known gaps

- The server only checks room bounds and speed, not furniture collisions.
- Shard Table trusts the client's drop position (the server still decides the snap).
- There are no rooms or lobbies: everyone who connects to a server shares one lab.
- There is no reconnect. Refresh the page if you get disconnected.
