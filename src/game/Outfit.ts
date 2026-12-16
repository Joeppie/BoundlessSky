// The outfit — a milestone-scoped subset of the reference's Outfit
// (endless-sky/source/Outfit.cpp): name, category, cost, thumbnail, description
// and the flat attributes the outfitter displays. Weapon blocks carry the same
// attributes as a ship's weapon (velocity, inaccuracy, shield/hull damage, ...);
// the full damage model is Milestone 3+.

import type { DataNode } from '../data/DataNode';

export interface Outfit {
  // The name as it appears in the outfits/weapons file, e.g. "Energy Blaster".
  name: string;
  // Display category from categories.txt: "Guns", "Turrets", "Ammunition",
  // "Systems", "Power", ...
  category: string;
  cost: number;
  thumbnail: string;          // e.g. "outfit/blaster"
  description: string;
  // Flat attributes ("mass", "outfit space", "weapon capacity", ...).
  attributes: Record<string, number>;
  // Weapon attributes ("velocity", "inaccuracy", "shield damage", ...), for the
  // weapon outfits only.
  weapon: Record<string, number>;
  // The licenses required to buy this outfit — the reference's "licenses" key
  // (Outfit.cpp:385-396): inline values after the key and/or an indented list.
  // ShopPanel::LicenseCost (ShopPanel.cpp:738-761) gates the outfitter's buy
  // on them. (No human-faction outfit requires one at the pin — the avgi and
  // coalition files do; the parse is the reference's regardless.)
  licenses: string[];
  // The thruster flare sprites the engine states — the reference's "flare
  // sprite" / "reverse flare sprite" / "steering flare sprite" keys
  // (Outfit.cpp:316-330), each a sprite family plus the sprite node's optional
  // "scale" child (Drawable.cpp:170-175: one value for both axes, a second
  // positive value for Y). The flight view draws them at the hull's engine
  // points (DrawFlareSprites, Ship.cpp:173-207); the engines the reference
  // aggregates per installed count are these (Outfit.cpp:694-700).
  flareSprites: FlareSprite[];
  reverseFlareSprites: FlareSprite[];
  steeringFlareSprites: FlareSprite[];
}

// One stated flare sprite: the family name (content-relative under images/)
// and the node's scale (1,1 when unstated — the avgi engines scale theirs,
// avgi outfits.txt:362-594).
export interface FlareSprite {
  sprite: string;
  scaleX: number;
  scaleY: number;
}

// Pure parse: read an outfit node into an Outfit. Exported so tests can feed
// the real data in.
export function parseOutfit(node: DataNode, onWarn?: (message: string) => void): Outfit {
  const outfit: Outfit = {
    name: node.tokenOr(1),
    category: '',
    cost: 0,
    thumbnail: '',
    description: '',
    attributes: {},
    weapon: {},
    licenses: [],
    flareSprites: [],
    reverseFlareSprites: [],
    steeringFlareSprites: [],
  };

  for (const child of node.children) {
    const key = child.tokenOr(0);
    if (key === 'category') {
      outfit.category = child.tokenOr(1);
    } else if (key === 'series' || key === 'index' || key === 'plural') {
      // Parsed-but-unused here — the reference uses it for ordering; harmless
      // to skip (a duplicate name is still fine for our milestone display).
      continue;
    } else if (key === 'cost') {
      const n = Number(child.tokenOr(1));
      outfit.cost = Number.isFinite(n) ? n : 0;
    } else if (key === 'thumbnail') {
      outfit.thumbnail = child.tokenOr(1);
    } else if (key === 'description') {
      outfit.description = child.tokenOr(child.getSize() - 1).trim();
    } else if (key === 'weapon') {
      // Flat weapon attributes — scalar children only ("velocity" 12).
      for (const wChild of child.children) {
        const wk = wChild.tokenOr(0);
        if (wChild.getSize() < 2) continue;
        const n = Number(wChild.tokenOr(1));
        if (Number.isFinite(n)) outfit.weapon[wk] = n;
      }
    } else if (
      key === 'flare sprite' || key === 'reverse flare sprite' || key === 'steering flare sprite'
    ) {
      // The reference's flare-sprite keys (Outfit.cpp:316-330): the value is
      // the sprite family; the indented children carry the animation's frame
      // rate (not run — SPEC-0050 Deviations) and the optional "scale"
      // (Drawable.cpp:170-175: one value for both axes, a second positive
      // value for Y).
      const flare: FlareSprite = { sprite: child.tokenOr(1), scaleX: 1, scaleY: 1 };
      for (const grand of child.children) {
        if (grand.tokenOr(0) === 'scale' && grand.getSize() >= 2) {
          const sx = grand.value(1);
          flare.scaleX = sx;
          flare.scaleY = grand.getSize() >= 3 && grand.value(2) > 0 ? grand.value(2) : sx;
        }
      }
      if (key === 'flare sprite') outfit.flareSprites.push(flare);
      else if (key === 'reverse flare sprite') outfit.reverseFlareSprites.push(flare);
      else outfit.steeringFlareSprites.push(flare);
    } else if (key === 'licenses') {
      // Inline values after the key, then the indented list — the reference's
      // Outfit license parsing (Outfit.cpp:385-396). Dedupe, like
      // Outfit::AddLicense (Outfit.cpp:887-893).
      for (let i = 1; i < child.getSize(); ++i) addLicenseName(outfit.licenses, child.token(i));
      for (const grand of child.children) addLicenseName(outfit.licenses, grand.tokenOr(0));
    } else if (child.getSize() >= 2) {
      // Top-level numeric attribute — e.g. "mass" 5. Non-numeric children
      // (sprite/sound references, sub-blocks) are skipped.
      const n = Number(child.tokenOr(1));
      if (Number.isFinite(n)) outfit.attributes[key] = n;
    } else if (!child.hasChildren()) {
      onWarn?.(`outfit "${outfit.name}": unrecognized key "${key}" (line ${child.lineNumber})`);
    }
  }

  // The weapon child's attributes are already stored flat; the weapons file's
  // "weapon" sub-block wraps numeric attributes in quotes — handled above.
  return outfit;
}

