// A mission timer — a port of the reference's MissionTimer
// (endless-sky/source/MissionTimer.h/.cpp): a frame-based countdown attached
// to a mission, gated on activation requirements, that fires its actions when
// the wait time runs up.
//
// The grammar (MissionTimer.cpp:56-158, via Mission.cpp:348-349's `timer`
// key): `timer <frames> [randomFrames]` — waitTime is the base frame count,
// randomWaitTime the maximum random addition, max(1, the second value)
// (:65-67). At Instantiate the reference adds Random::Int(randomWaitTime)
// to waitTime (MissionTimer.cpp:239-242; Random::Int(upper) is uniform over
// [0, upper) — Random.cpp:77-84); instantiate() mirrors that with the
// codebase's Math.random injection pattern (Weapons.ts takes `rand: () =>
// number` the same way). The intro pool carries no timer missions; the two
// timer missions in the tree (sheragi/archaeology missions.txt:344,
// wanderer/wanderers middle.txt:644) both carry a random component.
//
// Sub-keys: `elapsed` (save/load only — :74-75), `optional` (:76-77),
// `pause when inactive` (:78-79), `activation requirements` (:80-133 —
// `idle [maxSpeed]` :88-98 with the default threshold 25 = speed 5²,
// MissionTimer.h:95, `peaceful` :99-100, `cloaked`/`uncloaked` :101-118,
// `solo` :119-120, `system <name>` :121-129), `on timeup` / `on
// deactivation` actions (:134-143, parsed through the existing GameAction),
// and `triggered actions` (:144-154 — the data's way of pre-marking a
// trigger as already fired).
//
// Requirements this build cannot evaluate, recorded rather than faked:
//   - cloaked/uncloaked (MissionTimer.cpp:364-367) check the flagship's
//     cloak state. This build has no cloaking device (docs/LIMITS.md), so
//     the ship is always uncloaked: `uncloaked` is trivially satisfied and
//     `cloaked` never is — the honest reduction of a player without a cloak
//     outfit, which is every player here. No timer mission in the data tree
//     uses `cloaked` (measured 2026-12-06; Sad Archie uses `uncloaked`).
//   - solo (MissionTimer.cpp:327-339) counts the player's fleet ships that
//     are in the same system, not parked and not destroyed. The escort
//     mechanic it rides on is absent here: owned ships carry no per-ship
//     system or parked state (PlayerInfo.ts OwnedShip), and the flight view
//     has no escorts or fighter bays — so the requirement is always
//     satisfied. No timer mission in the data tree uses `solo`.
//   - The reference's LocationFilter form of `system` (a `system` node with
//     children, :125-126) is not modeled (no LocationFilter port yet —
//     gap #3/#4); it warns at parse. Both data missions use `system <name>`.
//
// Step (:281-311): skipped while the timer is complete; the reference also
// skips it without a flagship (:286-288) and while the ship is zoomed or in
// hyperspace (:289-292 — Zoom() != 1 detects the landing/takeoff phase,
// Ship::SetPlanet sets zoom = !planet, Ship.cpp:1831-1835; those are view
// states, gated by the caller — FlightScreen.stepMissionTimers). Otherwise:
// CanActivate false → Deactivate; else isActive, elapsed++, and at
// elapsed >= waitTime the on-timeup action fires and the timer completes
// (:301-310). Expiry never fails the mission — it fires the action and marks
// complete; a NON-OPTIONAL timer gates the mission's completion
// (Mission::IsSatisfied, Mission.cpp:1126-1129 — folded into
// Mission.isSatisfiedNow).
//
// The reference steps timers once per UI frame while the flight panel is
// active and the engine unpaused (MainPanel.cpp:129-130 →
// PlayerInfo::StepMissionTimers, PlayerInfo.cpp:4989-4993 — the active
// missions only → Mission::StepTimers, Mission.cpp:1402-1406). This build's
// hook is the 60 Hz flight loop (FlightScreen.advanceOneStep).
//
// Save (:162-218): completed timers are not serialized (so they no longer
// gate after load) and elapsed persists; see SaveLoad.ts's missionTimers.
// The reference also round-trips the fired-trigger set (:201-213); this
// model's save carries elapsed/completion only — no mission in the data tree
// uses `triggered actions` or `on deactivation` (measured 2026-12-06).
//
// Actions: the reference validates and instantiates a timer's actions at
// Instantiate (:244-260). This model parses actions once at parse time and
// applies them directly — the same path the mission's own on-accept /
// on-complete actions take (Mission.ts:372-386) — so instantiate() carries
// only the random variance. A timer action's `conversation` / `dialog`
// content (what both data missions carry) parses through the GameAction's
// MissionAction-level keys (GameAction.ts — the grammar is modeled, no
// condition-assignment warning), and a fired action carries its content to
// the display path as a TimerFire below.

