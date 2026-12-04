// Discrete event handlers. Clients send { t: 'event', kind, data }; the server
// looks up the handler by kind, validates, mutates shared state, and tells
// everyone. One small message per meaningful action, never per frame.
//
// A handler gets (ctx, player, data):
//   ctx.world               shared world state object (sent to joiners in 'welcome')
//   ctx.setWorld(patch)     merge patch into world and broadcast { t: 'world', patch }
//   ctx.broadcast(msg)      send msg to every player
//   ctx.send(player, msg)   send msg to one player
//   ctx.stations            the StationManager (server/stations.js)
//   ctx.dev                 true when dev commands are allowed
//   ctx.teleport(player, x, z, yaw)

import { ALARM_BUTTON } from '../shared/lab-layout.js';
import { EMOTES } from '../shared/protocol.js';

export const initialWorld = () => ({ alarm: false });

const isIdx = (s) => Number.isInteger(s) && s >= 0;

export const eventHandlers = {
  emote(ctx, player, data) {
    const emote = data?.emote;
    if (!EMOTES.includes(emote)) return;
    ctx.broadcast({ t: 'event', kind: 'emote', by: player.id, data: { emote } });
  },

  'alarm.toggle'(ctx, player) {
    const dx = player.x - ALARM_BUTTON.x;
    const dz = player.z - ALARM_BUTTON.z;
    // Small slack over the client-side reach to allow for network lag.
    if (Math.hypot(dx, dz) > ALARM_BUTTON.reach + 0.75) return;
    ctx.setWorld({ alarm: !ctx.world.alarm });
    ctx.broadcast({ t: 'event', kind: 'alarm.pressed', by: player.id, data: {} });
  },

  // ---- Puzzle stations ------------------------------------------------------

  'puz.claim'(ctx, player, data) {
    if (isIdx(data?.s)) ctx.stations.claim(player, data.s);
  },

  'puz.move'(ctx, player, data) {
    if (isIdx(data?.s) && data.m && typeof data.m === 'object') ctx.stations.move(player, data.s, data.m);
  },

  'puz.release'(ctx, player) {
    ctx.stations.release(player);
  },

  // ---- The Doctor's Filing System ---------------------------------------------

  'fil.take'(ctx, player, data) {
    if (isIdx(data?.i)) ctx.filing.take(player, data.i);
  },

  'fil.drop'(ctx, player, data) {
    ctx.filing.drop(player, data?.side ? 1 : 0);
  },

  'fil.place'(ctx, player, data) {
    if (isIdx(data?.c) && isIdx(data?.s)) ctx.filing.place(player, data.c, data.s);
  },

  // ---- The Reading Room ---------------------------------------------------------

  'lib.take'(ctx, player, data) {
    if (isIdx(data?.b)) ctx.library.take(player, data.b);
  },

  'lib.place'(ctx, player, data) {
    if (isIdx(data?.b) && isIdx(data?.c) && isIdx(data?.s)) ctx.library.place(player, data.b, data.c, data.s);
  },

  'lib.pull'(ctx, player, data) {
    if (isIdx(data?.c) && isIdx(data?.s)) ctx.library.pull(player, data.c, data.s);
  },

  'lib.drop'(ctx, player, data) {
    ctx.library.drop(player, data?.side ? 1 : 0);
  },

  'dev.lib'(ctx, player, data) {
    if (!ctx.dev) return;
    ctx.library.devShelve(Math.max(0, Math.min(400, data?.n | 0)), data?.seed | 0 || 1);
  },

  // ---- Dev only (LAB_DEV=0 turns these off) ----------------------------------

  'dev.solve'(ctx, player, data) {
    if (!ctx.dev) return;
    const n = Math.max(0, Math.min(300, data?.n | 0));
    const partial = Math.max(0, Math.min(300, data?.partial | 0));
    ctx.stations.devSolve(n, partial, data?.seed | 0 || 1);
  },

  // Fix `chaotic` of the big fuse boxes (their features power up) and `n` of the others.
  'dev.fuse'(ctx, player, data) {
    if (!ctx.dev) return;
    const n = Math.max(0, Math.min(100, data?.n | 0));
    const chaotic = Math.max(0, Math.min(10, data?.chaotic | 0));
    const seed = data?.seed | 0 || 1;
    // `powers` picks the chaotic box of one feature (megaVat, kiln, ...).
    const powers = typeof data?.powers === 'string' ? data.powers : null;
    if (chaotic) ctx.stations.devSolve(chaotic, 0, seed, (d) => d.type === 'fusebox' && d.tier === 'chaotic' && (!powers || d.powers === powers));
    if (n) ctx.stations.devSolve(n, 0, seed, (d) => d.type === 'fusebox' && d.tier !== 'chaotic');
  },

  'dev.reset'(ctx) {
    if (!ctx.dev) return;
    ctx.stations.reset();
    ctx.filing.reset();
    ctx.library.reset();
  },

  'dev.file'(ctx, player, data) {
    if (!ctx.dev) return;
    ctx.filing.devFile(Math.max(0, Math.min(500, data?.n | 0)), data?.seed | 0 || 1);
  },

  // Where the held item goes (for screenshot scripts).
  'dev.answer'(ctx, player) {
    if (!ctx.dev || player.holding == null) return;
    const i = player.holding;
    ctx.send(player, { t: 'fil', answer: { i, c: ctx.filing.gen.items[i].cab, s: ctx.filing.answer(i) } });
  },

  'dev.teleport'(ctx, player, data) {
    if (!ctx.dev || ![data?.x, data?.z].every(Number.isFinite)) return;
    ctx.teleport(player, data.x, data.z, Number.isFinite(data.yaw) ? data.yaw : player.yaw);
  },
};
