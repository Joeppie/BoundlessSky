// The audio module — plays the reference's UI sounds through Web Audio.
//
// Faithful to the reference's UI sounds (endless-sky/source/UI.cpp):
// - NORMAL → sounds/ui/click.wav
// - SOFT → sounds/ui/click soft.wav
// - SOFT_BUZZ → sounds/ui/buzz soft.wav
// - TARGET → sounds/ui/target.wav
// - FAILURE → sounds/ui/fail.wav
//
// Plus the reference's engine sounds (endless-sky/source/Engine.cpp:1801-1820,
// PlayerInfo.cpp:1730/1889):
// - hyperdrive → sounds/hyperdrive.wav — the flagship's departure sound when
//   it begins entering hyperspace (the flagship plays no arrival sound; the
//   reference's "hyperdrive in"/"out" are for ships leaving/entering the
//   player's system, Engine.cpp:1961/1991).
// - landing → sounds/landing.wav — played when the ship lands (PlayerInfo::Land).
// - takeoff → sounds/takeoff.wav — played when the player departs a planet
//   (PlayerInfo::TakeOff).
//
// Plus the reference's weapon sounds (the `sound` attribute of the weapon
// blocks, played by Hardpoint::Fire at the muzzle — Hardpoint.cpp:505-509)
// and the explosion tiers (effects.txt:155-224 — the "explode" effects a
// destroyed ship rolls, each with its sound). The reference registers a
// "name~.wav" file under the name without the "~" (audio/Audio.cpp:158-164),
// so the laser sounds map to the "~" files. Every human weapons.txt `sound`
// with a file in the pinned tree is mapped (weaponSoundKey below) — the rest
// of the ~76 sound files belong to the other governments' weapon sets.
//
// World sounds are positional (playAt): the reference plays them through
// OpenAL at their world position — the listener is the camera center — with
// inverse-distance gain and stereo pan (audio/Audio.cpp:55-62, :260-277,
// alDistanceModel(AL_INVERSE_DISTANCE_CLAMPED) at :143). UI sounds and the
// flagship's own jump cue play at the listener (full volume).
//
// Audio is initialized on user gesture (the browser's autoplay policy), so
// the loading panel unlocks it on first interaction.

import { contentUrl } from '../util/content';
import { fetchWithRetry } from '../util/net';
export type UiSound =
  | 'normal'
  | 'soft'
  | 'softBuzz'
  | 'target'
  | 'failure'
  | 'alarm'
  | 'hyperdrive'
  | 'hyperdriveIn'
  | 'hyperdriveOut'
  | 'landing'
  | 'takeoff'
  // Weapon fire sounds (data/human/weapons.txt `sound` lines).
  | 'blaster'
  | 'laser'
  | 'heavyLaser'
  | 'meteor'
  | 'javelin'
  | 'rocket'
  | 'modBlaster'
  | 'heavyBlaster'
  | 'miningLaser'
  | 'antiMissile'
  | 'gatling'
  | 'proton'
  | 'plasma'
  | 'sidewinder'
  | 'torpedo'
  | 'typhoon'
  | 'particle'
  | 'flamethrower'
  | 'electronBeam'
  | 'tractorBeam'
  | 'nuke'
  // The missile hit sound — played through the "missile hit" effect's sound
  // line (effects.txt:246-252); the laser/blaster impact effects are
  // sprite-only (weapons.txt:131, :308).
  | 'missileHit'
  // The mining drill loop (SPEC-0034 REQ-0034.3): the reference's drill
  // sound — the MCS Extractor carries `sound "drill"` (coalition
  // weapons.txt:466, a Gegno outfit too, gegno outfits.txt:915) — the loop
  // the mine job plays at its rock while it works.
  | 'drill'
  // Explosion tiers (effects.txt "explosion" effects) and the final-explosion
  // sounds a destroyed ship's last hit plays.
  | 'explosionSmall'
  | 'explosionMedium'
  | 'explosionLarge'
  | 'finalExplosionSmall'
  | 'finalExplosionMedium'
  | 'finalExplosionLarge';

