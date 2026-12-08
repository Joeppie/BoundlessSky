// The star-sprite habitable distance (SPEC-0005) — parseStarMasses reads the
// `habitable` line of each star node into its own map, distinct from the mass
// map. The reference reads the raw value with no positivity guard
// (StellarObjectSpriteData.cpp:47-48); a star node without a habitable line,
// or with a non-numeric one, contributes nothing (an absent sprite is 0).
import { describe, expect, it } from 'vitest';
import { parseData } from './DataParser.ts';
import { parseStarMasses } from './StarsData.ts';

describe('parseStarMasses (the star-sprite habitable distance)', () => {
  it('reads the habitable distance alongside the mass', () => {
    const root = parseData('star "star/g5"\n\tpower 0.9\n\thabitable 625\n\tmass 3906.25\n');
    const { masses, habitable } = parseStarMasses(root);
    expect(masses.get('star/g5')).toBe(3906.25);
    expect(habitable.get('star/g5')).toBe(625);
  });

  it('does not read another numeric child as the habitable distance', () => {
    // A star node with `power` but no `habitable` line: the habitable map must
    // not pick up `power` (or any other numeric child) as the habitable
    // distance — the sprite is absent from the map (a read of 0 downstream).
    const root = parseData('star "star/test"\n\tpower 0.9\n\twind 0.5\n\tmass 100\n');
    const { masses, habitable } = parseStarMasses(root);
    expect(masses.get('star/test')).toBe(100);
    expect(habitable.has('star/test')).toBe(false);
  });

  it('skips a non-numeric habitable value', () => {
    // The port's isFinite discipline: a non-numeric habitable is not stored
    // (the reference's Value() would read 0; unreachable in shipped data).
    const root = parseData('star "star/test"\n\thabitable abc\n\tmass 100\n');
    const { habitable } = parseStarMasses(root);
    expect(habitable.has('star/test')).toBe(false);
  });

  it('reads a habitable distance of 0 (the clamp floor lifts it downstream)', () => {
    // A stated 0 is a value, not an absence — the map stores it; the gamerule
    // clamp (min 500) lifts it when the extra arrival distance is computed.
    const root = parseData('star "star/test"\n\thabitable 0\n');
    const { habitable } = parseStarMasses(root);
    expect(habitable.get('star/test')).toBe(0);
  });
});