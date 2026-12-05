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
// so the laser sounds map to the "~" files.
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
  | 'hyperdrive'
  | 'landing'
  | 'takeoff'
  // Weapon fire sounds (data/human/weapons.txt `sound` lines).
  | 'blaster'
  | 'laser'
  | 'heavyLaser'
  | 'meteor'
  | 'javelin'
  | 'rocket'
  // The missile hit sound — played through the "missile hit" effect's sound
  // line (effects.txt:246-252); the laser/blaster impact effects are
  // sprite-only (weapons.txt:131, :308).
  | 'missileHit'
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
  hyperdrive: 'sounds/hyperdrive.wav',
  landing: 'sounds/landing.wav',
  takeoff: 'sounds/takeoff.wav',
  blaster: 'sounds/blaster.wav',
  laser: 'sounds/laser~.wav',
  heavyLaser: 'sounds/heavy laser~.wav',
  meteor: 'sounds/meteor.wav',
  javelin: 'sounds/javelin.wav',
  rocket: 'sounds/rocket.wav',
  missileHit: 'sounds/missile hit.wav',
  explosionSmall: 'sounds/explosion small.wav',
  explosionMedium: 'sounds/explosion medium.wav',
  explosionLarge: 'sounds/explosion large.wav',
  finalExplosionSmall: 'sounds/final explosion small.wav',
  finalExplosionMedium: 'sounds/final explosion medium.wav',
  finalExplosionLarge: 'sounds/final explosion large.wav',
};

export class Audio {
  private context: AudioContext | null = null;
  private buffers = new Map<UiSound, AudioBuffer>();
  private loading: Promise<void> | null = null;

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

  // Play a UI sound at full volume. No-ops if not loaded.
  play(sound: UiSound): void {
    const buffer = this.buffers.get(sound);
    if (!buffer || !this.context) return;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    const gain = this.context.createGain();
    gain.gain.value = 0.9;
    source.connect(gain).connect(this.context.destination);
    source.start();
  }

  // Ensure the context is running (browser gesture requirements).
  async resume(): Promise<void> {
    if (this.context && this.context.state === 'suspended') {
      await this.context.resume();
    }
  }
}

// Maps a weapon's `sound` attribute (data/human/weapons.txt) onto the loaded
// keys. Null when the name is not in the curated set — the shot is then
// silent, never mis-sounded (the reference has dozens of weapon sounds; the
// served weapons' six are loaded above).
export function weaponSoundKey(soundName: string): UiSound | null {
  switch (soundName) {
    case 'blaster': return 'blaster';
    case 'laser': return 'laser';
    case 'heavy laser': return 'heavyLaser';
    case 'meteor': return 'meteor';
    case 'javelin': return 'javelin';
    case 'rocket': return 'rocket';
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
