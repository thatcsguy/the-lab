// Discrete event handlers. Clients send { t: 'event', kind, data }; the server
// looks up the handler by kind, validates, mutates shared state, and tells
// everyone. Puzzles will plug in here the same way: one small message per
// meaningful action ("vial 3 poured into vial 7"), never per frame.
//
// A handler gets (ctx, player, data):
//   ctx.world               shared world state object (sent to joiners in 'welcome')
//   ctx.setWorld(patch)     merge patch into world and broadcast { t: 'world', patch }
//   ctx.broadcast(msg)      send msg to every player
//   ctx.send(player, msg)   send msg to one player

import { ALARM_BUTTON } from '../shared/lab-layout.js';
import { EMOTES } from '../shared/protocol.js';

export const initialWorld = () => ({ alarm: false });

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
};