import type { DataNode } from '../data/DataNode.ts';
import type { ConditionsStore } from './ConditionsStore.ts';
import { GameAction } from './GameAction.ts';

// The default idle speed threshold — the square of 5, the reference's
// idleMaxSpeed default (MissionTimer.h:95), compared against the flagship's
// squared velocity (MissionTimer.cpp:348).
export const DEFAULT_IDLE_MAX_SPEED = 25;

// The trigger a timer action fired on — the reference's TimerTrigger
// (MissionTimer.h:44-47: TIMEUP and DEACTIVATION).
export type TimerFireTrigger = 'timeup' | 'deactivation';

// What a fired timer action carries to the display path — the reference's
// MissionTimer::Step fires the action's MissionAction::Do
// (MissionTimer.cpp:304-310), which pushes the action's conversation panel
// or dialog text (MissionAction.cpp:319-354 — conversation first, dialog
// second) before the GameAction half runs (action.Do, :356). The fire
// carries the action: its conversation/dialog fields ARE the display
// content, and the GameAction half has run through the player by the time
// the fire returns. The reference fires ungated — no CanBeDone check at
// :306-308 — and so does this model.
export interface TimerFire {
  trigger: TimerFireTrigger;
  action: GameAction;
}

// The flight state the activation requirements read, built by the caller
// (FlightScreen.stepMissionTimers) once per engine step.
export interface TimerActivationContext {
  // The flagship's current system name — the reference's
  // flagship->GetSystem() (MissionTimer.cpp:322). Null when the ship is in
  // no system.
  systemName: string | null;
  // The movement commands of this step — the reference's Ship::IsThrusting /
  // IsSteering / IsReversing: the flags DoMovement raises from the movement
  // commands (Ship.cpp:5552-5590 — isSteering at :5563, isThrusting at
  // :5584, isReversing at :5585) and StepFlags clears every step
  // (Ship.cpp:4781-4787), so they describe the current step only. The
  // reference's energy clamp on the turn command (maxTurnThrottle,
  // Ship.cpp:5555-5562) is not modeled — any non-zero turn counts.
  thrusting: boolean;
  steering: boolean;
  reversing: boolean;
  // The square of the flagship's speed — Ship::Velocity().LengthSquared()
  // (MissionTimer.cpp:348), in (units per step)².
  velocitySquared: number;
  // Whether a non-special weapon fired this step — the reference's peaceful
  // check (MissionTimer.cpp:352-362) fails on any hardpoint that is not
  // special (Hardpoint::IsSpecial: anti-missile or tractor beam,
  // Hardpoint.cpp:188-193) and WasFiring (fired in the step, Hardpoint.cpp:
  // 227-230, :248, :503 — armament.Step copies isFiring after the fire
  // pass, so WasFiring at timer-step time is this step's firing). The
  // flight view answers it as one boolean over the player's weapon system.
  // Divergence: the reference keeps a weapon's firing state alive across its
  // burst-reload window (Hardpoint.cpp:255-259); this signal is per-step.
  nonSpecialWeaponFired: boolean;
}

