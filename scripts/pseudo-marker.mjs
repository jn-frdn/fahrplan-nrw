// Shared by scripts/pseudo-locale.ts (which pads pseudo messages with this filler) and
// scripts/assert-not-pseudo.mjs (which refuses a site that contains it). Plain JS so the
// assert script runs with bare `node`.

/** Breakable filler, already accented, so padding never looks like hard-coded text. */
export const FILLER = 'ĺóŕéɱ íþšúɱ đóĺóŕ šíţ áɱéţ çóñšéçţéţúŕ áđíþíšçíñĝ éĺíţ šéđ đó éíúšɱóđ';

/** Found in every pseudo build (messages of 15+ letters and the marker asset), never in real text. */
export const PSEUDO_MARKER = FILLER.slice(0, 11);
