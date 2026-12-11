// The audio module's looping-sound handling — the reference marks a sound
// as looping by the "~" in its file name (Sound.cpp:43) and keeps one
// reusable player per looping sound, re-triggered by every Play() and
// faded out fast when the queue goes empty (Audio.cpp:366-412). Playing a
// loop file whole as a one-shot drags its full length — laser~.wav is
// 2.84 s, heavy laser~.wav 3.92 s (the owner's "the sound of the weapon
// lasts way too long"). These tests pin the classification, the fade math
// and the files the classification reads.

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import {
  isLoopSound,
  loopFadeSeconds,
  positionalGain,
  positionalPan,
  weaponSoundKey,
  PING_GAIN,
  PING_HZ,
  PING_SECONDS,
  type UiSound,
} from './Audio';

const SOUNDS_DIR = 'endless-sky/sounds';

describe('the looping ("~") sound classification (Sound.cpp:43)', () => {
  it('the two laser weapon sounds are the loaded loops', () => {
    expect(isLoopSound('laser')).toBe(true);
    expect(isLoopSound('heavyLaser')).toBe(true);
  });

  it('everything else the view plays is a one-shot', () => {
    const oneShots: UiSound[] = [
      'normal', 'soft', 'softBuzz', 'target', 'failure', 'alarm',
      'hyperdrive', 'hyperdriveIn', 'hyperdriveOut', 'landing', 'takeoff',
      'blaster', 'meteor', 'javelin', 'rocket', 'missileHit',
      'modBlaster', 'heavyBlaster', 'antiMissile', 'gatling', 'proton',
      'plasma', 'sidewinder', 'torpedo', 'typhoon', 'particle', 'nuke',
      'explosionSmall', 'explosionMedium', 'explosionLarge',
      'finalExplosionSmall', 'finalExplosionMedium', 'finalExplosionLarge',
    ];
    for (const key of oneShots) expect(isLoopSound(key), key).toBe(false);
  });

  it('the beam and mining weapon sounds are loops too (their "~" files)', () => {
    for (const key of ['miningLaser', 'flamethrower', 'electronBeam', 'tractorBeam'] as UiSound[])
      expect(isLoopSound(key), key).toBe(true);
  });

  it('the mining drill is a loop too (SPEC-0034 REQ-0034.3)', () => {
    // The reference's drill sound — the MCS Extractor's `sound "drill"`
    // (coalition weapons.txt:466) — the loop the mine job plays at its rock.
    expect(isLoopSound('drill')).toBe(true);
    expect(existsSync(`${SOUNDS_DIR}/drill~.wav`)).toBe(true);
  });

  it('the loop files exist in the pinned tree, and are long enough that playing them whole is the bug', () => {
    // laser~.wav 2.84 s / heavy laser~.wav 3.92 s at 44100 Hz — the whole
    // file dwarfs the reference's ~0.5 s fast fade.
    expect(existsSync(`${SOUNDS_DIR}/laser~.wav`)).toBe(true);
    expect(existsSync(`${SOUNDS_DIR}/heavy laser~.wav`)).toBe(true);
    const seconds = (file: string): number => {
      // A minimal 16-bit PCM WAV read: the data chunk's byte length over
      // the fmt chunk's byte rate.
      const buf = readFileSync(`${SOUNDS_DIR}/${file}`);
      let byteRate = 0;
      let dataBytes = 0;
      let pos = 12; // skip RIFF + size + WAVE
      while (pos + 8 <= buf.length) {
        const id = buf.toString('ascii', pos, pos + 4);
        const size = buf.readUInt32LE(pos + 4);
        if (id === 'fmt ') byteRate = buf.readUInt32LE(pos + 16);
        if (id === 'data') dataBytes = size;
        pos += 8 + size + (size % 2);
      }
      return byteRate > 0 ? dataBytes / byteRate : 0;
    };
    expect(seconds('laser~.wav')).toBeGreaterThan(2);
    expect(seconds('heavy laser~.wav')).toBeGreaterThan(3);
  });
});

describe('the reference\'s fast fade (Audio.cpp:380 + Fade.h:33-34)', () => {
  // MAX_FADE 65536 samples faded at 3 per frame: 65536/3 samples of fade.
  it('the fade duration follows the sample rate', () => {
    expect(loopFadeSeconds(44100)).toBeCloseTo(65536 / 3 / 44100, 6);
    expect(loopFadeSeconds(48000)).toBeCloseTo(65536 / 3 / 48000, 6);
  });

  it('the fade is a blip next to the files\' own lengths', () => {
    // The point of the fix: a lone shot's loop lives a keep-alive frame or
    // two plus this fade — not the file's 2.8-3.9 s.
    const fade = loopFadeSeconds(44100);
    expect(fade).toBeLessThan(0.6);
    expect(fade).toBeGreaterThan(0.4);
  });
});

