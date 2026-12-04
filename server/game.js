import { WebSocket } from 'ws';
import { NET, MAX_SPEED, SPAWN, clampToRoom, ROOM } from '../shared/lab-layout.js';
import { encode, decode } from '../shared/protocol.js';
import { eventHandlers, initialWorld } from './events.js';
import { StationManager } from './stations.js';
import { FilingManager } from './filing.js';
import { LibraryManager } from './library.js';

const MAX_NAME = 20;
const EVENTS_PER_SEC = 10;

// Owns all game state and speaks the protocol over any `ws` WebSocketServer.
export class GameServer {
  constructor(wss, { savePath = null, dev = true, warmup = true, quiet = false } = {}) {
    this.wss = wss;
    this.log = quiet ? () => {} : (...a) => console.log(...a);
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.world = initialWorld();
    this.dirty = false;

    this.ctx = {
      world: this.world,
      setWorld: (patch) => {
        Object.assign(this.world, patch);
        this.broadcast({ t: 'world', patch });
      },
      broadcast: (msg) => this.broadcast(msg),
      send: (player, msg) => this.send(player.ws, msg),
      dev,
      teleport: (player, x, z, yaw) => {
        Object.assign(player, { x, z, y: 0, yaw, lastStateAt: Date.now() });
        this.send(player.ws, { t: 'correct', x, y: 0, z, yaw });
        this.stations.onPlayerMoved(player);
        this.dirty = true;
      },
    };
    this.stations = new StationManager({
      send: (player, msg) => this.send(player.ws, msg),
      broadcast: (msg) => this.broadcast(msg),
      savePath,
      warmup,
      log: this.log,
    });
    this.ctx.stations = this.stations;
    this.filing = new FilingManager({
      send: (player, msg) => this.send(player.ws, msg),
      broadcast: (msg) => this.broadcast(msg),
      log: this.log,
      onChange: () => this.stations.scheduleSave(),
      // Don't set a bottle down on a pile of books.
      busyElse: (x, z) => this.library.state.some((st) => st[0] === 0 && Math.hypot(st[1] - x, st[3] - z) < 0.55),
    });
    this.filing.load(this.stations.loaded?.filing);
    this.library = new LibraryManager({
      send: (player, msg) => this.send(player.ws, msg),
      broadcast: (msg) => this.broadcast(msg),
      log: this.log,
      onChange: () => this.stations.scheduleSave(),
      players: this.players,
      // Don't set a pile of books down on a bottle.
      busyElse: (x, z) => this.filing.state.some((st) => st[0] === 0 && Math.hypot(st[1] - x, st[3] - z) < 0.55),
    });
    this.library.load(this.stations.loaded?.library);
    this.stations.saveExtra = () => ({ filing: this.filing.serialize(this.players), library: this.library.serialize(this.players) });
    this.ctx.filing = this.filing;
    this.ctx.library = this.library;

    wss.on('connection', (ws) => this.onConnection(ws));
    this.snapTimer = setInterval(() => this.sendSnapshot(), 1000 / NET.snapHz);
    this.pingTimer = setInterval(() => this.pingAll(), 10_000);
  }

  close() {
    clearInterval(this.snapTimer);
    clearInterval(this.pingTimer);
    this.stations.close();
  }

  onConnection(ws) {
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    let player = null;

    ws.on('message', (raw) => {
      const msg = decode(raw.toString());
      if (!msg) return;
      if (!player) {
        if (msg.t === 'hello') player = this.addPlayer(ws, msg.name);
        return;
      }
      if (msg.t === 'state') this.onState(player, msg);
      else if (msg.t === 'event') this.onEvent(player, msg);
    });

    ws.on('close', () => {
      if (player) this.removePlayer(player);
    });
  }