// One merged flare entry: the family + scale with the installed counts that
// state it (the reference's pair<Drawable, int> — AddFlareSprites
// Outfit.cpp:189-199 merges by sprite + scale, summing the counts).
export interface FlareEntry {
  sprite: string;
  scaleX: number;
  scaleY: number;
  count: number;
}

// The reference's flare-sprite aggregation (Outfit::Add, Outfit.cpp:694-700:
// every installed outfit's stated sprites go through AddFlareSprites): the
// three lists the flight view draws per engine kind (Ship.cpp:2206-2220).
export interface FlareSpriteLists {
  forward: FlareEntry[];
  reverse: FlareEntry[];
  steering: FlareEntry[];
}

const flareKey = (e: { sprite: string; scaleX: number; scaleY: number }): string =>
  `${e.sprite}|${e.scaleX}|${e.scaleY}`;

export function aggregateFlareSprites(
  installed: readonly { outfit: Outfit; count: number }[],
): FlareSpriteLists {
  const lists: FlareSpriteLists = { forward: [], reverse: [], steering: [] };
  const add = (list: FlareEntry[], flare: FlareSprite, count: number): void => {
    const existing = list.find(e => flareKey(e) === flareKey(flare));
    if (existing) existing.count += count;
    else list.push({ sprite: flare.sprite, scaleX: flare.scaleX, scaleY: flare.scaleY, count });
  };
  for (const { outfit, count } of installed) {
    for (const flare of outfit.flareSprites) add(lists.forward, flare, count);
    for (const flare of outfit.reverseFlareSprites) add(lists.reverse, flare, count);
    for (const flare of outfit.steeringFlareSprites) add(lists.steering, flare, count);
  }
  return lists;
}

// Read a fresh list of outfits from one parsed file's root node.
export function parseOutfits(root: DataNode, onWarn?: (message: string) => void): Outfit[] {
  const outfits: Outfit[] = [];
  for (const node of root.children) {
    if (node.tokenOr(0) === 'outfit') outfits.push(parseOutfit(node, onWarn));
  }
  return outfits;
}

// One license name onto the list, deduped — the reference's Outfit::
// AddLicense (Outfit.cpp:887-893).
function addLicenseName(list: string[], name: string): void {
  if (name && !list.includes(name)) list.push(name);
}

// --- installation feasibility (the reference's Outfit::CanAdd) --------------

// The reference's Outfit::LowerLimit (Outfit.cpp:221-241): most attributes may
// not be pushed below 0; a few families may go slightly below (they appear in
// denominators or are incremented by 1); and a long list has no lower bound at
// all — those are never checked. The tables are the reference's
// MINIMUM_OVERRIDES (Outfit.cpp:46-146), trimmed to the attributes the four
// outfit files this milestone serves actually define.

