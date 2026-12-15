// The planet — a faithful milestone-scoped subset of the reference's Planet
// (endless-sky/source/Planet.cpp): the name, landscape, attributes, the
// description paragraphs (with their "to display" conditions, evaluated against
// the live player conditions), the named shops and the port's services (the
// job-board gate). The full reference set is out of scope (security, tribute,
// required attributes, ...).

import type { DataNode } from '../data/DataNode';
import type { ConditionsStore } from './ConditionsStore';
import { ConditionSet, parseConditionSet, type ConditionSet as ConditionSetT } from './ConditionSet';

export interface PlanetParagraph {
  // The paragraph text (without trailing whitespace).
  text: string;
  // The condition the paragraph is shown under; an unconditional set matches
  // everything, exactly like the reference's empty ConditionSet.
  conditions: ConditionSetT;
}

export interface Planet {
  name: string;
  // Landscape sprite name, e.g. "land/water2" (empty when unset).
  landscape: string;
  // Attribute strings, e.g. ["dirt belt", "farming", "textiles"].
  attributes: string[];
  // The description paragraphs, in document order.
  description: PlanetParagraph[];
  // The port's display name (the reference's Port::DisplayName — Port.h:73):
  // "Space_port" for a planet's default spaceport (Port.cpp:193-198) or a
  // description-carrying nameless port node (Port.cpp:99-105), the node's
  // name for a custom `port "name"`; empty when the planet has no port at
  // all. The planet panel's dynamic "port name" button shows it and
  // `Planet::HasNamedPort` (Planet.cpp:352-355) gates it on its being
  // non-empty (SPEC-0043).
  portName: string;
  // The port's description paragraphs (Port::Description — the `spaceport`
  // node's own text, Planet.cpp:271-275, and the `port` node's `description`
  // children, Port.cpp:100-105), each under its "to display" conditions.
  // The spaceport surface (SPEC-0043) shows them.
  portDescription: PlanetParagraph[];
  // Named shipyards the planet sells from (e.g. ["Basic Ships"]).
  shipyards: string[];
  // Named outfitters.
  outfitters: string[];
  // The port's services (the reference's Port::services, Port.h:111 — a
  // ServicesType bitmask): the granted names, "trading", "job board",
  // "bank", "hire crew", "offers missions". A bare `spaceport` key grants
  // all of them (Port::LoadDefaultSpaceport, Port.cpp:193-198 — services =
  // ServicesType::All); a `port` node's explicit `services` lines grant ONLY
  // what they list (Port.cpp:79-100); an "uninhabited" spaceport grants
  // "offers missions" alone (Planet.cpp:353-360 → Port::
  // LoadUninhabitedSpaceport, Port.cpp:203-209). No `spaceport` and no
  // `port` → no services at all.
  services: Set<string>;
  // The planet's government override (empty = the planet follows its system's
  // government, the reference's Planet::GetGovernment).
  government: string;
  // The reputation the player needs with the planet's government to land and
  // use its services (the "required reputation" line in map planets.txt; the
  // reference's Planet::RequiredReputation, Planet.cpp:640-643 — default 0,
  // Planet.h:202). Politics::CanUseServices / CanLand read it
  // (Politics.cpp:191, 216); docs/LIMITS.md records what gates on it here.
  requiredReputation: number;
  // Inhabited in the reference's sense (Planet::IsInhabited: it has services —
  // a spaceport, shipyard or outfitter — rather than the "uninhabited"
  // attribute). Fleet entry and landing selection keys off this.
  inhabited: boolean;
}

