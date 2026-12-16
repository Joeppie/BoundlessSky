// The cheats menu's actions — pure state mutations for testing (docs/
// LIMITS.md: a testing tool, not reference behavior). The menu itself is
// src/ui/CheatMenuScreen.ts; every action here is a function the tests can
// call without a DOM.
//
// The reputation action writes two places, on purpose:
//   - the live Politics (the shop screens' service gate reads it), and
//   - the governments map's seeded `initialPlayerReputation` — the seed every
//     future Politics is built from (the flight view constructs one per
//     system entry, FlightScreen.ts:970), so a reputation cheat survives into
//     the fleet logic of the next system instead of dying with the screen.
//
// The raiding action reports, it does not spawn: the live sky belongs to the
// flight view (src/ui/FlightScreen.ts + Traffic.ts, owned elsewhere — no
// public entry point reaches them from here). What it reports is the
// reference's entry-roll arithmetic (Engine.cpp:1582-1595) computed with the
// fleet layer's public functions, so the tester can see exactly what the next
// system entry will roll — and a raid fires on entry once a raiding
// government's reputation is driven below zero (the reputation action's
// seed write is what makes that stick).
//
// SPEC-0044 adds three actions: set the date (applyCheat's 'date' —
// validated, set, reported), warp to a system (resolveWarpTarget validates
// the name against the loaded universe; the jump itself is
// Game.debugWarpToSystem's wiring through the existing entry path), and
// reveal the map (the session-scoped flag below).

import type { PlayerInfo } from './PlayerInfo';
import { licenseRoot } from './PlayerInfo';
import type { Ship } from './Ship';
import type { Politics } from './Politics';
import { PLAYER_GOVERNMENT } from './Politics';
import type { GovernmentInfo } from '../data/GovernmentData';
import { raidFleetsFor, raidAttraction } from './Fleets';
import { loadSystem } from '../data/SystemData';
import { loadFleetDefinitions } from '../data/FleetData';
import { Date as GameDate } from '../util/Date';
import { loadUniverse, type UniverseEntry } from '../data/UniverseData';
import { isEdenSystem } from './Eden';
import { isDebugCheatsEnabled } from './DebugCheats';

export type CheatAction =
  | { kind: 'credits'; amount: number }
  | { kind: 'reputation'; government: string; value: number }
  | { kind: 'license'; license: string; grant: boolean }
  | { kind: 'ship'; model: Ship; givenName: string }
  | { kind: 'date'; day: number; month: number; year: number };

export interface CheatResult {
  ok: boolean;
  // The one-line report the menu shows (plain wording, no game flavor).
  message: string;
}

