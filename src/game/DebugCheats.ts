// The cheats flag — the debug session switch the owner asked for (SPEC-0046,
// 2026-12-16): "make a checkbox that says 'cheats' and that determines whether
// or not that wormhole or the other options appear".
//
// Session state, not player state (recorded in SPEC-0046 Interpretations): the
// flag is module state like Cheats.ts's debugMapRevealed — off by default, off
// again on page reload, never written into a save. A debug tool that rode a
// save would leak into ordinary play, and no save rider keeps every existing
// save backward-compatible with no migration.
//
// Readers: the Eden wormhole's presence (src/game/Eden.ts), the Holeb
// destination-end injection (src/data/SystemData.ts), the F2 cheat-menu gate
// (src/game/Cheats.ts cheatMenuAllowed, bound in src/app/Game.ts). Writer: the
// Player Info panel's "Cheats" checkbox (src/ui/PlayerInfoScreen.ts) and the
// Eden test scenario's start (src/app/Game.ts — the scenario turns it on).

let cheatsEnabled = false;

export function isDebugCheatsEnabled(): boolean {
  return cheatsEnabled;
}

export function setDebugCheatsEnabled(on: boolean): void {
  cheatsEnabled = on;
}