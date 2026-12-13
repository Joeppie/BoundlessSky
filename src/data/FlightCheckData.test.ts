// The flight check conversations (SPEC-0042) — data/_ui/flight checks.txt,
// the five conversations PlanetPanel::TakeOffIfReady pops for a ship that
// blocks the departure. The real file is the fixture (the repo's oracle
// idiom — load it, don't invent scenarios).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseData } from './DataParser.ts';
import { parseFlightCheckConversations } from './FlightCheckData.ts';

const root = parseData(readFileSync('endless-sky/data/_ui/flight checks.txt', 'utf8'));
const conversations = parseFlightCheckConversations(root);

// The reference's error strings (Ship.cpp:1650-1690) key the names:
// "flight check: " + check (PlanetPanel.cpp:407).
const EXPECTED_SCENES: Record<string, string> = {
  'flight check: no energy!': 'scene/engine2',
  'flight check: no thruster!': 'scene/engine2',
  'flight check: no steering!': 'scene/engine',
  'flight check: overheating!': 'scene/engine',
  'flight check: no bunks!': 'outfit/bunk room',
};

describe('parseFlightCheckConversations (the real _ui/flight checks.txt)', () => {
  it('the five conversations parse by name', () => {
    expect([...conversations.keys()].sort()).toEqual(Object.keys(EXPECTED_SCENES).sort());
  });

  it('each carries its scene and the <ship> substitution', () => {
    for (const [name, node] of conversations) {
      const scene = node.children.find(c => c.tokenOr(0) === 'scene');
      expect(scene?.tokenOr(1), `${name}: scene`).toBe(EXPECTED_SCENES[name]);
      // The text names the ship (ConversationPanel.cpp:84-87 substitutes it).
      const text = node.children.map(c => c.tokens.join(' ')).join('\n');
      expect(text, `${name}: <ship>`).toContain('<ship>');
    }
  });
});