  addPlayer(ws, rawName) {
    const id = this.nextId++;
    const name = cleanName(rawName) || `Janitor ${id}`;
    const color = `hsl(${(id * 137.5) % 360}, 65%, 55%)`;
    const angle = id * 1.3;
    const player = {
      id,
      name,
      color,
      ws,
      x: SPAWN.x + Math.cos(angle) * 1.2,
      y: 0,
      z: SPAWN.z + Math.sin(angle) * 1.2,
      yaw: 0,
      lastStateAt: Date.now(),
      eventBudget: EVENTS_PER_SEC,
      eventBudgetAt: Date.now(),
      station: null,
      holding: null,
      books: [],
    };
    this.players.set(id, player);
    this.send(ws, {
      t: 'welcome',
      id,
      time: Date.now(),
      players: [...this.players.values()].map(info),
      world: this.world,
      stations: this.stations.summary(),
      filing: this.filing.summary(),
      library: this.library.summary(),
    });
    this.broadcast({ t: 'join', player: info(player) }, id);
    this.dirty = true;
    this.log(`[join] #${id} ${name} (${this.players.size} online)`);
    return player;
  }

  removePlayer(player) {
    this.stations.release(player);
    this.filing.onLeave(player);
    this.library.onLeave(player);
    this.players.delete(player.id);
    this.broadcast({ t: 'leave', id: player.id });
    this.log(`[leave] #${player.id} ${player.name} (${this.players.size} online)`);
  }

  // Lightweight authority: trust the client's pose unless it is out of the
  // room or moved faster than anyone could. Then send a correction.
  onState(player, msg) {
    const { x, y, z, yaw } = msg;
    if (![x, y, z, yaw].every(Number.isFinite)) return;
    const now = Date.now();
    const dt = Math.max((now - player.lastStateAt) / 1000, 1 / NET.sendHz);
    const dist = Math.hypot(x - player.x, z - player.z);
    const [cx, cz] = clampToRoom(x, z);
    const outOfRoom = cx !== x || cz !== z;
    const tooFast = dist > MAX_SPEED * dt + 0.5;
    if (outOfRoom || tooFast || y < -0.5 || y > ROOM.height) {
      this.send(player.ws, { t: 'correct', x: player.x, y: player.y, z: player.z });
      player.lastStateAt = now;
      return;
    }
    player.x = x;
    player.y = y;
    player.z = z;
    player.yaw = yaw;
    player.lastStateAt = now;
    this.dirty = true;
    this.stations.onPlayerMoved(player);
  }

  onEvent(player, msg) {
    const now = Date.now();
    player.eventBudget = Math.min(
      EVENTS_PER_SEC,
      player.eventBudget + ((now - player.eventBudgetAt) / 1000) * EVENTS_PER_SEC,
    );
    player.eventBudgetAt = now;
    if (player.eventBudget < 1) return;
    player.eventBudget -= 1;

    const handler = Object.hasOwn(eventHandlers, msg.kind) ? eventHandlers[msg.kind] : null;
    if (handler) handler(this.ctx, player, msg.data);
  }

  sendSnapshot() {
    this.stations.flush();
    this.filing.flush();
    this.library.flush();
    if (!this.dirty || this.players.size === 0) return;
    this.dirty = false;
    const p = [];
    for (const pl of this.players.values()) {
      p.push([pl.id, round(pl.x), round(pl.y), round(pl.z), round(pl.yaw)]);
    }
    this.broadcast({ t: 'snap', time: Date.now(), p });
  }

  pingAll() {
    for (const ws of this.wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }

  send(ws, msg) {
    if (ws.readyState === WebSocket.OPEN) ws.send(encode(msg));
  }

  broadcast(msg, exceptId) {
    const data = encode(msg);
    for (const pl of this.players.values()) {
      if (pl.id !== exceptId && pl.ws.readyState === WebSocket.OPEN) pl.ws.send(data);
    }
  }
}

function info(p) {
  return { id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, z: p.z, yaw: p.yaw };
}

function cleanName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, MAX_NAME);
}

function round(n) {
  return Math.round(n * 1000) / 1000;
}