const SOUND_FILES: Record<UiSound, string> = {
  normal: 'sounds/ui/click.wav',
  soft: 'sounds/ui/click soft.wav',
  softBuzz: 'sounds/ui/buzz soft.wav',
  target: 'sounds/ui/target.wav',
  failure: 'sounds/ui/fail.wav',
  // The hostile-appearance siren (Engine.cpp:2889-2899, ALERT category).
  alarm: 'sounds/alarm.wav',
  hyperdrive: 'sounds/hyperdrive.wav',
  hyperdriveIn: 'sounds/hyperdrive in.wav',
  hyperdriveOut: 'sounds/hyperdrive out.wav',
  landing: 'sounds/landing.wav',
  takeoff: 'sounds/takeoff.wav',
  blaster: 'sounds/blaster.wav',
  laser: 'sounds/laser~.wav',
  heavyLaser: 'sounds/heavy laser~.wav',
  meteor: 'sounds/meteor.wav',
  javelin: 'sounds/javelin.wav',
  rocket: 'sounds/rocket.wav',
  modBlaster: 'sounds/mod blaster.wav',
  heavyBlaster: 'sounds/heavy blaster.wav',
  miningLaser: 'sounds/mining laser~.wav',
  antiMissile: 'sounds/anti-missile.wav',
  gatling: 'sounds/gatling.wav',
  proton: 'sounds/proton.wav',
  plasma: 'sounds/plasma.wav',
  sidewinder: 'sounds/sidewinder.wav',
  torpedo: 'sounds/torpedo.wav',
  typhoon: 'sounds/typhoon.wav',
  particle: 'sounds/particle.wav',
  flamethrower: 'sounds/flamethrower~.wav',
  electronBeam: 'sounds/electron beam~.wav',
  tractorBeam: 'sounds/tractor beam~.wav',
  nuke: 'sounds/nuke.wav',
  missileHit: 'sounds/missile hit.wav',
  drill: 'sounds/drill~.wav',
  explosionSmall: 'sounds/explosion small.wav',
  explosionMedium: 'sounds/explosion medium.wav',
  explosionLarge: 'sounds/explosion large.wav',
  finalExplosionSmall: 'sounds/final explosion small.wav',
  finalExplosionMedium: 'sounds/final explosion medium.wav',
  finalExplosionLarge: 'sounds/final explosion large.wav',
};

// Looping sounds. The reference marks a sound as looping by the "~" in its
// file name (Sound.cpp:43) and keeps one reusable player per looping sound
// (Audio.cpp:93-94, 396-412): every Play() repositions the running loop —
// Move() only changes position and volume (Audio.cpp:55-62), the buffer
// keeps cycling — and a looping sound that is not re-triggered for one
// update cross-fades out fast (Audio.cpp:366-382). Playing a loop file
// whole as a one-shot drags its full length: laser~.wav is 2.84 s and
// heavy laser~.wav 3.92 s (the owner's "the sound of the weapon lasts way
// too long" — the interceptor line's energy weapons). The port mirrors the
// reference: one looping source per sound, re-triggers keep it alive, and
// the keep-alive expiring starts the reference's fast fade.
//
// The reference's fast fade: MAX_FADE 65536 samples faded at 3 per frame
// (Audio.cpp:380 AddSource({}, 3); Fade.h:33-34 — "the total number of
// faded samples is MAX_FADE / fadePerFrame") — in seconds at the context's
// rate. The keep-alive window stands in for the reference's one-update
// queue consumption (Audio::Update runs once per frame): a lone shot's
// loop lives two frames before the fade.
const LOOP_FADE_SAMPLES = 65536 / 3;
const LOOP_KEEPALIVE_MS = 32;
const LOOP_GAIN = 0.9;

// The radar ping blip's shape (owner design 2026-12-07): a short sine chirp,
// not any file in the tree.
export const PING_HZ = 1150;
export const PING_GAIN = 0.2;
export const PING_SECONDS = 0.12;
// The fade-back ramp of a re-triggered loop (the reference's Move() has no
// ramp — it repositions an already-audible loop; the ramp only exists here
// because this port's re-trigger can catch the fade mid-ramp).
const LOOP_REGAIN_S = 0.05;
// The start ramp of a fresh loop: inaudible, keeps the first sample from
// clicking (the reference starts the loop at full volume).
const LOOP_START_RAMP_S = 0.008;

// Whether a sound is one of the reference's looping ("~") files.
export function isLoopSound(sound: UiSound): boolean {
  return SOUND_FILES[sound].includes('~');
}

// The reference's fast fade in seconds at the given sample rate.
export function loopFadeSeconds(sampleRate: number): number {
  return LOOP_FADE_SAMPLES / sampleRate;
}

// The reference's positional audio (audio/Audio.cpp:465-475 QueueEntry::Add +
// :55-62 Move, alDistanceModel(AL_INVERSE_DISTANCE_CLAMPED) at :143): a
// sound's world offset from the listener is scaled so 500 units count as 1
// OpenAL unit, the source sits one unit "in front" of the listener, and the
// inverse-distance gain from one unit works out to 1 / sqrt(1 + (D/500)²) —
// half volume at 500 units, a quarter at ~1060, a fifth at 2000. The stereo
// pan is the x offset over the one-unit forward distance (the same
// normalization the reference's Move() hands OpenAL).
export function positionalGain(distance: number): number {
  const p = Math.max(0, distance) / 500;
  return 1 / Math.sqrt(1 + p * p);
}

