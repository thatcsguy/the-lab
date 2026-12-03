# The Lab

A multiplayer browser game about being the cleaning crew for a mad scientist's lab.

This is the walking skeleton: several players join one lab room and see each other walk
around. The graphics are placeholder boxes and cylinders. There are no puzzles yet, only a
big red button that toggles an alarm lamp for everyone, which tests the event path that
puzzles will use.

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

`npm test` runs the server tests: join and leave, position sync, teleport rejection, the
alarm button and static file serving.

## Controls

These follow the WoW / FFXIV "legacy" layout:

| Input | Action |
| --- | --- |
| W / S | Forward / backpedal (slower) |
| A / D | Turn. Strafe instead while the right mouse button is held |
| Q / E | Strafe |
| Left drag | Orbit the camera without turning the character |
| Right drag | Turn the character and camera together |
| Both mouse buttons | Run forward |
| Mouse wheel | Zoom |
| Space | Jump (you can hop onto benches) |
| 1 / 2 / 3 | Wave / cheer / shrug |
| F | Press the big red button when you're next to it |

The camera swings back behind you as you walk, unless you're holding a mouse button. It
also pulls in when a wall or shelf is in the way.

## How it's put together

```
server/index.js    HTTP static server + WebSocket endpoint at /ws
server/game.js     GameServer: players, snapshots, validation, event dispatch
server/events.js   Discrete event handlers (emotes, alarm button). Puzzles go here.
shared/            Loaded by both Node and the browser
  lab-layout.js    Room size, furniture/colliders, movement and network constants
  protocol.js      Message format (documented at the top of the file)
public/            The client (plain ES modules, Three.js via an import map)
  js/main.js       Wiring, networking callbacks, interpolation, camera, main loop
  js/controls.js   MMO-style input and local movement/collision
  js/scene.js      Builds the lab from the shared layout
  js/avatar.js     Placeholder player model, name tag, emote bubble
test/              node:test server tests
```

Three.js is served from `node_modules/three` at `/vendor/three/`, so there's no bundler or CDN.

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

### Adding a puzzle later

1. Add the station to `FURNITURE` in `shared/lab-layout.js` so it renders and collides.
2. Keep its state in `world` (for example `world.vialRacks[id]`), with initial values in
   `initialWorld()`.
3. Add handlers in `server/events.js` for each move, such as `'vials.pour'`. Each handler
   should validate the move and then call `ctx.setWorld(...)`.
4. On the client, send the event from the puzzle UI and render from the `world` patch.

## Known gaps

- The server only checks room bounds and speed, not furniture collisions.
- There are no rooms or lobbies: everyone who connects to a server shares one lab.
- There is no reconnect. Refresh the page if you get disconnected.