// Attributes with no lower bound (the reference's nullopt entries).
const NO_LOWER_LIMIT = new Set<string>([
  'shield energy', 'shield fuel', 'shield heat',
  'hull energy', 'hull fuel', 'hull heat', 'hull threshold',
  'energy generation', 'energy consumption',
  'fuel generation', 'fuel consumption', 'fuel energy', 'fuel heat',
  'heat generation', 'flotsam chance',
  'thrusting shields', 'thrusting hull', 'thrusting energy', 'thrusting fuel',
  'thrusting heat', 'thrusting discharge', 'thrusting corrosion',
  'thrusting ion', 'thrusting leak', 'thrusting burn', 'thrusting disruption',
  'thrusting slowing',
  'turning shields', 'turning hull', 'turning energy', 'turning fuel',
  'turning heat', 'turning discharge', 'turning corrosion', 'turning ion',
  'turning leak', 'turning burn', 'turning disruption', 'turning slowing',
  'reverse thrusting shields', 'reverse thrusting hull', 'reverse thrusting energy',
  'reverse thrusting fuel', 'reverse thrusting heat', 'reverse thrusting discharge',
  'reverse thrusting corrosion', 'reverse thrusting ion', 'reverse thrusting leak',
  'reverse thrusting burn', 'reverse thrusting disruption', 'reverse thrusting slowing',
  'afterburner shields', 'afterburner hull', 'afterburner energy', 'afterburner fuel',
  'afterburner heat', 'afterburner discharge', 'afterburner corrosion',
  'afterburner ion', 'afterburner leak', 'afterburner burn', 'afterburner disruption',
  'afterburner slowing',
  'cooling energy',
  'discharge resistance energy', 'discharge resistance fuel', 'discharge resistance heat',
  'corrosion resistance energy', 'corrosion resistance fuel', 'corrosion resistance heat',
  'ion resistance energy', 'ion resistance fuel', 'ion resistance heat',
  'scramble resistance energy', 'scramble resistance fuel', 'scramble resistance heat',
  'leak resistance energy', 'leak resistance fuel', 'leak resistance heat',
  'burn resistance energy', 'burn resistance fuel', 'burn resistance heat',
  'disruption resistance energy', 'disruption resistance fuel', 'disruption resistance heat',
  'slowing resistance energy', 'slowing resistance fuel', 'slowing resistance heat',
  'crew equivalent',
  'cloaking energy', 'cloaking fuel', 'cloaking heat', 'cloaking hull',
  'cloaking repair delay', 'cloaking shields', 'cloaking shield delay',
  'cloaked firing',
]);

// Attributes with an explicit lower bound (the reference's numeric overrides):
// the "protection"/"reduction" family may reach -0.99; the "multiplier"
// family may reach -1.
const LOWER_LIMIT_OVERRIDES: Record<string, number> = {
  'shield protection': -0.99, 'hull protection': -0.99, 'energy protection': -0.99,
  'fuel protection': -0.99, 'heat protection': -0.99, 'piercing protection': -0.99,
  'force protection': -0.99, 'discharge protection': -0.99, 'drag reduction': -0.99,
  'corrosion protection': -0.99, 'inertia reduction': -0.99, 'ion protection': -0.99,
  'scramble protection': -0.99, 'leak protection': -0.99, 'burn protection': -0.99,
  'disruption protection': -0.99, 'slowing protection': -0.99,
  'hull multiplier': -1., 'hull repair multiplier': -1., 'hull energy multiplier': -1.,
  'hull fuel multiplier': -1., 'hull heat multiplier': -1.,
  'cloaked repair multiplier': -1., 'shield multiplier': -1.,
  'shield generation multiplier': -1., 'shield energy multiplier': -1.,
  'shield fuel multiplier': -1., 'shield heat multiplier': -1.,
  'cloaked regen multiplier': -1., 'acceleration multiplier': -1.,
  'turn multiplier': -1., 'turret turn multiplier': -1.,
};

// The lower bound for one attribute: null = no lower bound (never checked),
// otherwise the minimum the aggregated value may not fall below.
export function attributeLowerLimit(name: string): number | null {
  if (NO_LOWER_LIMIT.has(name)) return null;
  // The reference's special case (Outfit::CanAdd): "required crew" may not go
  // below 1 for a non-automaton ship — every ship here is crewed, so the
  // minimum is 1.
  if (name === 'required crew') return 1;
  const override = LOWER_LIMIT_OVERRIDES[name];
  return override !== undefined ? override : 0;
}

// The reference's Outfit::CanAdd (Outfit.cpp:659-687): the maximum number of
// `count` instances of `outfit` that can be added to a set of aggregated ship
// attributes without any attribute falling below its lower bound. Returns the
// number that fits — for a positive count, <= 0 means it does not fit; for a
// negative count (removal), the result is 0 when removal would violate a
// bound and negative when it is allowed.
export function canAddAttributes(
  aggregated: Map<string, number>,
  outfit: Outfit,
  count: number,
): number {
  for (const [name, value] of Object.entries(outfit.attributes)) {
    if (!value) continue;
    const minimum = attributeLowerLimit(name);
    if (minimum === null) continue;
    const current = aggregated.get(name) ?? 0;
    if (current + value * count < minimum) {
      // The reference's integer division truncates toward zero (and has no
      // negative zero — normalize it away).
      const fitted = Math.trunc((current - minimum) / -value);
      count = fitted === 0 ? 0 : fitted;
    }
  }
  return count;
}