export function positionalPan(offsetX: number): number {
  const px = offsetX / 500;
  return px / Math.sqrt(px * px + 1);
}

interface LoopEntry {
  source: AudioBufferSourceNode;
  gain: GainNode;
  // The stereo position of the trigger that last re-positioned the loop (the
  // reference's Move() repositions the running loop instantly).
  panner: StereoPannerNode;
  // The pending timer: the keep-alive expiry, then the fade-out finish.
  stopTimer: ReturnType<typeof setTimeout> | null;
  fading: boolean;
}

export class Audio {
  private context: AudioContext | null = null;
  private buffers = new Map<UiSound, AudioBuffer>();
  private loading: Promise<void> | null = null;
  // The reference's reusable looping players (Audio.cpp:93-94), one per
  // looping sound while it is alive.
  private loops = new Map<UiSound, LoopEntry>();

  // Unlock the context and load the sound files. Called from user-gesture
  // context (or at the end of the boot sequence, where we are still allowed
  // to start the context in most browsers).
  async init(onProgress?: (fraction: number, message: string) => void): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = this._load(onProgress);
    await this.loading;
  }

  private async _load(onProgress?: (fraction: number, message: string) => void): Promise<void> {
    const ctx = new AudioContext();
    this.context = ctx;
    const keys = Object.keys(SOUND_FILES) as UiSound[];
    for (let i = 0; i < keys.length; ++i) {
      const key = keys[i];
      onProgress?.((i + 1) / keys.length * 0.5, `Loading sounds… (${key})`);
      try {
        // Bounded: the loop is sequential, so one hung fetch would stall
        // every sound behind it.
        const response = await fetchWithRetry(contentUrl(SOUND_FILES[key]), { timeoutMs: 15_000 });
        if (!response.ok) continue;
        const bytes = await response.arrayBuffer();
        const buffer = await ctx.decodeAudioData(bytes);
        this.buffers.set(key, buffer);
      } catch {
        // Sounds are nice-to-have; a missing file is not fatal.
      }
    }
    onProgress?.(1, 'Sounds ready');
  }

  // Play a sound at the listener (full volume) — the reference's Play()
  // without a position (Audio.cpp:252-257), what the UI and the flagship's
  // own jump cue use. No-ops if not loaded. Looping ("~") sounds go through
  // the reference's reusable-loop behavior; everything else is a one-shot.
  play(sound: UiSound): void {
    this.playAt(sound, 0, 0);
  }

  // Play a world sound at its offset from the listener (the camera center):
  // the reference's positional Play (Audio.cpp:260-277) — the inverse-
  // distance gain and the stereo pan of positionalGain/positionalPan above.
  // An offset of zero is the listener itself (full volume, centered).
  playAt(sound: UiSound, dx: number, dy: number): void {
    const buffer = this.buffers.get(sound);
    if (!buffer || !this.context) return;
    const level = LOOP_GAIN * positionalGain(Math.hypot(dx, dy));
    const pan = positionalPan(dx);
    if (isLoopSound(sound)) {
      this.playLoop(sound, buffer, level, pan);
      return;
    }
    const ctx = this.context;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(gain).connect(panner).connect(ctx.destination);
    source.start();
  }

  // The radar ping blip (owner design 2026-12-07, beyond parity — the
  // reference's radar is silent): a short synthesized sine blip at the
  // listener, distinct from every file in the sounds tree, for the
  // warp-in artifact on the radar/minimap.
  ping(): void {
    const ctx = this.context;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = PING_HZ;
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(PING_GAIN, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + PING_SECONDS);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + PING_SECONDS + 0.02);
  }

  // One trigger of a looping sound: a re-trigger keeps the running loop
  // alive and re-positions it (the reference's Move() only repositions), a
  // fresh trigger starts the sound's reusable looping source.
  private playLoop(sound: UiSound, buffer: AudioBuffer, level: number, pan: number): void {
    const ctx = this.context;
    if (!ctx) return;
    const existing = this.loops.get(sound);
    if (existing) {
      this.retriggerLoop(sound, existing, level, pan);
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(level, ctx.currentTime + LOOP_START_RAMP_S);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    source.connect(gain).connect(panner).connect(ctx.destination);
    source.start();
    const entry: LoopEntry = { source, gain, panner, stopTimer: null, fading: false };
    this.loops.set(sound, entry);
    this.scheduleLoopStop(sound, entry);
  }

  // A trigger of an already-alive loop: cancel any pending stop, bring the
  // gain back if the fade had started, re-position it, and re-arm the
  // keep-alive. The reference's Move() repositions instantly (Audio.cpp:
  // 55-62) — no ramp on the pan; the gain ramp only exists here because
  // this port's re-trigger can catch the fade mid-ramp.
  private retriggerLoop(sound: UiSound, loop: LoopEntry, level: number, pan: number): void {
    const ctx = this.context;
    if (!ctx) return;
    if (loop.stopTimer !== null) clearTimeout(loop.stopTimer);
    loop.stopTimer = null;
    const now = ctx.currentTime;
    loop.gain.gain.cancelScheduledValues(now);
    loop.gain.gain.setValueAtTime(loop.gain.gain.value, now);
    loop.gain.gain.linearRampToValueAtTime(level, now + LOOP_REGAIN_S);
    loop.panner.pan.value = pan;
    loop.fading = false;
    this.scheduleLoopStop(sound, loop);
  }

  // The keep-alive: when it expires without a re-trigger, the reference's
  // fast fade starts; when the fade finishes without a re-trigger, the
  // source stops and the entry leaves the map so the next shot starts a
  // fresh loop. A re-trigger between the two cancels the pending timer.
  private scheduleLoopStop(sound: UiSound, loop: LoopEntry): void {
    const ctx = this.context;
    if (!ctx) return;
    loop.stopTimer = setTimeout(() => {
      loop.stopTimer = null;
      const now = ctx.currentTime;
      const fade = loopFadeSeconds(ctx.sampleRate);
      loop.gain.gain.cancelScheduledValues(now);
      loop.gain.gain.setValueAtTime(loop.gain.gain.value, now);
      loop.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
      loop.fading = true;
      loop.stopTimer = setTimeout(() => {
        loop.stopTimer = null;
        // A re-trigger in the meantime cancelled this timer; if it ran,
        // the fade completed unhurt.
        if (!loop.fading) return;
        try {
          loop.source.stop();
        } catch {
          // Already stopped.
        }
        if (this.loops.get(sound) === loop) this.loops.delete(sound);
      }, fade * 1000 + 30);
    }, LOOP_KEEPALIVE_MS);
  }

  // Ensure the context is running (browser gesture requirements).
  async resume(): Promise<void> {
    if (this.context && this.context.state === 'suspended') {
      await this.context.resume();
    }
  }
}

