// The Doctor's reference library: every book in the Reading Room.
//
// Twelve fields, six of them respectable science and six of them the reason
// the Doctor lost his university post, plus one shelf of books that were
// borrowed from the village library and never returned. Each field has its
// own bookcase; each series has its own shelf on it, volumes in order.
//
// The only clues are on the books themselves: the title, the volume number,
// the subtitle and the cover. Easy series wear their field's emblem on the
// cover (the same pictogram as the bookcase's plaque). Medium series wear a
// picture of their own. Hard series have plain or misleading covers and
// titles that could belong to another field, so you have to read the
// subtitles.
//
// Written by hand. Keep the titles distinct and worth reading.

export const FIELDS = [
  { id: 'chem', name: 'Chemistry', emblem: 'flask' },
  { id: 'reanim', name: 'Reanimation', emblem: 'heartbolt' },
  { id: 'astro', name: 'Astronomy', emblem: 'planet' },
  { id: 'alch', name: 'Alchemy', emblem: 'alembic' },
  { id: 'botany', name: 'Botany', emblem: 'leaf' },
  { id: 'crypto', name: 'Cryptozoology', emblem: 'footprint' },
  { id: 'phys', name: 'Physics', emblem: 'atom' },
  { id: 'galv', name: 'Galvanism', emblem: 'coil' },
  { id: 'anat', name: 'Anatomy', emblem: 'bone' },
  { id: 'mesm', name: 'Mesmerism', emblem: 'spiral' },
  { id: 'geo', name: 'Geology', emblem: 'crystal' },
  { id: 'doom', name: 'Infernal Engineering', emblem: 'cog' },
  { id: 'overdue', name: 'Little Wending Library', emblem: 'stamp', overdue: true },
];

// look: cover colour, ink colour, cover design, motif (medium and hard only;
// easy series show their field's emblem). Sizes in metres: h height,
// d cover width (how deep it sits on the shelf), t typical thickness.
const S = (field, title, author, tier, look, vols) => ({ field, title, author, tier, look, vols });