// The player surface a fired timer action applies against — PlayerInfo
// satisfies it structurally (applyGameAction credits the payment and runs
// the logs and conditions, the reference's GameAction::Do).
export interface TimerActionPlayer {
  applyGameAction(action: GameAction): void;
}

export class MissionTimer {
  // The base frames to wait, with the optional maximum random added value
  // (MissionTimer.h:82-83). randomWaitTime is max(1, the data's second
  // value) when present (MissionTimer.cpp:66-67); 0 means no variance.
  waitTime = 0;
  randomWaitTime = 0;
  // The frames elapsed while the timer is active (timeElapsed,
  // MissionTimer.h:115).
  elapsed = 0;
  // `optional` (:76-77, IsOptional :267-270): an optional timer gates
  // nothing — Mission::IsSatisfied only requires the non-optional ones
  // (Mission.cpp:1126-1129).
  optional = false;
  // `pause when inactive` (:78-79): deactivation keeps the elapsed count
  // instead of resetting it (Deactivate, :381-383).
  pauses = false;

  // --- activation requirements (MissionTimer.cpp:80-133) -------------------

  // Whether any requirement below must be checked (hasRequirements, :82) —
  // a timer with no requirements is always active (CanActivate :317-319).
  hasRequirements = false;
  requireIdle = false;
  // The square of the idle speed threshold (idleMaxSpeed, MissionTimer.h:
  // 94-95): the reference squares the data's max speed at parse (:93-97).
  idleMaxSpeed = DEFAULT_IDLE_MAX_SPEED;
  requirePeaceful = false;
  // Recorded, never evaluated — see the header's cloaked/uncloaked note.
  requireCloaked = false;
  requireUncloaked = false;
  // Recorded, never evaluated — see the header's solo note.
  requireSolo = false;
  // The system the timer is for (`system <name>`, :121-124); '' = no filter.
  system = '';

  // --- actions --------------------------------------------------------------

  // The actions the triggers run (:134-143) — parsed through the existing
  // GameAction, applied by the player when they fire.
  onTimeup: GameAction | null = null;
  onDeactivation: GameAction | null = null;
  // The reference's triggeredActions set (MissionTimer.h:112): the triggers
  // whose action has already fired. The data's `triggered actions` block
  // pre-inserts DEACTIVATION (:144-154); Deactivate fires the on-
  // deactivation action only on the first insert (:386-391 — insert().second).
  deactivationTriggered = false;

  // --- runtime state ---------------------------------------------------------

  // Set to true when all the conditions are met for the timer to count down
  // (isActive, MissionTimer.h:117) — Deactivate is a no-op while false
  // (:376-378).
  isActive = false;
  // Set to true once the timer has run to completion (isComplete,
  // MissionTimer.h:119).
  complete = false;

  // Whether the timer counts toward the mission's completion — the
  // reference's IsOptional inverse (Mission.cpp:1126-1129 gates on exactly
  // this).
  gatesCompletion(): boolean {
    return !this.optional;
  }

  // The reference's Instantiate (:222-263), reduced: the random variance of
  // the wait time (:239-242). The reference's action validation and
  // instantiation (:244-260) have no counterpart here — the actions are
  // parsed once and applied directly (see the header). `rand` is the
  // injected random source (the codebase's pattern — Weapons.ts); the
  // reference draws from Random::Int (Random.cpp:77-84), uniform over
  // [0, upper), which Math.floor(Math.random() * n) mirrors (both yield
  // [0, n-1] for integer n).
  instantiate(rand: () => number = Math.random): MissionTimer {
    const result = new MissionTimer();
    result.waitTime = this.waitTime;
    result.randomWaitTime = this.randomWaitTime;
    result.elapsed = this.elapsed;
    result.optional = this.optional;
    result.pauses = this.pauses;
    result.hasRequirements = this.hasRequirements;
    result.requireIdle = this.requireIdle;
    result.idleMaxSpeed = this.idleMaxSpeed;
    result.requirePeaceful = this.requirePeaceful;
    result.requireCloaked = this.requireCloaked;
    result.requireUncloaked = this.requireUncloaked;
    result.requireSolo = this.requireSolo;
    result.system = this.system;
    result.onTimeup = this.onTimeup;
    result.onDeactivation = this.onDeactivation;
    result.deactivationTriggered = this.deactivationTriggered;
    // Calculate the random variance to the wait time (:239-242).
    if (this.randomWaitTime)
      result.waitTime += Math.floor(rand() * this.randomWaitTime);
    return result;
  }

