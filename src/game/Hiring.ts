// The hiring surface's math — the reference's HiringPanel (endless-sky/
// source/HiringPanel.cpp) at the game level (SPEC-0043): the stats the
// panel's Draw reads (HiringPanel.cpp:47-100) and the flagship's crew move
// (KeyDown, :106-137 — Ship::AddCrew, Ship.cpp:3711-3714).
//
// Reductions (documented in SPEC-0043's Deviations): the fleet sums ride
// every owned ship (no parking model — the reference skips parked ships);
// a ship's crew starts at its required crew (the reference's Ship::Recharge
// tops crew up to RequiredCrew on every landing, Ship.cpp:3264-3266, and the
// panel only opens landed); `Ship::RequiredCrew`'s mandatory-crew and
// automaton terms are not modeled — the stats floor the parsed attribute at
// 1, the reference's non-automaton branch (Ship.cpp:3688-3696).

import type { PlayerInfo, OwnedShip } from './PlayerInfo';

// HiringPanel.cpp:89 — the reference's daily pay per crew member.
export const DAILY_SALARY = 100;

// The panel's stats (HiringPanel.cpp:54-100): the flagship's and the fleet's
// bunks / required / extra / unused, the passengers, the two salary terms
// and the hire/fire bounds.
export interface HiringStats {
  flagshipBunks: number;
  flagshipRequired: number;
  flagshipExtra: number;
  flagshipUnused: number;
  fleetBunks: number;
  fleetRequired: number;
  fleetUnused: number;
  passengers: number;
  // The daily salary: 100 per required crew beyond the flagship's own
  // (:91 — the reference subtracts the flagship's share), plus 100 per extra
  // flagship crew member (:92).
  salaryRequired: number;
  salaryExtra: number;
  maxHire: number;
  maxFire: number;
  canHire: boolean;
  canFire: boolean;
}

// The reference's Ship::RequiredCrew (Ship.cpp:3688-3696), non-automaton
// branch: every ship needs at least one crew member.
export function requiredCrewOf(player: PlayerInfo, owned: OwnedShip): number {
  return Math.max(1, player.ownedShipAttribute(owned, 'required crew'));
}

// HiringPanel::Draw (:47-100) — null when the player has no flagship (the
// panel's KeyDown refuses without one, :106-108; the stats read the fleet's
// ships[0] as the flagship, this build's flagship()).
export function hiringStats(player: PlayerInfo): HiringStats | null {
  const flagship = player.flagship();
  if (!flagship) return null;

  const flagshipBunks = player.ownedShipAttribute(flagship, 'bunks');
  const flagshipRequired = requiredCrewOf(player, flagship);
  const flagshipExtra = flagship.crew - flagshipRequired;
  const flagshipUnused = flagshipBunks - flagship.crew;

  let fleetBunks = 0;
  let fleetRequired = 0;
  for (const ship of player.ships) {
    fleetBunks += player.ownedShipAttribute(ship, 'bunks');
    fleetRequired += requiredCrewOf(player, ship);
  }
  const passengers = player.cargo.passengersCount();
  const fleetUnused = fleetBunks - fleetRequired - flagshipExtra;

  const salaryRequired = DAILY_SALARY * (fleetRequired - 1);
  const salaryExtra = DAILY_SALARY * flagshipExtra;

  const maxFire = Math.max(flagshipExtra, 0);
  const maxHire = Math.max(Math.min(flagshipUnused, fleetUnused - passengers), 0);

  return {
    flagshipBunks,
    flagshipRequired,
    flagshipExtra,
    flagshipUnused,
    fleetBunks,
    fleetRequired,
    fleetUnused,
    passengers,
    salaryRequired,
    salaryExtra,
    maxHire,
    maxFire,
    canHire: maxHire > 0,
    canFire: maxFire > 0,
  };
}

// The flagship's crew move — Ship::AddCrew (Ship.cpp:3711-3714): the count
// is added, clamped to the bunks. The panel's hire/fire caps the amount
// (min(maxHire/maxFire, Modifier()) — HiringPanel.cpp:126-131); the cap
// lives with the caller.
export function addShipCrew(owned: OwnedShip, count: number): void {
  owned.crew = Math.min(owned.crew + count, owned.model.bunks);
}