// Apply one cheat action to the player (and, for reputation, the politics).
// Pure with respect to everything the action does not name: credits move only
// by `amount`, reputation only for `government`, a license only for its own
// root, a ship only joins the fleet.
export function applyCheat(
  player: PlayerInfo,
  politics: Politics,
  action: CheatAction,
  governments?: Map<string, GovernmentInfo>,
): CheatResult {
  switch (action.kind) {
    case 'credits': {
      // Any integer — negative amounts drain the account for testing refusals.
      player.account.credits += action.amount;
      return {
        ok: true,
        message: `Credits: ${player.account.credits.toLocaleString('en-US')}.`,
      };
    }
    case 'reputation': {
      const name = action.government.trim();
      if (!name) return { ok: false, message: 'Name a government.' };
      politics.setReputation(name, action.value);
      const gov = governments?.get(name);
      if (gov) gov.initialPlayerReputation = action.value;
      const display = gov?.displayName ?? name;
      return {
        ok: true,
        message: `Reputation with ${display} set to ${action.value}. `
          + 'Applies now and to the fleet logic of future system entries.',
      };
    }
    case 'license': {
      // Accept the root ("Navy") or the outfit name ("Navy License") — the
      // license is recorded under its root either way (PlayerInfo's
      // "license: <root>" condition).
      const typed = action.license.trim();
      const root = typed ? (licenseRoot(typed) ?? typed) : '';
      if (!root) return { ok: false, message: 'Name a license.' };
      if (action.grant) {
        player.addLicense(root);
        return { ok: true, message: `License granted: ${root}.` };
      }
      player.removeLicense(root);
      return { ok: true, message: `License revoked: ${root}.` };
    }
    case 'ship': {
      if (!action.model.isValid) {
        return { ok: false, message: 'That ship model is not in the catalog.' };
      }
      const owned = player.grantShip(action.model, action.givenName.trim());
      return { ok: true, message: `Added ${owned.givenName} (${action.model.name}) to your fleet.` };
    }
    case 'date': {
      // SPEC-0044: the date cheat. Validation mirrors util/Date's own day
      // count (the leap rule in advance: !(year % 4) - !(year % 100) +
      // !(year % 400)); an invalid date changes nothing (REQ-0044.2).
      if (!Number.isInteger(action.day) || !Number.isInteger(action.month)
        || !Number.isInteger(action.year)) {
        return { ok: false, message: 'Enter whole numbers for day, month and year.' };
      }
      if (action.month < 1 || action.month > 12) {
        return { ok: false, message: 'The month must be 1 through 12.' };
      }
      const isLeap = (y: number) =>
        (y % 4 === 0 ? 1 : 0) - (y % 100 === 0 ? 1 : 0) + (y % 400 === 0 ? 1 : 0);
      const daysInMonth = [31, 28 + isLeap(action.year), 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (action.day < 1 || action.day > daysInMonth[action.month - 1]) {
        return {
          ok: false,
          message: `The day must be 1 through ${daysInMonth[action.month - 1]} in that month.`,
        };
      }
      if (player.date) {
        player.date.day = action.day;
        player.date.month = action.month;
        player.date.year = action.year;
      } else {
        player.date = new GameDate(action.day, action.month, action.year);
      }
      return { ok: true, message: `Date set to ${player.date.toString()}.` };
    }
  }
}

// --- the debug menu's other two actions (SPEC-0044) --------------------------

// The F2 gate (SPEC-0046 REQ-0046.3): the cheat menu exists only while the
// cheats flag is on — the Player Info panel's checkbox. Game binds F2 through
// this helper (Game.toggleCheatMenu), so the flag off makes F2 inert: the
// menu neither opens nor is created.
export function cheatMenuAllowed(): boolean {
  return isDebugCheatsEnabled();
}

// The map-reveal flag — session-scoped module state: off by default, off
// again on page reload ("temporarily", the owner's ask). MapScreen reads
// isDebugMapRevealed() at render time; the cheats menu toggles it. Not player
// state: it never rides a save.
let debugMapRevealed = false;

export function isDebugMapRevealed(): boolean {
  return debugMapRevealed;
}

export function setDebugMapRevealed(on: boolean): void {
  debugMapRevealed = on;
}

// The warp cheat's validation — the entered name against the loaded universe
// index (loadUniverse, the index the map charts from): any system the world
// layer resolves passes, no hardcoded list, so a system another layer
// registers (a hidden test system, for one) works once the world layer
// carries it (REQ-0044.3). The jump itself is the app's wiring —
// Game.debugWarpToSystem — which the menu runs after this validates (the
// loader is a parameter so the unit tests inject a fixture; REQ-0044.5
// covers the refusals).
export async function resolveWarpTarget(
  name: string,
  load: (onWarn?: (message: string) => void) => Promise<Map<string, UniverseEntry>> = loadUniverse,
): Promise<CheatResult> {
  const system = name.trim();
  if (!system) return { ok: false, message: 'Name a system.' };
  let universe: Map<string, UniverseEntry>;
  try {
    universe = await load((message) => console.warn(message));
  } catch {
    return { ok: false, message: 'The universe index failed to load — try again.' };
  }
  // The debug exemption (SPEC-0045): Eden is never charted — it is kept out
  // of the universe index by design — so the validation carries its name
  // past the index test. The jump itself resolves through loadSystem, which
  // carries the synthetic system.
  if (!universe.has(system) && !isEdenSystem(system)) {
    return { ok: false, message: `"${system}" is not a system in the loaded universe.` };
  }
  return { ok: true, message: `Warping to ${system}.` };
}

// The raiding-party report for the cheat menu: what the current system's raid
// fleets will roll, under the reference's entry arithmetic (Engine.cpp:1582-
// 1595) with the fleet layer's public functions (Fleets.ts raidFleetsFor /
// raidAttraction). One line per raid fleet.
export async function raidStatus(
  player: PlayerInfo,
  politics: Politics,
  governments: Map<string, GovernmentInfo>,
): Promise<string[]> {
  const systemName = player.systemName;
  if (!systemName) return ['No system to check — start a pilot first.'];
  const [system, defs] = await Promise.all([
    loadSystem(systemName, (m) => console.warn(m), () => null),
    loadFleetDefinitions((m) => console.warn(m)),
  ]);
  const raids = raidFleetsFor(system.raidFleets, governments, system.government);
  if (raids.length === 0) {
    return [`No raiding fleets: ${systemName} and its government send none.`];
  }
  // The player's fleet attraction — the cargo-space sum (Ship.cpp:5822), the
  // same formula the flight view feeds the tick (FlightScreen.ts:986-989;
  // copied here because the live tick is private to the flight view).
  const attraction = player.ships.reduce(
    (sum, owned) => sum + Math.max(0, 0.4 * Math.sqrt(owned.model.cargoSpace) - 1.8),
    0,
  );
  const lines: string[] = [];
  for (const raid of raids) {
    const def = defs.get(raid.name);
    const govName = def?.government ?? raid.name;
    const display = governments.get(govName)?.displayName ?? govName;
    if (!politics.isEnemy(govName, PLAYER_GOVERNMENT)) {
      lines.push(`${display} raiding party: no rolls — you are not its enemy.`);
      continue;
    }
    const chance = raidAttraction(politics, raid, defs, attraction);
    if (chance <= 0) {
      lines.push(
        `${display} raiding party: no rolls — your fleet's attraction (${attraction.toFixed(1)}) `
        + `is outside the fleet's band (${raid.minAttraction}-${raid.maxAttraction}).`,
      );
      continue;
    }
    lines.push(
      `${display} raiding party: attraction ${chance.toFixed(3)} per roll, `
      + 'rolled ten times on each system entry.',
    );
  }
  return lines;
}
