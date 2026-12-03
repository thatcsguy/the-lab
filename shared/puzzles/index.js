// Puzzle registry. Each puzzle module exports a default object with:
//   type, name, TIERS
//   generate(seed, tier) -> state      deterministic, JSON-serialisable
//   apply(state, move)   -> { ok, error? }   validates and mutates state
//   progress(state)      -> 0..1      coarse progress shown to everyone
//   view(state)          -> object    what the occupant's client may see
// Adding a puzzle: write shared/puzzles/<type>.js, add it here, add a UI in
// public/js/puzzles/<type>.js and a prop in public/js/props.js.
import decanting from './decanting.js';
import patchpanel from './patchpanel.js';
import shards from './shards.js';
import fusebox from './fusebox.js';

export const PUZZLES = { decanting, patchpanel, shards, fusebox };