// Maps a weapon's `sound` attribute (data/human/weapons.txt) onto the loaded
// keys. Null when the name is not in the loaded set — the shot is then
// silent, never mis-sounded. The reference has dozens of weapon sounds
// across the governments' files; this is every human weapons.txt `sound`
// with a file in the pinned sounds/ tree (the other governments' weapon
// sets are not served yet — their ships' fire stays silent until their
// sounds are loaded, docs/LIMITS.md).
export function weaponSoundKey(soundName: string): UiSound | null {
  switch (soundName) {
    case 'blaster': return 'blaster';
    case 'mod blaster': return 'modBlaster';
    case 'heavy blaster': return 'heavyBlaster';
    case 'laser': return 'laser';
    case 'heavy laser': return 'heavyLaser';
    case 'mining laser': return 'miningLaser';
    case 'meteor': return 'meteor';
    case 'javelin': return 'javelin';
    case 'rocket': return 'rocket';
    case 'torpedo': return 'torpedo';
    case 'sidewinder': return 'sidewinder';
    case 'typhoon': return 'typhoon';
    case 'gatling': return 'gatling';
    case 'proton': return 'proton';
    case 'plasma': return 'plasma';
    case 'particle': return 'particle';
    case 'flamethrower': return 'flamethrower';
    case 'electron beam': return 'electronBeam';
    case 'tractor beam': return 'tractorBeam';
    case 'anti-missile': return 'antiMissile';
    case 'nuke': return 'nuke';
    default: return null;
  }
}

// The explosion tier for one destroyed ship, by hull mass. Labeled heuristic:
// the reference rolls the hull's weighted `explode` effect lines (ships.txt,
// e.g. the Hawk's "tiny explosion" 15 / "small explosion" 5 — Ship.cpp:803-809)
// and those lines are not parsed here, so a mass band stands in. `final` picks
// the ship's "final explode" sound (played on the killing blow).
export function explosionSoundKey(mass: number, final: boolean): UiSound {
  const tier = mass < 100 ? 'Small' : mass < 250 ? 'Medium' : 'Large';
  const key = (final ? 'finalExplosion' : 'explosion') + tier;
  return key as UiSound;
}
