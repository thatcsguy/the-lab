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

  // ---- Dev only (LAB_DEV=0 turns these off) ----------------------------------

  'dev.solve'(ctx, player, data) {
    if (!ctx.dev) return;
    const n = Math.max(0, Math.min(300, data?.n | 0));
    const partial = Math.max(0, Math.min(300, data?.partial | 0));
    ctx.stations.devSolve(n, partial, data?.seed | 0 || 1);
  },

  'dev.reset'(ctx) {
    if (!ctx.dev) return;
    ctx.stations.reset();
  },

  'dev.teleport'(ctx, player, data) {
    if (!ctx.dev || ![data?.x, data?.z].every(Number.isFinite)) return;
    ctx.teleport(player, data.x, data.z, Number.isFinite(data.yaw) ? data.yaw : player.yaw);
  },
};
