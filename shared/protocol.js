// Wire protocol. All messages are JSON objects with a `t` (type) field.
//
// Client -> server
//   { t: 'hello', name }                    first message after connecting
//   { t: 'state', x, y, z, yaw }            own pose, ~NET.sendHz times a second
//   { t: 'event', kind, data }              discrete action (button press, emote, later: puzzle moves)
//
// Server -> client
//   { t: 'welcome', id, time, players, world }  reply to hello; players = [PlayerInfo], world = shared state
//   { t: 'join', player }                   another player arrived (PlayerInfo)
//   { t: 'leave', id }                      a player left
//   { t: 'snap', time, p: [[id, x, y, z, yaw], ...] }   pose snapshot, ~NET.snapHz times a second
//   { t: 'correct', x, y, z }               server rejected your pose; snap back to this
//   { t: 'world', patch }                   shared world state changed (merge patch into world)
//   { t: 'event', kind, by, data }          transient event for everyone (emotes, effects)
//
// PlayerInfo = { id, name, color, x, y, z, yaw }

export const EMOTES = ['wave', 'cheer', 'shrug'];

export function encode(msg) {
  return JSON.stringify(msg);
}

export function decode(raw) {
  try {
    const msg = JSON.parse(raw);
    return msg && typeof msg === 'object' && typeof msg.t === 'string' ? msg : null;
  } catch {
    return null;
  }
}
