// Wire protocol. All messages are JSON objects with a `t` (type) field.
//
// Client -> server
//   { t: 'hello', name }                    first message after connecting
//   { t: 'state', x, y, z, yaw }            own pose, ~NET.sendHz times a second
//   { t: 'event', kind, data }              discrete action (button press, emote, puzzle moves)
//       puz.claim { s }  /  puz.move { s, m }  /  puz.release {}   (s = station index)
//       fil.take { i }  /  fil.drop { side? }  /  fil.place { c, s }
//       lib.take { b }  /  lib.place { b, c, s }  /  lib.pull { c, s }   (b = book, c = bookcase)
//       lib.drop { side? }   put the whole carried stack down as a floor pile, 0.7 m in
//                            front of you (side: 1 = beside you, before stepping up to a station)
//
// Server -> client
//   { t: 'welcome', id, time, players, world, stations }  reply to hello; players = [PlayerInfo],
//                                           world = shared state, stations = { hash, steps: [0..10], occ: [[s, playerId]], looks: [[s, look]] }
//   { t: 'join', player }                   another player arrived (PlayerInfo)
//   { t: 'leave', id }                      a player left
//   { t: 'snap', time, p: [[id, x, y, z, yaw], ...] }   pose snapshot, ~NET.snapHz times a second
//   { t: 'correct', x, y, z, yaw? }         server rejected (or moved) your pose; snap to this
//   { t: 'world', patch }                   shared world state changed (merge patch into world)
//   { t: 'event', kind, by, data }          transient event for everyone (emotes, effects, puz.solved)
//   { t: 'st', u: [[s, step, occupantId, look?]] }  coarse station progress for everyone (step 10 = solved);
//       look: a fuse box's lit-lamp mask, or a solved decanting rack's colour per vial (-1 empty)
//   { t: 'puz', s, type, tier, step, view, open?, ack?, err?, closed? }  your station's puzzle (occupant only)
//   { t: 'lib', u: [[b, ...state]], fx?: [[b, 'gold' | 'field' | 'none', playerId]] }   books that moved
//       state: [0, x, y, z, ry] lying / [1, playerId, k] carried / [2, case, slot] shelved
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
