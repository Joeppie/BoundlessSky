// The planet's port surface (SPEC-0043) — the reference's Port display name
// and description (Port.cpp:42-43, :99-107; Planet.cpp:271-275), walked
// headless against hand-built nodes and the served map planets.txt (Antivli
// Station's custom `port "Amat _Plant"` node).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from '../data/DataParser.ts';
import { ConditionsStore } from './ConditionsStore.ts';
import { parsePlanet } from './Planet.ts';

function parse(text: string, name: string) {
  const root = parseData(text);
  const node = root.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === name);
  if (!node) throw new Error(`planet "${name}" not found`);
  return parsePlanet(node, new ConditionsStore());
}

describe('the port display name (Planet::HasNamedPort, Planet.cpp:352-355)', () => {
  it('names a default spaceport "Space_port" (Port.cpp:193-198)', () => {
    const planet = parse(`
      planet "Test"
        spaceport \`The docks are busy.\`
    `, 'Test');
    expect(planet.portName).toBe('Space_port');
    expect(planet.portDescription.map(p => p.text)).toEqual(['The docks are busy.']);
  });

  it('takes the custom port node\'s name (Port.cpp:42-43)', () => {
    const planet = parse(`
      planet "Test"
        port "Amat _Plant"
          description \`The docks are wrecked.\`
    `, 'Test');
    expect(planet.portName).toBe('Amat _Plant');
    expect(planet.portDescription.map(p => p.text)).toEqual(['The docks are wrecked.']);
  });

  it('defaults a nameless description-carrying port to "Space_port" (Port.cpp:100-105)', () => {
    const planet = parse(`
      planet "Test"
        port
          description \`Quiet docks.\`
    `, 'Test');
    expect(planet.portName).toBe('Space_port');
    expect(planet.portDescription.length).toBe(1);
  });

  it('reads no name for a planet without a port', () => {
    const planet = parse(`
      planet "Test"
        attributes barren
    `, 'Test');
    expect(planet.portName).toBe('');
    expect(planet.portDescription).toEqual([]);
  });

  it('keeps an uninhabited planet\'s default spaceport named (Port.cpp:203-209)', () => {
    const planet = parse(`
      planet "Test"
        attributes uninhabited
        spaceport \`Bare landing pads.\`
    `, 'Test');
    expect(planet.portName).toBe('Space_port');
    expect(planet.services.has('offers missions')).toBe(true);
  });
});

describe('the port description (Port::Description, Port.cpp:100-105)', () => {
  it('collects every spaceport node\'s text as a paragraph', () => {
    const planet = parse(`
      planet "Test"
        spaceport \`First paragraph.\`
        spaceport \`Second paragraph.\`
    `, 'Test');
    expect(planet.portDescription.map(p => p.text)).toEqual(['First paragraph.', 'Second paragraph.']);
  });

  it('carries the "to display" conditions (Paragraphs::Load)', () => {
    const conditions = new ConditionsStore();
    conditions.set('has reactor', 1);
    const root = parseData(`
      planet "Test"
        port
          description \`Shown only with a reactor.\`
            to display "has reactor"
          description \`Always shown.\`
    `);
    const planet = parsePlanet(root.children[0], conditions);
    expect(planet.portDescription.length).toBe(2);
    expect(planet.portDescription[0].conditions.test()).toBe(true);
    expect(planet.portDescription[1].conditions.test()).toBe(true);
  });
});

describe('the served data (map planets.txt)', () => {
  const root = parseData(readFileSync('endless-sky/data/map planets.txt', 'utf8'));
  const node = (name: string) => {
    const found = root.children.find(n => n.tokenOr(0) === 'planet' && n.tokenOr(1) === name);
    if (!found) throw new Error(`planet "${name}" not found`);
    return found;
  };

  it('reads Antivli Station\'s custom port (Port.cpp:42-43)', () => {
    const planet = parsePlanet(node('Antivli Station'), new ConditionsStore());
    expect(planet.portName).toBe('Amat _Plant');
    expect(planet.portDescription.length).toBe(2);
    // The custom port grants only what its services lines list — none here.
    expect(planet.services.size).toBe(0);
  });

  it('reads a default spaceport planet (Port.cpp:193-198)', () => {
    const planet = parsePlanet(node('Amathil'), new ConditionsStore());
    expect(planet.portName).toBe('Space_port');
    expect(planet.portDescription.length).toBe(1);
    expect(planet.services.has('hire crew')).toBe(true);
  });
});