  // The reference's Step (MissionTimer.cpp:281-311). The skips the
  // reference reads off the ship — no flagship (:286-288), zoomed or
  // hyperspacing (:289-292) — are view states the caller gates before
  // stepping (FlightScreen.stepMissionTimers); the complete check stays
  // here (:283-284). Returns what fired, for the display path (TimerFire).
  step(ctx: TimerActivationContext, player: TimerActionPlayer): TimerFire | null {
    if (this.complete) return null;
    if (!this.canActivate(ctx))
      return this.deactivate(player);
    // This timer is now active and should advance its counter by 1 tick.
    // If the full wait time has elapsed, this timer is complete (:301-310).
    this.isActive = true;
    this.elapsed += 1;
    if (this.elapsed >= this.waitTime) {
      this.complete = true;
      return this.fire('timeup', player);
    }
    return null;
  }

  // Fire a trigger's action: the GameAction half runs through the player
  // (the reference's action.Do, MissionAction.cpp:356), and the fire
  // carries the action so the caller can display its conversation/dialog
  // (the reference pushes the panels before the half runs —
  // MissionAction.cpp:319-354; the queue order is the caller's).
  private fire(trigger: TimerFireTrigger, player: TimerActionPlayer): TimerFire | null {
    const action = trigger === 'timeup' ? this.onTimeup : this.onDeactivation;
    if (!action) return null;
    player.applyGameAction(action);
    return { trigger, action };
  }

  // The reference's CanActivate (MissionTimer.cpp:315-370).
  canActivate(ctx: TimerActivationContext): boolean {
    // If this timer has no requirements to check, then it should be active
    // (:317-319).
    if (!this.hasRequirements) return true;
    // Does the player's system match the system filter? (:321-325 — the
    // LocationFilter form is not parsed; see the header.)
    if (this.system && ctx.systemName !== this.system) return false;
    // solo (:327-339): recorded, always satisfied — no escort mechanic
    // (see the header).
    // Does this timer require that the player is idle? (:341-350)
    if (this.requireIdle) {
      // The player can't be sending movement commands...
      if (ctx.thrusting || ctx.steering || ctx.reversing) return false;
      // ...and their ship's velocity must be below the max speed threshold.
      if (ctx.velocitySquared > this.idleMaxSpeed) return false;
    }
    // Does this timer require that the player is peaceful? (:352-362 —
    // special weapons like anti-missile turrets do not count against the
    // player; the caller filters them out of the signal.)
    if (this.requirePeaceful && ctx.nonSpecialWeaponFired) return false;
    // The cloak check (:364-367): this build has no cloaking device — the
    // ship is always uncloaked, so `uncloaked` passes trivially and
    // `cloaked` never does (see the header).
    if (this.requireCloaked) return false;
    return true;
  }

  // The reference's Deactivate (MissionTimer.cpp:374-391). Returns what
  // fired, for the display path (TimerFire).
  deactivate(player: TimerActionPlayer): TimerFire | null {
    // If the timer wasn't active the frame before, don't do anything
    // (:376-378).
    if (!this.isActive) return null;
    this.isActive = false;
    // Reset the timer if it isn't set to pause when deactivated (:381-383).
    if (!this.pauses) this.elapsed = 0;
    // Perform the DEACTIVATION action, if there is one, assuming it hasn't
    // fired yet (:385-391 — the reference's triggeredActions.insert().second).
    if (!this.deactivationTriggered) {
      this.deactivationTriggered = true;
      return this.fire('deactivation', player);
    }
    return null;
  }
}