export const SERIES = [
  // ---- Chemistry ------------------------------------------------------------
  S('chem', 'Fundamentals of Fizz', 'Prof. Odile Brack', 'easy',
    { bg: '#1f4a6e', ink: '#f1e6c8', design: 'frame', h: 0.29, d: 0.2, t: 0.05 },
    ['Bubbles and Why They Leave', 'The Noble Gases and Their Snobbery', 'Acids I Have Known', 'Bases, Loaded', 'Titration for the Impatient', 'Precipitates and Other Disappointments']),
  S('chem', 'The Pocket Periodic Companion', 'Dr. Ines Halloway', 'medium',
    { bg: '#e2d3a8', ink: '#3a2a1a', design: 'band', motif: 'grid', h: 0.22, d: 0.15, t: 0.04 },
    ['Hydrogen to Neon', 'Sodium to Argon', 'Potassium to Krypton', 'Rubidium to Xenon', 'The Heavy End']),
  S('chem', 'Solvents, Solutes & Sorrows', 'A. M. Pettigrew', 'medium',
    { bg: '#5a2338', ink: '#e8c77a', design: 'corners', motif: 'drop', h: 0.27, d: 0.18, t: 0.055 },
    ['Like Dissolves Like', 'Saturation Point', 'Crystals at Dawn', 'The Residue Remains']),
  S('chem', 'Reactions in the Home Kitchen', 'Mrs. Florence Quillon', 'hard',
    { bg: '#d97b4a', ink: '#2a1a12', design: 'plain', motif: 'teacup', h: 0.25, d: 0.19, t: 0.045 },
    ['Vinegar Meets Soda', 'The Exploding Teaspoon', 'Rust, Slowly', 'Soap from First Principles', 'Mixing Cleaning Products (Don\'t)', 'Eyebrows: A Recovery Guide', 'Insurance and the Amateur Chemist']),
  S('chem', 'Smells and Their Sources', 'Dr. Barnaby Thwaite', 'medium',
    { bg: '#6b7a3a', ink: '#f4ecd0', design: 'frame', motif: 'nose', h: 0.24, d: 0.16, t: 0.04 },
    ['Rotten Eggs', 'Burnt Almonds', 'Pear Drops', 'The Smell That Lingers']),

  // ---- Reanimation ------------------------------------------------------------
  S('reanim', 'Reanimation on a Budget', 'Dr. Viktor Morrow-Graves', 'easy',
    { bg: '#2b2b2b', ink: '#9be564', design: 'frame', h: 0.31, d: 0.21, t: 0.06 },
    ['Sourcing Your Parts', 'Stitching for Beginners', 'Storms: When to Wait', 'The First Twitch', 'Teaching It to Walk', 'Teaching It to Stop Walking', 'Explaining Things to the Village']),
  S('reanim', 'It Lives! A Practical Handbook', 'Dr. Agatha Wormwood', 'medium',
    { bg: '#3d5a3a', ink: '#f1e6c8', design: 'band', motif: 'lightning', h: 0.28, d: 0.2, t: 0.05 },
    ['Preparation', 'Ignition', 'Feeding', 'Socialising Your Creation', 'When It Asks for a Companion']),
  S('reanim', 'Second Chances for Small Animals', 'Dr. Percival Nettle', 'medium',
    { bg: '#8c6b9e', ink: '#fff7e6', design: 'corners', motif: 'frog', h: 0.23, d: 0.17, t: 0.04 },
    ['Frogs', 'Mice', 'The Family Cat', 'Why the Cat Is Angry Now']),
  S('reanim', 'Cold Hands, Warm Hearts', 'Dr. Lionel Gravesend', 'hard',
    { bg: '#c25b6a', ink: '#fff2e8', design: 'plain', motif: 'heart', h: 0.26, d: 0.18, t: 0.045 },
    ['Restarting the Circulation', 'Warming the Extremities', 'Fingers That Fall Off', 'Reattachment', 'Keeping Them Supple', 'A Spark Behind the Eyes']),
  S('reanim', 'The Spare Parts Catalogue', 'Gravesend & Daughters', 'hard',
    { bg: '#7a6a55', ink: '#f4ecd0', design: 'band', motif: 'cog', h: 0.3, d: 0.21, t: 0.035 },
    ['Hands, Left', 'Hands, Right', 'Eyes, Assorted', 'Brains, Lightly Used']),

  // ---- Astronomy ----------------------------------------------------------------
  S('astro', 'The Night Sky for Insomniacs', 'Dr. Rupert Vane', 'easy',
    { bg: '#16224a', ink: '#f2d27a', design: 'frame', h: 0.27, d: 0.19, t: 0.045 },
    ['Spring Constellations', 'Summer Constellations', 'Autumn Constellations', 'Winter Constellations', 'Planets That Wander', 'Comets and Other Visitors']),
  S('astro', 'A Lunar Atlas', 'Prof. Selma Ostrander', 'medium',
    { bg: '#9aa3ad', ink: '#1a1f2a', design: 'band', motif: 'moon', h: 0.33, d: 0.22, t: 0.05 },
    ['The Near Side', 'Craters A to M', 'Craters N to Z', 'The Seas That Aren\'t', 'The Far Side, Probably']),
  S('astro', 'Stars and Their Life Stories', 'Dr. Imogen Fairweather', 'medium',
    { bg: '#3b2457', ink: '#f6e6a8', design: 'corners', motif: 'star', h: 0.25, d: 0.17, t: 0.05 },
    ['Birth in the Nebula', 'The Long Middle Years', 'Red Giants', 'Collapse']),
  S('astro', 'Telescopes You Can Build in a Shed', 'Mr. Cuthbert Lane', 'medium',
    { bg: '#6e4b2a', ink: '#f4ecd0', design: 'plain', motif: 'telescope', h: 0.26, d: 0.19, t: 0.045 },
    ['Grinding Your First Mirror', 'The Tube', 'Mounting and Swearing', 'Eyepieces', 'Clouds, the Enemy', 'Upgrading the Shed']),
  S('astro', 'Eclipses and Where to Stand', 'Prof. Hector Dunmore', 'hard',
    { bg: '#e8b03a', ink: '#1a1410', design: 'band', motif: 'sun', h: 0.24, d: 0.17, t: 0.04 },
    ['Solar', 'Lunar', 'Partial', 'Cloudy']),

  // ---- Alchemy --------------------------------------------------------------------
  S('alch', 'Lead into Gold: A Progress Report', 'Magister Aurelio Fenn', 'easy',
    { bg: '#4a3a1e', ink: '#e8c15a', design: 'corners', h: 0.3, d: 0.2, t: 0.05 },
    ['Lead', 'Still Lead', 'Slightly Shinier Lead', 'Lead, Again', 'A Promising Yellow', 'Brass, Unfortunately', 'Gold (Pending)']),
  S('alch', 'The Philosopher\'s Pebble', 'Brother Anselm of Grime', 'medium',
    { bg: '#7a1f1f', ink: '#f0d58a', design: 'frame', motif: 'pebble', h: 0.27, d: 0.19, t: 0.05 },
    ['Seeking', 'Grinding', 'Calcination', 'The Red Stage', 'Results Not Guaranteed']),
  S('alch', 'Elixirs of Questionable Life', 'Dame Rowena Hargrave', 'medium',
    { bg: '#2f6b5e', ink: '#f6e7b4', design: 'band', motif: 'potion', h: 0.24, d: 0.17, t: 0.045 },
    ['Elixir of Youth', 'Elixir of Middle Age', 'Elixir of Mild Improvement', 'Side Effects']),
  S('alch', 'Mercury, Salt & Sulphur', 'Magister Aurelio Fenn', 'hard',
    { bg: '#b9b4a8', ink: '#2a2520', design: 'plain', motif: 'drop', h: 0.27, d: 0.18, t: 0.05 },
    ['Mercury, the Spirit', 'Salt, the Body', 'Sulphur, the Soul', 'Marrying Them Carefully', 'Marrying Them Carelessly']),
  S('alch', 'Homunculi in Glass', 'Dame Rowena Hargrave', 'medium',
    { bg: '#5b3a6e', ink: '#f1e6c8', design: 'corners', motif: 'potion', h: 0.22, d: 0.16, t: 0.04 },
    ['The Flask', 'The Recipe', 'Feeding Time', 'It Has Opinions']),

  // ---- Botany ------------------------------------------------------------------------
  S('botany', 'The Hedgerow Herbal', 'Miss Prunella Ashdown', 'easy',
    { bg: '#3f6b35', ink: '#f4ecd0', design: 'frame', h: 0.25, d: 0.18, t: 0.045 },
    ['Nettles', 'Brambles', 'Elder and Hawthorn', 'Wild Garlic', 'Mosses and Lichens', 'Mushrooms (With Warnings)']),
  S('botany', 'Photosynthesis Without Fear', 'Dr. Linus Ambry', 'medium',
    { bg: '#d6c24a', ink: '#24301a', design: 'band', motif: 'sun', h: 0.24, d: 0.17, t: 0.04 },
    ['Light', 'Water', 'Sugar', 'Oxygen, a By-Product']),
  S('botany', 'Seeds, Spores & Their Travels', 'Miss Prunella Ashdown', 'medium',
    { bg: '#9c6b3a', ink: '#fbf0d6', design: 'corners', motif: 'seed', h: 0.23, d: 0.16, t: 0.04 },
    ['Dandelion Parachutes', 'Burrs That Hitch Rides', 'Exploding Pods', 'Seeds That Float', 'The Patient Ones']),
  S('botany', 'Trees of the Temperate World', 'Dr. Hollis Fernsby', 'medium',
    { bg: '#2c4a3a', ink: '#e8d9a8', design: 'band', motif: 'tree', h: 0.32, d: 0.22, t: 0.045 },
    ['Oak', 'Ash', 'Beech', 'Birch', 'Yew', 'Willow', 'Pine']),
  S('botany', 'Fronds: A Quiet Obsession', 'Rev. Ambrose Pettifer', 'hard',
    { bg: '#e6dcc6', ink: '#38452c', design: 'plain', motif: 'feather', h: 0.24, d: 0.17, t: 0.04 },
    ['The Fern Collector\'s Kit', 'Fiddleheads', 'Spores Under the Leaf', 'The Great Fern Craze']),

  // ---- Cryptozoology --------------------------------------------------------------------
  S('crypto', 'Beasts of the Bog', 'Capt. Fenwick Moss', 'easy',
    { bg: '#4d4a2a', ink: '#e9e1b8', design: 'frame', h: 0.28, d: 0.2, t: 0.05 },
    ['The Bog Itself', 'Footprints in Peat', 'Night Calls', 'The Thing in the Reeds', 'Bait', 'What We Caught Instead']),
  S('crypto', 'A Spotter\'s Guide to Lake Serpents', 'Capt. Fenwick Moss', 'medium',
    { bg: '#1f5a6b', ink: '#f1e6c8', design: 'band', motif: 'serpent', h: 0.25, d: 0.18, t: 0.045 },
    ['Ripples', 'Humps', 'The Long Neck', 'Photographs (Blurry)', 'Interviews with Fishermen']),
  S('crypto', 'Feeding Your Chimera', 'Mrs. Delphine Ruckle', 'medium',
    { bg: '#a8442a', ink: '#fff0d8', design: 'corners', motif: 'claw', h: 0.24, d: 0.17, t: 0.045 },
    ['The Lion End', 'The Goat Middle', 'The Serpent End', 'Disputes at Mealtime']),
  S('crypto', 'Things in the Attic', 'Mr. Horace Pibbling', 'hard',
    { bg: '#c9b48a', ink: '#2a2218', design: 'plain', motif: 'key', h: 0.23, d: 0.16, t: 0.04 },
    ['Scratching Sounds', 'Eyes in the Rafters', 'Droppings, Analysed', 'Traps of My Own Design', 'It Took the Traps', 'Coexistence']),
  S('crypto', 'Wings at Dusk', 'Capt. Fenwick Moss', 'hard',
    { bg: '#2e2a3e', ink: '#e8dcc0', design: 'band', motif: 'moon', h: 0.25, d: 0.18, t: 0.04 },
    ['Too Big for a Bat', 'The Shape on the Chimney', 'Moth or Not', 'Leaving Out a Saucer of Milk']),

  // ---- Physics ----------------------------------------------------------------------------
  S('phys', 'Classical Mechanics for the Clumsy', 'Prof. Talbot Wren', 'easy',
    { bg: '#26405e', ink: '#f2f2e6', design: 'frame', h: 0.28, d: 0.2, t: 0.05 },
    ['Falling Over, Formally', 'Friction Is Your Friend', 'Levers and Long Sticks', 'Pulleys Without Tears', 'Momentum: Why You Can\'t Stop', 'Collisions, Elastic and Otherwise']),
  S('phys', 'Light: A Brief and Bright Account', 'Dr. Esme Calloway', 'medium',
    { bg: '#f0e6c8', ink: '#2a2a40', design: 'band', motif: 'prism', h: 0.24, d: 0.17, t: 0.04 },
    ['Reflection', 'Refraction', 'Rainbows, Unromantically', 'Lenses and Spectacles', 'The Speed Limit']),
  S('phys', 'Thermodynamics and the Cold Cup of Tea', 'H. B. Mallory', 'hard',
    { bg: '#8a3d2c', ink: '#f6e8cc', design: 'corners', motif: 'teacup', h: 0.26, d: 0.18, t: 0.05 },
    ['Heat Goes Where It Likes', 'Entropy Always Wins', 'Engines That Almost Work', 'Absolute Zero (Almost)']),
  S('phys', 'Waves, Wobbles & Vibrations', 'Prof. Ada Kettering', 'medium',
    { bg: '#3a6a8a', ink: '#f4ecd0', design: 'plain', motif: 'wave', h: 0.27, d: 0.19, t: 0.045 },
    ['The Humble Spring', 'Pendulums, Left Alone', 'Sound, and Why the Neighbours Complain', 'Resonance and Wine Glasses', 'Standing Waves', 'The Doppler Effect at Speed']),
  S('phys', 'Gravity, and Other Things That Hold Us Down', 'Prof. Talbot Wren', 'medium',
    { bg: '#5e5a54', ink: '#f2e2b0', design: 'band', motif: 'apple', h: 0.25, d: 0.18, t: 0.04 },
    ['Apples', 'Tides', 'Orbits', 'Falling Gracefully']),

  // ---- Galvanism --------------------------------------------------------------------------------
  S('galv', 'Lightning in a Jar', 'Prof. Bertram Voss', 'easy',
    { bg: '#2a2f3a', ink: '#ffd23f', design: 'frame', h: 0.29, d: 0.2, t: 0.05 },
    ['The Leyden Jar', 'Static, Stroked from Cats', 'Batteries of Lemons', 'The Voltaic Pile', 'Capturing a Storm', 'Storing It Indoors']),
  S('galv', 'Twitching Frog Legs and Other Experiments', 'Signora Lucia Brenta', 'medium',
    { bg: '#4f7a3a', ink: '#fff4d0', design: 'band', motif: 'frog', h: 0.25, d: 0.18, t: 0.045 },
    ['The Frog', 'The Spark', 'The Twitch', 'Larger Frogs', 'A Note on Ethics (Torn Out)']),
  S('galv', 'Coils of Considerable Size', 'Prof. Bertram Voss', 'medium',
    { bg: '#b0602a', ink: '#1e1812', design: 'corners', motif: 'lightning', h: 0.3, d: 0.21, t: 0.055 },
    ['Winding', 'The Spark Gap', 'Arcs Across the Room', 'Rebuilding the Room']),
  S('galv', 'Shocking Etiquette', 'Lady Philippa Crackwell', 'hard',
    { bg: '#e7c6cf', ink: '#4a1f2c', design: 'plain', motif: 'teacup', h: 0.22, d: 0.15, t: 0.04 },
    ['Greeting Guests While Charged', 'Doorknobs and Liability', 'Hair That Stands Up', 'Lightning Rods for the Home', 'Apologising to the Postman']),
  S('galv', 'Conductors and Insulators', 'Signora Lucia Brenta', 'hard',
    { bg: '#7d8a8f', ink: '#141a1c', design: 'band', motif: 'wave', h: 0.26, d: 0.18, t: 0.045 },
    ['Copper', 'Rubber', 'Wet Lab Coats', 'The Assistant (Conductive)']),

  // ---- Anatomy -------------------------------------------------------------------------------------
  S('anat', 'The Body, Room by Room', 'Dr. Amos Pell', 'easy',
    { bg: '#7a2a2a', ink: '#f4ecd0', design: 'frame', h: 0.31, d: 0.21, t: 0.055 },
    ['The Skeleton', 'The Muscles', 'The Heart and Its Plumbing', 'The Lungs', 'Digestion, Regrettably', 'The Nervous System', 'The Skin, Wrapped Up']),
  S('anat', 'Bones: A Field Guide', 'Prof. Hester Crane', 'medium',
    { bg: '#ece3cc', ink: '#3a2e22', design: 'band', motif: 'skull', h: 0.26, d: 0.18, t: 0.045 },
    ['The Skull', 'The Spine', 'Ribs and Sternum', 'Arms and Hands', 'Legs and Feet']),
  S('anat', 'The Hand-Drawn Anatomist', 'Dr. Amos Pell', 'medium',
    { bg: '#3a3530', ink: '#e8dcc0', design: 'corners', motif: 'hand', h: 0.29, d: 0.21, t: 0.04 },
    ['Charcoal and Muscle', 'Sketching the Skull', 'The Hand in Ink', 'Faces from the Inside']),
  S('anat', 'Glands and Their Grievances', 'Dr. Cordelia Spurling', 'hard',
    { bg: '#9e7ab0', ink: '#fff6e8', design: 'plain', motif: 'drop', h: 0.23, d: 0.16, t: 0.04 },
    ['The Thyroid', 'The Adrenals', 'The Pituitary', 'The Mysterious Pineal']),
  S('anat', 'Teeth: A Complete Account', 'Prof. Hester Crane', 'medium',
    { bg: '#3d6f78', ink: '#f8f4e8', design: 'band', motif: 'tooth', h: 0.24, d: 0.17, t: 0.04 },
    ['Incisors', 'Canines', 'Molars', 'Wisdom Teeth', 'Dentures']),

  // ---- Mesmerism ---------------------------------------------------------------------------------------
  S('mesm', 'You Are Getting Very Sleepy', 'Dr. Ottoline Swann', 'easy',
    { bg: '#3a1f4a', ink: '#f0d0ff', design: 'frame', h: 0.27, d: 0.19, t: 0.045 },
    ['The Swinging Watch', 'The Steady Gaze', 'Counting Backwards', 'Suggestions', 'The Trigger Word', 'Waking Them Up Again']),
  S('mesm', 'Mind over Minions', 'Baron Ulrich Dreck', 'medium',
    { bg: '#5a1a1a', ink: '#f2d27a', design: 'band', motif: 'eye', h: 0.28, d: 0.2, t: 0.05 },
    ['Recruitment', 'Obedience', 'Loyalty Under Pressure', 'Minion Morale', 'Mutiny and Its Prevention']),
  S('mesm', 'The Pendulum Papers', 'Dr. Ottoline Swann', 'hard',
    { bg: '#26405e', ink: '#f2f2e6', design: 'corners', motif: 'pendulum', h: 0.27, d: 0.19, t: 0.045 },
    ['Watch It Swing', 'Your Eyelids Feel Heavy', 'Deeper Still', 'On the Count of Three']),
  S('mesm', 'Persuasion for the Unpersuasive', 'Mr. Silas Velvetine', 'medium',
    { bg: '#c9a24a', ink: '#2a1a2e', design: 'plain', motif: 'eye', h: 0.23, d: 0.16, t: 0.04 },
    ['Eye Contact', 'The Voice', 'Making Them Agree', 'Making Them Forget', 'Making Them Forget They Agreed']),
  S('mesm', 'Patterns to Colour In', 'Dr. Ottoline Swann', 'hard',
    { bg: '#f2e6c4', ink: '#2a1e3a', design: 'band', motif: 'rings', h: 0.3, d: 0.22, t: 0.03 },
    ['Spirals', 'Concentric Rings', 'Wavy Lines', 'The Pattern That Stares Back']),

  // ---- Geology -------------------------------------------------------------------------------------------
  S('geo', 'Rocks of the Wider World', 'Dr. Garnet Stubbs', 'easy',
    { bg: '#5a4a3a', ink: '#f0e2c0', design: 'frame', h: 0.28, d: 0.2, t: 0.05 },
    ['Igneous', 'Sedimentary', 'Metamorphic', 'Minerals and Ores', 'Gemstones', 'Meteorites']),
  S('geo', 'The Slow Earth', 'Prof. Morag Inverleith', 'medium',
    { bg: '#8a6a3a', ink: '#fbf0d6', design: 'band', motif: 'mountain', h: 0.26, d: 0.19, t: 0.045 },
    ['Erosion', 'Glaciers', 'Mountains Rising', 'Continental Drift', 'Volcanoes, Eventually']),
  S('geo', 'Crystals Grown at Home', 'Miss Opal Featherstone', 'hard',
    { bg: '#7fb3c9', ink: '#14242c', design: 'corners', motif: 'teacup', h: 0.22, d: 0.15, t: 0.04 },
    ['Geodes on the Windowsill', 'Salt', 'Alum', 'Quartz from the Garden Path']),
  S('geo', 'Fossils, and the Patience They Require', 'Rev. Mildred Coombe', 'medium',
    { bg: '#b49a6a', ink: '#2a2014', design: 'plain', motif: 'shell', h: 0.27, d: 0.19, t: 0.05 },
    ['Ammonites', 'Trilobites', 'Ferns in Stone', 'Fish in Stone', 'The Big Bones', 'Footprints']),
  S('geo', 'Caves, and the People Lost in Them', 'Dr. Garnet Stubbs', 'medium',
    { bg: '#2e3438', ink: '#e8e0c8', design: 'band', motif: 'lantern', h: 0.25, d: 0.18, t: 0.045 },
    ['Stalactites', 'Stalagmites', 'Underground Rivers', 'Finding the Way Out']),

  // ---- Infernal Engineering --------------------------------------------------------------------------------
  S('doom', 'Death Rays for Beginners', 'Prof. Ignatius Krell', 'easy',
    { bg: '#1e1e1e', ink: '#ff5d3a', design: 'frame', h: 0.3, d: 0.21, t: 0.05 },
    ['Focusing the Beam', 'Power Supplies', 'Aiming', 'Missing', 'Hitting the Wrong Thing', 'Insurance Claims']),
  S('doom', 'The Volcano Lair: Design & Upkeep', 'Baroness Hilde von Asch', 'medium',
    { bg: '#8a2a1a', ink: '#ffd9a0', design: 'band', motif: 'mountain', h: 0.31, d: 0.22, t: 0.05 },
    ['Choosing Your Volcano', 'Ventilation', 'Lava Moats', 'Staff Accommodation', 'Evacuation Routes']),
  S('doom', 'Clockwork Menaces', 'Prof. Ignatius Krell', 'medium',
    { bg: '#7a6a3a', ink: '#1a1610', design: 'corners', motif: 'key', h: 0.25, d: 0.18, t: 0.045 },
    ['Springs and Escapements', 'The Walking Machine', 'The Biting Machine', 'Winding It Back Down']),
  S('doom', 'Weather Control for Personal Gain', 'Baroness Hilde von Asch', 'hard',
    { bg: '#5e7a96', ink: '#f4f0e0', design: 'plain', motif: 'cloud', h: 0.26, d: 0.18, t: 0.045 },
    ['Rain on Demand', 'Fog for Cover', 'Hail for Spite', 'Holding a City to Ransom', 'Mild Sunshine, as a Treat']),
  S('doom', 'Moon Bases on a Shoestring', 'Prof. Ignatius Krell', 'hard',
    { bg: '#2a2a48', ink: '#e8e8f0', design: 'band', motif: 'moon', h: 0.24, d: 0.17, t: 0.04 },
    ['Getting There', 'Air', 'The Big Laser', 'Getting Back (Optional)']),

  // ---- Borrowed from the village library and never returned --------------------------------------------------
  S('overdue', 'The Marmalade Murders', 'Edwina Pocklington', 'medium',
    { bg: '#e07a1f', ink: '#2a1408', design: 'band', motif: 'jar', h: 0.2, d: 0.13, t: 0.035 },
    ['A Sticky End', 'Thick Cut', 'Seville', 'The Last Jar']),
  S('overdue', 'Knitting for Large Pets', 'Mrs. June Blenkinsop', 'medium',
    { bg: '#e7a6b8', ink: '#3a1a28', design: 'corners', motif: 'yarn', h: 0.24, d: 0.19, t: 0.03 },
    ['Cardigans for Dogs', 'Scarves for Ponies', 'Socks for Something Bigger']),
  S('overdue', 'Her Heart, His Laboratory', 'Rosalind Devereux', 'hard',
    { bg: '#b0234a', ink: '#ffe6ee', design: 'frame', motif: 'heart', h: 0.2, d: 0.13, t: 0.035 },
    ['Sparks', 'Chemistry', 'Equilibrium']),
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const roman = (n) => ROMAN[n] ?? String(n + 1);

// Small deterministic jitter so volumes of a series aren't identical bricks.
function jitter(a, b) {
  let h = (a * 2654435761 + b * 40503) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return ((h >>> 8) & 0xffff) / 0xffff;
}

// Books read as solid volumes on the shelf, not pamphlets.
const THICK = 1.65;

// Every book. `id` is its index here; `series` and `vol` (0-based) say where it goes.
export const BOOKS = [];
SERIES.forEach((s, si) => {
  s.id = si;
  s.fieldIdx = FIELDS.findIndex((f) => f.id === s.field);
  s.books = [];
  s.vols.forEach((sub, v) => {
    const b = {
      id: BOOKS.length,
      series: si,
      vol: v,
      field: s.fieldIdx,
      sub,
      h: s.look.h,
      d: s.look.d,
      t: Math.round((s.look.t * THICK * (0.82 + 0.36 * jitter(si, v))) * 1000) / 1000,
    };
    BOOKS.push(b);
    s.books.push(b.id);
  });
});

// Series on each field's bookcase, top shelf first.
export const FIELD_SERIES = FIELDS.map((_, f) => SERIES.filter((s) => s.fieldIdx === f).map((s) => s.id));