// Pure parse: read a planet node into a Planet. Exported so tests can feed the
// real data in.
export function parsePlanet(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): Planet {
  if (node.tokenOr(0) !== 'planet') {
    throw new Error(`node is not a planet (line ${node.lineNumber})`);
  }
  const planet: Planet = {
    name: node.tokenOr(1),
    landscape: '',
    attributes: [],
    description: [],
    portName: '',
    portDescription: [],
    shipyards: [],
    outfitters: [],
    services: new Set(),
    government: '',
    requiredReputation: 0,
    inhabited: false,
  };
  // Whether the node carries a bare `spaceport` key or a custom `port` node —
  // the reference's HasNamedPort && !CustomLoaded re-evaluation (Planet.cpp:
  // 353-360) turns an "uninhabited" planet's default spaceport into the
  // offers-missions-only port (Port::LoadUninhabitedSpaceport).
  let hasSpaceportKey = false;
  let hasPortNode = false;

  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'attributes') {
      for (let i = 1; i < child.getSize(); ++i) planet.attributes.push(child.token(i));
    } else if (key === 'landscape') {
      // The first value token is the sprite name (weighted-children form is
      // Milestone 2).
      planet.landscape = child.tokenOr(1);
    } else if (key === 'description') {
      const paragraph = loadDescription(child, conditions, onWarn);
      if (paragraph) planet.description.push(paragraph);
    } else if (key === 'shipyard') {
      const name = child.tokenOr(1);
      if (name && !planet.shipyards.includes(name)) planet.shipyards.push(name);
      planet.inhabited = true;
    } else if (key === 'outfitter') {
      const name = child.tokenOr(1);
      if (name && !planet.outfitters.includes(name)) planet.outfitters.push(name);
      planet.inhabited = true;
    } else if (key === 'port') {
      // The custom port node (Planet.cpp:176-177 → Port::Load): its
      // `services` lines grant ONLY what they list (Port.cpp:79-100 —
      // value tokens and child nodes alike; "all" grants the whole set),
      // its name token is the port's display name (Port.cpp:42-43) and its
      // `description` children are the port's description paragraphs
      // (Port.cpp:100-105). The node's `recharges` have no counterpart here
      // (the recharge rates are not shown by this build's planet menu).
      hasPortNode = true;
      planet.inhabited = true;
      if (child.getSize() > 1) planet.portName = child.tokenOr(1);
      for (const grand of child.children) {
        const grandKey = grand.tokenOr(0);
        if (grandKey === 'services') loadServices(grand, planet, onWarn);
        else if (grandKey === 'description') {
          const paragraph = loadDescription(grand, conditions, onWarn);
          if (paragraph) planet.portDescription.push(paragraph);
        }
      }
    } else if (key === 'government') {
      planet.government = child.tokenOr(1);
    } else if (key === 'required reputation') {
      // The reference reads it as a double (Planet.cpp:278-279); values run
      // from -1000 to 500 in map planets.txt.
      const n = Number(child.tokenOr(1));
      if (Number.isFinite(n)) planet.requiredReputation = n;
    } else if (key === 'spaceport') {
      // The default spaceport (Planet.cpp:271-275 → Port::
      // LoadDefaultSpaceport, Port.cpp:193-198): the display name
      // "Space_port", every service (the grant below), and the node's own
      // text as a description paragraph (Port::LoadDescription →
      // Paragraphs::Load reads the node's last token). A bare node carries
      // no text (measured: every `spaceport` in the served map planets.txt
      // carries one).
      hasSpaceportKey = true;
      planet.inhabited = true;
      planet.portName = 'Space_port';
      if (child.getSize() > 1) {
        const paragraph = loadDescription(child, conditions, onWarn);
        if (paragraph) planet.portDescription.push(paragraph);
      }
    } else if (key === 'security' || key === 'tribute' || key === 'to' || key === 'display name') {
      // Not shown by the planet menu; their presence marks nothing here.
      continue;
    } else {
      onWarn?.(`planet "${planet.name}": unrecognized key "${key}" (line ${child.lineNumber})`);
    }
  }

  // The service grant (Port.cpp:193-198): a bare `spaceport` key is the
  // default spaceport — every service. A custom `port` node grants what its
  // `services` lines listed (already parsed). Neither grants nothing.
  if (hasSpaceportKey && !hasPortNode) {
    for (const service of ALL_SERVICES) planet.services.add(service);
    // The reference's backwards-compatibility re-evaluation (Planet.cpp:
    // 353-360): a default spaceport on an "uninhabited" planet becomes the
    // uninhabited spaceport — "offers missions" alone (Port.cpp:203-209).
    if (planet.attributes.includes('uninhabited')) {
      planet.services = new Set(['offers missions']);
    }
  }

  // A custom port node that carries a description but no name takes the
  // default spaceport's name (Port.cpp:100-105 — "If we have a description
  // but no name then use the default spaceport name").
  if (!planet.portName && planet.portDescription.length > 0)
    planet.portName = 'Space_port';

  return planet;
}

// The reference's service names (Port::ServicesType, Port.h:48-58).
const ALL_SERVICES: string[] = ['trading', 'job board', 'bank', 'hire crew', 'offers missions'];

// One `services` line (Port.cpp:79-100): value tokens and child nodes both
// carry names; "all" grants every service; an unrecognized name warns and
// is skipped, like the reference's PrintTrace.
function loadServices(node: DataNode, planet: Planet, onWarn?: (message: string) => void): void {
  const grant = (value: string): void => {
    if (value === 'all') {
      for (const service of ALL_SERVICES) planet.services.add(service);
    } else if (ALL_SERVICES.includes(value)) {
      planet.services.add(value);
    } else {
      onWarn?.(`planet "${planet.name}": skipping unrecognized service "${value}" (line ${node.lineNumber})`);
    }
  };
  for (let i = 1; i < node.getSize(); ++i) grant(node.token(i));
  for (const grand of node.children) grant(grand.tokenOr(0));
}

// Load one description node: the text is the last token, and the paragraph
// carries the "to display" condition when present.
function loadDescription(node: DataNode, conditions: ConditionsStore, onWarn?: (message: string) => void): PlanetParagraph | null {
  const text = node.tokenOr(node.getSize() - 1).trim();
  if (!text) return null;
  for (const child of node.children) {
    if (child.getSize() === 2 && child.tokenOr(0) === 'to' && child.tokenOr(1) === 'display') {
      const set = parseConditionSet(child, conditions, onWarn);
      return { text, conditions: set };
    }
  }
  // Unconditional — an empty AND set matches everything, like the reference.
  return { text, conditions: new ConditionSet(conditions) };
}

// Whether the planet has a permanent outfitter — the reference's Planet::
// HasOutfitter (Planet.cpp:599-602): the outfit sales list non-empty AND the
// "access outfitter" condition set passing. No planet in the data tree sets
// an access condition at the pin (the reference's toAccessOutfitter loads
// from "to access outfitter", Planet.cpp:335-343), so the reduction is the
// list test alone. The shipyard's "Sell Hull" gates on it: without an
// outfitter the stored outfits could never be retrieved, so the reference
// downgrades the move to a plain sale (ShipyardPanel.cpp:412-417).
export function planetHasOutfitter(planet: Planet): boolean {
  return planet.outfitters.length > 0;
}