// Parse a `timer <frames> [randomFrames]` node — the reference's
// MissionTimer::Load (MissionTimer.cpp:56-158). Returns null for a node
// without a value, like the reference's trace-and-return (:59-63); the
// caller (Mission.parseMission) guards the key with hasValue anyway
// (Mission.cpp:348).
export function parseMissionTimer(
  node: DataNode,
  conditions: ConditionsStore,
  onWarn?: (message: string) => void,
): MissionTimer | null {
  if (node.getSize() < 2) {
    onWarn?.(`timer node has no value at line ${node.lineNumber}`);
    return null;
  }
  const timer = new MissionTimer();
  timer.waitTime = node.value(1);
  if (node.getSize() > 2) timer.randomWaitTime = Math.max(1, node.value(2));

  for (const child of node.children) {
    const key = child.tokenOr(0);
    const hasValue = child.getSize() >= 2;

    if (key === 'elapsed' && hasValue) {
      // Save/load only (:74-75) — this model restores it through the save
      // blob (SaveLoad.ts missionTimers) rather than a data re-parse.
      timer.elapsed = child.value(1);
    } else if (key === 'optional') {
      timer.optional = true;
    } else if (key === 'pause when inactive') {
      timer.pauses = true;
    } else if (key === 'activation requirements' && child.hasChildren()) {
      timer.hasRequirements = true;
      for (const grand of child.children) {
        const grandKey = grand.tokenOr(0);
        const grandHasValue = grand.getSize() >= 2;
        if (grandKey === 'idle') {
          timer.requireIdle = true;
          if (grandHasValue) {
            // Square the max speed here so it compares directly against the
            // squared velocity (:91-97).
            const maxSpeed = grand.value(1);
            timer.idleMaxSpeed = maxSpeed * maxSpeed;
          }
        } else if (grandKey === 'peaceful') {
          timer.requirePeaceful = true;
        } else if (grandKey === 'cloaked') {
          timer.requireCloaked = true;
          if (timer.requireUncloaked) {
            timer.requireUncloaked = false;
            onWarn?.(`timer at line ${node.lineNumber}: disabling previously declared "uncloaked" requirement`);
          }
        } else if (grandKey === 'uncloaked') {
          timer.requireUncloaked = true;
          if (timer.requireCloaked) {
            timer.requireCloaked = false;
            onWarn?.(`timer at line ${node.lineNumber}: disabling previously declared "cloaked" requirement`);
          }
        } else if (grandKey === 'solo') {
          timer.requireSolo = true;
        } else if (grandKey === 'system') {
          if (grandHasValue) {
            timer.system = grand.token(1);
          } else if (grand.hasChildren()) {
            onWarn?.(`timer at line ${node.lineNumber}: the system LocationFilter form is not modeled`);
          } else {
            onWarn?.(`timer at line ${node.lineNumber}: skipping unrecognized attribute: system`);
          }
        } else {
          onWarn?.(`timer at line ${node.lineNumber}: skipping unrecognized attribute: ${grandKey}`);
        }
      }
    } else if (key === 'on' && hasValue) {
      const trigger = child.token(1);
      if (trigger === 'timeup') {
        timer.onTimeup = GameAction.parse(child, conditions, onWarn);
      } else if (trigger === 'deactivation') {
        timer.onDeactivation = GameAction.parse(child, conditions, onWarn);
      } else {
        onWarn?.(`timer at line ${node.lineNumber}: skipping unrecognized attribute: on ${trigger}`);
      }
    } else if (key === 'triggered actions') {
      for (const grand of child.children) {
        if (grand.tokenOr(0) === 'deactivation') {
          timer.deactivationTriggered = true;
        } else {
          onWarn?.(`timer at line ${node.lineNumber}: skipping unrecognized attribute: ${grand.tokenOr(0)}`);
        }
      }
    } else {
      onWarn?.(`timer at line ${node.lineNumber}: skipping unrecognized attribute: ${key}`);
    }
  }
  return timer;
}