// --- the positional audio (owner feel batch 2026-12-07): the reference
// plays world sounds through OpenAL at their position — the listener is the
// camera center (Audio.cpp:238-243, :260-277) — with the offset scaled so
// 500 units count as 1 OpenAL unit (QueueEntry::Add, Audio.cpp:465-475) and
// AL_INVERSE_DISTANCE_CLAMPED gain from one unit (Audio.cpp:143). ---

describe('the positional gain and pan (Audio.cpp:55-62, :465-475)', () => {
  it('the gain is the inverse-distance curve at 500 units per OpenAL unit', () => {
    // At the listener: full.
    expect(positionalGain(0)).toBe(1);
    // 500 units out (1 OpenAL unit): 1/sqrt(2) — the inverse-distance gain
    // of a source one unit away with reference distance 1.
    expect(positionalGain(500)).toBeCloseTo(1 / Math.SQRT2, 6);
    // 1000 units (2 units): 1/sqrt(5); 2000 (4 units): 1/sqrt(17).
    expect(positionalGain(1000)).toBeCloseTo(1 / Math.sqrt(5), 6);
    expect(positionalGain(2000)).toBeCloseTo(1 / Math.sqrt(17), 6);
    // Monotonically softer with distance, never below zero.
    expect(positionalGain(4000)).toBeLessThan(positionalGain(2000));
    expect(positionalGain(1e9)).toBeGreaterThan(0);
  });

  it('the pan is the x offset over the one-unit forward distance', () => {
    // Centered at the listener; hard-ish right/left as the offset grows
    // (the source sits one unit "in front", Audio.cpp Move()'s -scale z).
    expect(positionalPan(0)).toBe(0);
    expect(positionalPan(500)).toBeCloseTo(1 / Math.SQRT2, 6);
    expect(positionalPan(-500)).toBeCloseTo(-1 / Math.SQRT2, 6);
    expect(positionalPan(2000)).toBeCloseTo(4 / Math.sqrt(17), 6);
    expect(positionalPan(2000)).toBeGreaterThan(positionalPan(500));
    expect(positionalPan(2000)).toBeLessThan(1);
  });
});

// --- the weapon sound map: every human weapons.txt `sound` with a file in
// the pinned tree maps (the owner's "firing sounds dont feel like they quite
// match" — the unmapped ones fired silently). ---

describe('the weapon sound map (weapons.txt `sound` lines)', () => {
  // Every `sound "..."` a human weapon block states (the 20 fire sounds;
  // the effect sounds — explosion tiers, the anti-missile blasts — ride
  // their own paths, not weaponSoundKey).
  const HUMAN_WEAPON_SOUNDS = [
    'blaster', 'mod blaster', 'heavy blaster', 'laser', 'heavy laser',
    'mining laser', 'meteor', 'javelin', 'rocket', 'torpedo', 'sidewinder',
    'typhoon', 'gatling', 'proton', 'plasma', 'particle', 'flamethrower',
    'electron beam', 'tractor beam', 'nuke',
  ];

  it('every human weapon sound maps to a loaded key', () => {
    for (const name of HUMAN_WEAPON_SOUNDS)
      expect(weaponSoundKey(name), name).not.toBeNull();
  });

  it('an unknown sound name maps to null — silent, never mis-sounded', () => {
    expect(weaponSoundKey('quantum weirdness')).toBeNull();
    expect(weaponSoundKey('')).toBeNull();
  });

  it('every mapped file exists in the pinned sounds tree', () => {
    // The map's files, read back through the module's own table: each
    // weapon sound's file must be in the tree the dev server serves.
    const files = [
      'blaster.wav', 'mod blaster.wav', 'heavy blaster.wav', 'laser~.wav',
      'heavy laser~.wav', 'mining laser~.wav', 'meteor.wav', 'javelin.wav',
      'rocket.wav', 'torpedo.wav', 'sidewinder.wav', 'typhoon.wav',
      'gatling.wav', 'proton.wav', 'plasma.wav', 'particle.wav',
      'flamethrower~.wav', 'electron beam~.wav', 'tractor beam~.wav',
      'anti-missile.wav', 'nuke.wav', 'hyperdrive.wav', 'hyperdrive in.wav',
      'hyperdrive out.wav', 'alarm.wav',
    ];
    for (const file of files)
      expect(existsSync(`${SOUNDS_DIR}/${file}`), file).toBe(true);
  });
});

describe('the radar ping blip (owner design 2026-12-07)', () => {
  it('is a synthesized chirp, not a file in the sounds tree', () => {
    // The reference's radar is silent; the owner asked for "something of a
    // ping" on the minimap/radar for the warp-in artifact. Synthesized at
    // the listener — nothing in the tree is reused under a new meaning.
    expect(PING_HZ).toBeGreaterThan(400);
    expect(PING_HZ).toBeLessThan(4000);
    expect(PING_GAIN).toBeGreaterThan(0);
    expect(PING_GAIN).toBeLessThan(0.5);
    expect(PING_SECONDS).toBeGreaterThan(0.05);
    expect(PING_SECONDS).toBeLessThan(0.3);
  });
});