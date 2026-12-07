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
import { isLoopSound, loopFadeSeconds, type UiSound } from './Audio';

const SOUNDS_DIR = 'endless-sky/sounds';

describe('the looping ("~") sound classification (Sound.cpp:43)', () => {
  it('the two laser weapon sounds are the loaded loops', () => {
    expect(isLoopSound('laser')).toBe(true);
    expect(isLoopSound('heavyLaser')).toBe(true);
  });

  it('everything else the view plays is a one-shot', () => {
    const oneShots: UiSound[] = [
      'normal', 'soft', 'softBuzz', 'target', 'failure',
      'hyperdrive', 'landing', 'takeoff',
      'blaster', 'meteor', 'javelin', 'rocket', 'missileHit',
      'explosionSmall', 'explosionMedium', 'explosionLarge',
      'finalExplosionSmall', 'finalExplosionMedium', 'finalExplosionLarge',
    ];
    for (const key of oneShots) expect(isLoopSound(key), key).toBe(false);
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