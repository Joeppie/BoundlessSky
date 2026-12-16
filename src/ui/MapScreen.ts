// The star map — the reference's MapPanel/MapDetailPanel, reduced to this
// milestone's model (endless-sky/source/MapPanel.cpp, MapDetailPanel.cpp):
//   - it charts the systems the pilot has SEEN (PlayerInfo::seen), rings for
//     visited systems and dim rings for seen-but-unvisited ones, and links only
//     between two seen systems with at least one visited end (the link cache
//     filter, MapPanel.cpp:1361-1378) — unknown links are absent, never dotted;
//   - names show only for systems the pilot knows (KnowsName);
//   - a plain click on a system plots the course (onPlot → the reference's
//     MapPanel::Select → distance.Plan); a click on the current system clears
//     the plan; ctrl+click selects without plotting;
//   - the travel plan is drawn as a highlighted chain in the reference's order
//     (the back is the next hop), yellow, blue for the segment being jumped;
//   - the route-error label shows the reference's four strings verbatim
//     (MapPanel.cpp:733-736) with the reference's precedence;
//   - 'm' / Escape / 'd' close it; +/- (and the wheel) zoom, drag pans — the
//     reference's zoom ladder is 1.5^steps clamped to ±2.
// The discovery surface (SPEC-0049, the owner's ask 2026-12-16 — "see where
// a ship can be bought, or an outfit"): the reference's Find facility
// (MapPanel::Find, MapPanel.cpp:1075-1116 — name search over the charted
// systems, then their planets, Format::Search matching, select + center, no
// course planned) as an inline field, and the selected system's planet
// listing with shipyard/outfitter presence (the MapPlanetCard reads,
// MapPlanetCard.cpp:51-52, :215-219) as a text list.
// Not modeled (docs/LIMITS.md): planet cards beyond that listing (sprites,
// government/reputation/visited rows) / orbit radar / trade prices, the
// star-icon mode, shift+click plan appending, fuel-weighted routing and
// fog of war; rings draw at a fixed screen size rather than scaling with zoom.
// The debug view (SPEC-0044, a testing tool): while the session-scoped reveal
// flag in game/Cheats.ts holds, the map charts the ENTIRE universe — every
// system with its links and its name — instead of the seen set; off by
// default and on reload, normal charting untouched while it is off.
// The mission pointers draw as the reference's DrawPointer triangles (fixed
// screen-pixel sizes, black backing, bigger for the satisfied mission —
// pointerOffsets above; MapPanel.cpp:204-211), and a focusSystem option lets
// the app open the map centered on a system (the mission screen's "view on
// map" jump).

import type { Audio } from '../audio/Audio';
import type { PlayerInfo } from '../game/PlayerInfo';
import { blinkMissionIndicator, type MapMissionMarker } from '../game/MissionMap';
import { planRoute, type UniverseEntry } from '../data/UniverseData';
import { bindingMatches, normalizeKey } from '../game/KeyBindings';
import { isDebugMapRevealed } from '../game/Cheats';
import { loadPlanetServices, type PlanetServices } from '../data/PlanetData';

const SVG_NS = 'http://www.w3.org/2000/svg';

// The reference's ring sizes (MapPanel.cpp:196-197: OUTER 6, INNER 3.5 map
// units) and link geometry (LINK_WIDTH 1.2, LINK_OFFSET 7, plan width 1.6).
const RING_OUTER = 6;
const RING_INNER = 3.5;
const LINK_WIDTH = 1.2;
const PLAN_WIDTH = 1.6;
// The reference's zoom ladder: Zoom() = pow(1.5, anim), anim clamped ±2.
const ZOOM_MIN = Math.pow(1.5, -2);
const ZOOM_MAX = Math.pow(1.5, 2);


// The reference's map colors (data/_ui/interfaces.txt:200-210).
const LINK_COLOR = 'rgba(153, 153, 153, 0.6)';
const PLAN_COLOR = 'rgb(128, 102, 0)';
const PLAN_JUMPING_COLOR = 'rgb(0, 26, 140)';
const NAME_COLOR = 'rgba(153, 153, 153, 0.6)';
const NAME_COLOR_DIM = 'rgba(153, 153, 153, 0.3)';
const VISITED_FILL = '#7fd4ff';
const UNSEEN_FILL = '#151515';
const UNSEEN_STROKE = 'rgba(150, 150, 150, 0.45)';
// The mission markers (MapPanel::DrawMissions): the reference's "active
// mission" (.2 .7 1.) and "blocked mission" (0 .4 .6) colors,
// interfaces.txt:94-97; the blink rung is the reference's black
// (MapPanel.cpp:1761).
const MISSION_COLOR = 'rgb(51, 178, 255)';
const MISSION_BLOCKED_COLOR = 'rgb(0, 102, 153)';
const MISSION_BLINK_COLOR = 'rgb(0, 0, 0)';
// The waypoint-color kinds — waypoint, stopover, marked, tracked
// (MapPanel.cpp:1765-1776): the "waypoint" color (.1 .2 .9 1. =
// rgb(26,51,230)), interfaces.txt:99.
const WAYPOINT_COLOR = 'rgb(26, 51, 230)';
// The available/unavailable job pointers (MapPanel.cpp:1734-1745, :1778-
// 1787): the "available job" color (.9 .6 0. 1. = rgb(230,153,0)) and the
// "unavailable job" color (.5 .3 0. 1. = rgb(128,77,0)), interfaces.txt:
// 90,92.
const JOB_AVAILABLE_COLOR = 'rgb(230, 153, 0)';
const JOB_UNAVAILABLE_COLOR = 'rgb(128, 77, 0)';
// The pointer angle offset between missions on the same system
// (MISSION_POINTERS_ANGLE_DELTA, MapPanel.cpp:74).
const MISSION_POINTER_ANGLE_DELTA = 30;

// The pointer geometry — the reference's DrawPointer (MapPanel.cpp:204-211)
// over PointerShader (shaders/pointer.vert:22-29): the triangle sits on the
// system's 30°×angleIndex angle with its tip toward the system center — the
// tip at |offset| px from the center, the base at |offset|+height px out, the
// base corners at ±size.x/2 across the angle (the shader's wing axis). The
// color pointer: width 8 (half 4), height 15, offset -6 (MapPanel.cpp:210);
// the satisfied mission's pointer is bigger — width 9, height 17 (:211, the
// bool adds 1/2). The black backing draws first, a size larger: width 14
// (half 7), height 19, offset -4 (:209). All sizes are screen pixels — the
// reference draws them unscaled by zoom, so they read at every zoom level.
// Reduction: the shader's frag pass tapers the triangle's edges (alpha
// shaping, pointer.frag:24-30); these draw solid — the shape and the colors
// carry the read.
export interface PointerTriangle {
  // The three corners as offsets from the system's center, in screen pixels:
  // the tip (closest to the system) and the two base corners.
  tip: { x: number; y: number };
  baseA: { x: number; y: number };
  baseB: { x: number; y: number };
}

export interface PointerShape {
  color: PointerTriangle;
  backing: PointerTriangle;
}

// Exported for tests: the offsets of the two triangles at the per-system
// pointer index.
export function pointerOffsets(angleIndex: number, bigger: boolean): PointerShape {
  const angle = (MISSION_POINTER_ANGLE_DELTA * angleIndex * Math.PI) / 180;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  // The wing axis, perpendicular to the angle (pointer.vert:28).
  const px = -uy;
  const py = ux;
  const tri = (tipDist: number, baseDist: number, halfWidth: number): PointerTriangle => ({
    tip: { x: -ux * tipDist, y: -uy * tipDist },
    baseA: { x: -ux * baseDist + px * halfWidth, y: -uy * baseDist + py * halfWidth },
    baseB: { x: -ux * baseDist - px * halfWidth, y: -uy * baseDist - py * halfWidth },
  });
  return {
    color: bigger ? tri(6, 23, 4.5) : tri(6, 21, 4),
    backing: bigger ? tri(4, 25, 7.5) : tri(4, 23, 7),
  };
}

// The SVG path of a triangle placed at the given screen center. Exported for
// tests.
export function trianglePath(
  center: { x: number; y: number },
  tri: PointerTriangle,
): string {
  const pt = (o: { x: number; y: number }): string =>
    `${(center.x + o.x).toFixed(1)},${(center.y + o.y).toFixed(1)}`;
  return `M ${pt(tri.tip)} L ${pt(tri.baseA)} L ${pt(tri.baseB)} Z`;
}

// The markers the map draws: every marker whose system sits on the chart —
// the pointer draws at the system's map position whether or not the pilot
// has seen the system (the reference's DrawMissions carries no seen check,
// MapPanel.cpp:1713-1788 — the pointer sits where no ring is drawn, and
// that is exactly how the map tells a pilot where an uncharted mission
// destination is, SPEC-0040.4). A system off the chart entirely carries no
// position to draw at. Exported for tests.
export function markersToDraw(
  universe: Map<string, UniverseEntry>,
  markers: MapMissionMarker[],
): MapMissionMarker[] {
  return markers.filter(marker => universe.has(marker.system));
}

// The charted set — the systems the map charts (SPEC-0044): the seen systems
// in normal charting (the seen rule above; unknown names drop out), the whole
// universe while the debug reveal flag holds (the debug view draws every
// system, link and name). Exported for tests.
export function chartedSystems(
  universe: Map<string, UniverseEntry>,
  seen: Iterable<string>,
  revealAll: boolean,
): Set<string> {
  if (revealAll) return new Set(universe.keys());
  return new Set([...seen].filter(name => universe.has(name)));
}

// The reference's Format::Search (text/Format.cpp:1019-1026): the
// case-insensitive substring match — the index of the first hit, -1 when the
// name carries none. Exported for tests.
export function searchIndex(name: string, query: string): number {
  return name.toLowerCase().indexOf(query.toLowerCase());
}

export interface MapFindMatch {
  // The system Find selects and centers.
  system: string;
  // The planet the query matched; null when a system name matched.
  planet: string | null;
  // The match index (Format::Search) — the smaller one wins.
  index: number;
}

// The reference's MapPanel::Find (MapPanel.cpp:1075-1116): the best match
// over the charted systems by name, then the charted systems' planets by
// name. The reference iterates GameData's std::maps alphabetically — the
// charted systems and the planet candidates sort the same here, so equal
// indices resolve the same way (the alphabetically first name, systems ahead
// of planets — a planet only beats a system on a strictly smaller index); a
// match at index 0 (the query is a prefix of the name) wins at once, the
// reference's `if(!index)` early return (:1088, :1104). The charted set
// carries the reference's CanView gate (SPEC-0049.2). No course is planned —
// the reference's Find selects and centers only. Exported for tests.
export function findMapTarget(
  query: string,
  charted: Iterable<string>,
  universe: Map<string, UniverseEntry>,
): MapFindMatch | null {
  const q = query.trim();
  if (!q) return null;
  let best: MapFindMatch | null = null;
  const systems = [...charted].filter(name => universe.has(name)).sort();
  for (const name of systems) {
    const index = searchIndex(name, q);
    if (index >= 0 && (!best || index < best.index)) {
      best = { system: name, planet: null, index };
      if (index === 0) return best;
    }
  }
  const planets: Array<{ planet: string; system: string }> = [];
  for (const name of systems) {
    for (const planet of universe.get(name)!.planetNames ?? []) {
      planets.push({ planet, system: name });
    }
  }
  // GameData::Planets() iterates alphabetically by planet name; the system
  // breaks ties the reference's one-planet-one-system data never poses.
  planets.sort((a, b) => (a.planet === b.planet
    ? (a.system < b.system ? -1 : a.system > b.system ? 1 : 0)
    : (a.planet < b.planet ? -1 : 1)));
  for (const { planet, system } of planets) {
    const index = searchIndex(planet, q);
    if (index >= 0 && (!best || index < best.index)) {
      best = { system, planet, index };
      if (index === 0) return best;
    }
  }
  return best;
}

export interface MapDetailRow {
  planet: string;
  hasShipyard: boolean;
  hasOutfitter: boolean;
}

// The selected system's planet listing (SPEC-0049.4 — the reference's
// GeneratePlanetCards, MapDetailPanel.cpp:542-566, reduced to text rows):
// the system's named planets in document order, deduped by name (the
// reference's `shown` set, :545/:556 — a ringworld's repeated planet lists
// once), each carrying its shipyard/outfitter presence from the services
// index (buildPlanetServices, src/data/PlanetData.ts). The index null (not
// loaded yet, or the load failed) leaves the flags false — the render draws
// the name alone until it resolves. Exported for tests.
export function systemDetailRows(
  entry: UniverseEntry | undefined,
  services: Map<string, PlanetServices> | null,
): MapDetailRow[] {
  const rows: MapDetailRow[] = [];
  const seen = new Set<string>();
  for (const planet of entry?.planetNames ?? []) {
    if (seen.has(planet)) continue;
    seen.add(planet);
    const svc = services?.get(planet);
    rows.push({
      planet,
      hasShipyard: svc?.hasShipyard ?? false,
      hasOutfitter: svc?.hasOutfitter ?? false,
    });
  }
  return rows;
}

// One service row of the detail listing — the reference's card draws the
// "Shipyard"/"Outfitter" labels (MapPlanetCard.cpp:215-219); the port tags
// the planet's name with them when present.
function serviceTag(label: string): HTMLElement {
  const tag = document.createElement('span');
  tag.className = 'map-detail-service';
  tag.textContent = label;
  return tag;
}

export interface MapScreenOptions {
  audio: Audio;
  player: PlayerInfo;
  universe: Map<string, UniverseEntry>;
  // Plot a course to a system (the reference's MapPanel::Select →
  // distance.Plan): resolves with the route-error string to show, or null.
  onPlot: (systemName: string) => Promise<{ error: string | null }>;
  // Whether the flagship has any drive — the route-error precedence's second
  // rung (MapPanel.cpp:733-746). Resolved once and cached.
  checkDrive: () => Promise<boolean>;
  // The mission markers (MapPanel::DrawMissions): one per accepted mission's
  // destination system. Resolved async (the planet→system index is a fetch);
  // the map re-renders when they arrive.
  missionMarkers?: () => Promise<MapMissionMarker[]> | MapMissionMarker[];
  // The focused system (the mission screen's "view on map" jump, owner ask
  // 2026-12-06): the map opens centered on it with the selection ring on it,
  // so the destination the jump came for is the first thing on screen. Null or
  // absent: the reference's open — the player's own system selected
  // (MapPanel.cpp:236-240).
  focusSystem?: string | null;
  onClose: () => void;
}

export class MapScreen {
  readonly element: HTMLElement;
  private audio: Audio;
  private player: PlayerInfo;
  private universe: Map<string, UniverseEntry>;
  private onPlot: (systemName: string) => Promise<{ error: string | null }>;
  private checkDrive: () => Promise<boolean>;
  private onClose: () => void;
  // The mission markers (MapPanel::DrawMissions) — resolved async, re-rendered
  // when they arrive.
  private markers: MapMissionMarker[] = [];

  private svg: SVGSVGElement | null = null;
  private bannerEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;
  private legendEl: HTMLElement | null = null;
  // The Find field (SPEC-0049 — the reference's MapPanel::Find dialog as an
  // inline field) and the selected system's planet-service listing.
  private findInput: HTMLInputElement | null = null;
  private detailEl: HTMLElement | null = null;
  // The shipyard/outfitter presence per planet (buildPlanetServices) —
  // resolved async like the mission markers; the listing draws the names
  // alone until it arrives.
  private services: Map<string, PlanetServices> | null = null;
  // The focused system (the "view on map" jump) — centered on open.
  private focusSystem: string | null;

  private selected = '';
  private routeError: string | null = null;
  private hasDrive: boolean | null = null;

  // The view: map-space center + zoom (the reference's center/Zoom()).
  private centerX = 0;
  private centerY = 0;
  private zoom = 1;
  private fitScale = 1;
  private width = 0;
  private height = 0;

  private destroyed = false;
  private dragging: { x: number; y: number; moved: boolean } | null = null;
  private mouseUpHandler = () => { this.dragging = null; };
  // The deadline blink's frame counter — the reference's step (MapPanel::
  // Step's ++step, MapPanel.cpp:346) driving BlinkMissionIndicator
  // (:216-230). This map renders on events, so the blink runs a frame
  // loop while a deadline marker is on the map — the only markers that
  // blink (MapMissionMarker.daysLeft non-null).
  private blinkFrame = 0;
  private blinkLoopHandle = 0;

  private syncBlinkLoop(): void {
    const blinking = this.markers.some(m => m.kind === 'destination' && m.daysLeft !== null);
    if (blinking && !this.blinkLoopHandle) {
      const tick = (): void => {
        if (this.destroyed) { this.blinkLoopHandle = 0; return; }
        this.blinkFrame += 1;
        this.render();
        this.blinkLoopHandle = requestAnimationFrame(tick);
      };
      this.blinkLoopHandle = requestAnimationFrame(tick);
    } else if (!blinking && this.blinkLoopHandle) {
      cancelAnimationFrame(this.blinkLoopHandle);
      this.blinkLoopHandle = 0;
      this.blinkFrame = 0;
    }
  }

  constructor(options: MapScreenOptions) {
    this.audio = options.audio;
    this.player = options.player;
    this.universe = options.universe;
    this.onPlot = options.onPlot;
    this.checkDrive = options.checkDrive;
    this.onClose = options.onClose;
    this.focusSystem = options.focusSystem ?? null;
    // The focused system carries the selection (the "view on map" jump);
    // without one the map opens on the player's system (the reference's open).
    this.selected = this.focusSystem ?? this.player.systemName;

    this.element = document.createElement('div');
    this.element.className = 'map-overlay';

    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'map-banner';
    this.errorEl = document.createElement('div');
    this.errorEl.className = 'map-route-error';

    // The mission-marker legend — shown only while the map draws markers.
    // An addition of ours: the reference's DrawKey explains the coloring
    // modes (reputation by default, MapPanel.cpp:499), not the mission
    // pointers, which carry no reference legend.
    this.legendEl = document.createElement('div');
    this.legendEl.className = 'map-legend';
    this.legendEl.hidden = true;
    const legendRow = (color: string, label: string) => {
      const row = document.createElement('div');
      row.className = 'map-legend-row';
      const dot = document.createElement('span');
      dot.className = 'map-legend-dot';
      dot.style.background = color;
      row.append(dot, document.createTextNode(label));
      return row;
    };
    this.legendEl.append(
      legendRow(MISSION_COLOR, 'Mission destination'),
      legendRow(MISSION_BLOCKED_COLOR, 'Blocked mission'),
      legendRow(WAYPOINT_COLOR, 'Waypoint / stopover / mark / tracked'),
      legendRow(JOB_AVAILABLE_COLOR, 'Available job; can accept'),
      legendRow(JOB_UNAVAILABLE_COLOR, 'Unavailable job; cannot accept'),
    );

    // The Find field (SPEC-0049) — top-left; the reference's dialog asks
    // "Search for:", the field carries it as its placeholder. 'f' focuses it
    // (handleKey); Enter or the button submits.
    const findBox = document.createElement('div');
    findBox.className = 'map-find';
    this.findInput = document.createElement('input');
    this.findInput.type = 'text';
    this.findInput.className = 'map-find-input';
    this.findInput.placeholder = 'Search for:';
    this.findInput.spellcheck = false;
    this.findInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.runFind();
      }
    });
    const findButton = document.createElement('button');
    findButton.type = 'button';
    findButton.className = 'map-button';
    findButton.textContent = 'Find';
    findButton.addEventListener('mouseenter', () => this.audio.play('soft'));
    findButton.addEventListener('click', () => this.runFind());
    findBox.append(this.findInput, findButton);

    // The selected system's planet-service listing (SPEC-0049.4) — below the
    // Find field; the legend keeps the bottom-left.
    this.detailEl = document.createElement('div');
    this.detailEl.className = 'map-detail';

    const buttons = document.createElement('div');
    buttons.className = 'map-buttons';
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'map-button';
    done.innerHTML = '<span class="menu-key">D</span> Done';
    done.addEventListener('mouseenter', () => this.audio.play('soft'));
    done.addEventListener('click', () => { this.audio.play('normal'); this.onClose(); });
    const zoomIn = document.createElement('button');
    zoomIn.type = 'button';
    zoomIn.className = 'map-button';
    zoomIn.textContent = '+';
    zoomIn.addEventListener('mouseenter', () => this.audio.play('soft'));
    zoomIn.addEventListener('click', () => this.zoomBy(1.5));
    const zoomOut = document.createElement('button');
    zoomOut.type = 'button';
    zoomOut.className = 'map-button';
    zoomOut.textContent = '−';
    zoomOut.addEventListener('mouseenter', () => this.audio.play('soft'));
    zoomOut.addEventListener('click', () => this.zoomBy(1 / 1.5));
    buttons.append(done, zoomIn, zoomOut);

    this.element.append(this.bannerEl, this.errorEl, buttons, this.legendEl, findBox, this.detailEl);

    this.checkDrive().then((has) => {
      this.hasDrive = has;
      if (!this.destroyed) this.refreshError();
    });
    // The service listing's presence index (SPEC-0049.4) — resolved async;
    // the listing re-renders when it arrives, names alone until then.
    loadPlanetServices((message) => console.warn(message)).then((services) => {
      if (this.destroyed) return;
      this.services = services;
      this.render();
    }).catch((err) => console.warn('the planet services index failed to load', err));
    if (options.missionMarkers) {
      Promise.resolve(options.missionMarkers()).then((markers) => {
        if (this.destroyed) return;
        this.markers = markers;
        this.render();
      });
    }
    this.mountMap();
  }

  // --- the map surface ──────────────────────────────────────────────────────

  private mountMap(): void {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'map-svg');
    this.svg = svg;
    this.element.insertBefore(svg, this.bannerEl);

    svg.addEventListener('click', (event) => this.handleClick(event));
    svg.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.zoomBy(event.deltaY < 0 ? 1.5 : 1 / 1.5);
    }, { passive: false });
    svg.addEventListener('mousedown', (event) => {
      this.dragging = { x: event.clientX, y: event.clientY, moved: false };
    });
    svg.addEventListener('mousemove', (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.dragging.x;
      const dy = event.clientY - this.dragging.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragging.moved = true;
      this.dragging.x = event.clientX;
      this.dragging.y = event.clientY;
      const scale = this.pxPerUnit();
      this.centerX -= dx / scale;
      this.centerY -= dy / scale;
      this.render();
    });
    window.addEventListener('mouseup', this.mouseUpHandler);

    this.fitView();
    // The focus override (the "view on map" jump): center the view on the
    // focused system instead of the seen region's bounding box. An unknown
    // name keeps the fitted view.
    if (this.focusSystem) {
      const focused = this.universe.get(this.focusSystem);
      if (focused) {
        this.centerX = focused.pos.x;
        this.centerY = focused.pos.y;
      }
    }
    this.render();
  }

  // Fit the charted systems into the viewport (the reference centers on the
  // selected system at open; here the whole charted region fits — the seen
  // set in normal charting, the whole universe in the debug view, SPEC-0044).
  private fitView(): void {
    const rect = this.element.getBoundingClientRect();
    this.width = rect.width || 1200;
    this.height = rect.height || 800;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;
    const charted = chartedSystems(
      this.universe, this.player.seenSystems, isDebugMapRevealed());
    for (const name of charted) {
      const entry = this.universe.get(name);
      if (!entry) continue;
      count += 1;
      minX = Math.min(minX, entry.pos.x);
      maxX = Math.max(maxX, entry.pos.x);
      minY = Math.min(minY, entry.pos.y);
      maxY = Math.max(maxY, entry.pos.y);
    }
    if (count === 0) return;
    const spanX = Math.max(200, maxX - minX);
    const spanY = Math.max(200, maxY - minY);
    this.fitScale = Math.min(this.width / spanX, this.height / spanY) * 0.85;
    this.centerX = (minX + maxX) / 2;
    this.centerY = (minY + maxY) / 2;
  }

  private pxPerUnit(): number {
    return this.fitScale * this.zoom;
  }

  private toScreen(x: number, y: number): { x: number; y: number } {
    const scale = this.pxPerUnit();
    return {
      x: (x - this.centerX) * scale + this.width / 2,
      y: (y - this.centerY) * scale + this.height / 2,
    };
  }

  private zoomBy(factor: number): void {
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, this.zoom * factor));
    if (next === this.zoom) return;
    this.zoom = next;
    this.audio.play('soft');
    this.render();
  }

  // --- interaction ──────────────────────────────────────────────────────────

  private handleClick(event: MouseEvent): void {
    if (this.dragging?.moved) return;
    const target = event.target as Element;
    const name = target.getAttribute('data-system-name');
    if (!name) return;
    this.audio.play('normal');
    this.select(name, event.ctrlKey || event.metaKey);
  }

  // The reference's MapPanel::Select: a click on the current system clears the
  // plan; ctrl+click selects without plotting; a plain click plots (or shows
  // the route error).
  private select(name: string, selectOnly: boolean): void {
    this.selected = name;
    if (name === this.player.systemName) {
      this.player.clearTravelPlan();
      this.routeError = null;
      this.render();
      return;
    }
    if (selectOnly) {
      this.refreshError();
      this.render();
      return;
    }
    this.onPlot(name).then((result) => {
      if (this.destroyed) return;
      this.routeError = result.error;
      this.render();
    });
  }

  // The reference's route-error precedence (MapPanel.cpp:733-746): no flagship,
  // then no drive, then visited-but-unreachable, then seen-but-unmapped.
  private refreshError(): void {
    if (this.selected === this.player.systemName) {
      this.routeError = null;
      return;
    }
    if (!this.player.flagship()) {
      this.routeError = 'You do not have a flagship to jump with!';
      return;
    }
    if (this.hasDrive === false) {
      this.routeError = 'You do not have a drive installed to be able to jump!';
      return;
    }
    const route = planRoute(
      this.universe,
      this.player.visitedSystems,
      this.player.seenSystems,
      this.player.systemName,
      this.selected,
    );
    if (route) {
      this.routeError = null;
      return;
    }
    this.routeError = this.player.canView(this.selected)
      ? 'You have no available route to this system.'
      : 'You have not yet mapped a route to this system.';
  }

  handleKey(event: KeyboardEvent): boolean {
    // The Find field takes the keyboard while it holds focus (SPEC-0049.5):
    // the map's close/zoom keys do not act on keys typed into it — the same
    // typing guard the cheats menu's fields carry (CheatMenuScreen.handleKey).
    const typing = event.target instanceof HTMLInputElement
      || event.target instanceof HTMLTextAreaElement;
    if (typing) return false;
    // The map's keys read the live bindings (SPEC-0012): the close set is
    // the MAP and ABORT bindings plus the reference's hardcoded 'd'
    // (MapPanel.cpp:775 — the port's Escape role is Abort, so the close
    // ties to the MAP and ABORT bindings); the zoom keys are the
    // ZOOM_IN / ZOOM_OUT bindings.
    const canonical = normalizeKey(event.key);
    if (bindingMatches('map', event) || bindingMatches('abort', event) || canonical === 'd') {
      this.audio.play('normal');
      this.onClose();
      return true;
    }
    if (bindingMatches('zoomIn', event)) {
      this.zoomBy(1.5);
      return true;
    }
    if (bindingMatches('zoomOut', event)) {
      this.zoomBy(1 / 1.5);
      return true;
    }
    // 'f' — the reference's Find key (MapPanel.cpp:808, hardcoded in KeyDown
    // as 'd' is at :775): focus the search field (SPEC-0049.6).
    if (canonical === 'f') {
      this.audio.play('soft');
      this.findInput?.focus();
      this.findInput?.select();
      return true;
    }
    return false;
  }

  // The Find submission (SPEC-0049.1/.3): the best match over the charted
  // set (findMapTarget), selected and centered without a course plotted —
  // the reference's Find never plans (MapPanel.cpp:1075-1116 carries no
  // distance.Plan). No match: nothing changes, as in the reference.
  private runFind(): void {
    const charted = chartedSystems(
      this.universe, this.player.seenSystems, isDebugMapRevealed());
    const match = findMapTarget(this.findInput?.value ?? '', charted, this.universe);
    if (!match) return;
    this.audio.play('normal');
    this.selected = match.system;
    const entry = this.universe.get(match.system);
    if (entry) {
      // The reference's CenterOnSystem (:1176-1184) — the port centers at
      // once, as the focusSystem jump does (mountMap).
      this.centerX = entry.pos.x;
      this.centerY = entry.pos.y;
    }
    this.refreshError();
    this.render();
  }

  // --- rendering ────────────────────────────────────────────────────────────

  render(): void {
    if (!this.svg || this.destroyed) return;
    const svg = this.svg;
    svg.innerHTML = '';
    this.width = this.element.clientWidth || this.width;
    this.height = this.element.clientHeight || this.height;

    const current = this.player.systemName;
    // The charted set: the seen systems, or the whole universe while the
    // debug reveal flag holds (SPEC-0044 — the debug view).
    const reveal = isDebugMapRevealed();
    const seen = chartedSystems(this.universe, this.player.seenSystems, reveal);

    // Links — in normal charting only between two seen systems with at least
    // one visited end (MapPanel.cpp:1361-1378); halved alpha when neither end
    // is the current system (closeColor vs farColor). The debug view (SPEC-0044)
    // draws every link of the universe once.
    const drawn = new Set<string>();
    const linkGroup = document.createElementNS(SVG_NS, 'g');
    for (const name of seen) {
      const entry = this.universe.get(name)!;
      for (const link of entry.links) {
        const other = this.universe.get(link);
        if (!other || (!reveal && !this.player.hasSeen(link))) continue;
        const key = name < link ? `${name}|${link}` : `${link}|${name}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        if (!reveal && !this.player.hasVisited(name) && !this.player.hasVisited(link)) continue;
        const a = this.toScreen(entry.pos.x, entry.pos.y);
        const b = this.toScreen(other.pos.x, other.pos.y);
        const line = document.createElementNS(SVG_NS, 'line');
        const close = name === current || link === current;
        line.setAttribute('x1', a.x.toFixed(1));
        line.setAttribute('y1', a.y.toFixed(1));
        line.setAttribute('x2', b.x.toFixed(1));
        line.setAttribute('y2', b.y.toFixed(1));
        line.setAttribute('class', 'map-link');
        line.setAttribute('stroke', close ? LINK_COLOR : 'rgba(153, 153, 153, 0.3)');
        line.setAttribute('stroke-width', String(LINK_WIDTH));
        linkGroup.appendChild(line);
      }
    }
    svg.appendChild(linkGroup);

    // The travel plan — the reference's order (front = destination, back =
    // next hop), drawn back→front; yellow, blue for the segment being jumped.
    const plan = this.player.travelPlan;
    if (plan.length > 0) {
      const planGroup = document.createElementNS(SVG_NS, 'g');
      const jumping = this.isJumpingTo(plan[plan.length - 1]);
      for (let i = plan.length - 1; i > 0; i -= 1) {
        const from = this.universe.get(plan[i]);
        const to = this.universe.get(plan[i - 1]);
        if (!from || !to) continue;
        const a = this.toScreen(from.pos.x, from.pos.y);
        const b = this.toScreen(to.pos.x, to.pos.y);
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', a.x.toFixed(1));
        line.setAttribute('y1', a.y.toFixed(1));
        line.setAttribute('x2', b.x.toFixed(1));
        line.setAttribute('y2', b.y.toFixed(1));
        line.setAttribute('class', 'map-link map-link--plan');
        line.setAttribute('stroke', i === plan.length - 1 && jumping ? PLAN_JUMPING_COLOR : PLAN_COLOR);
        line.setAttribute('stroke-width', String(PLAN_WIDTH));
        planGroup.appendChild(line);
      }
      svg.appendChild(planGroup);
    }

    // Systems — rings (visited bright, seen-unvisited dim) + selection ring.
    for (const name of seen) {
      const entry = this.universe.get(name)!;
      const p = this.toScreen(entry.pos.x, entry.pos.y);
      const visited = this.player.hasVisited(name);
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('cx', p.x.toFixed(1));
      ring.setAttribute('cy', p.y.toFixed(1));
      ring.setAttribute('r', String(RING_OUTER));
      ring.setAttribute('class', 'map-ring');
      ring.setAttribute('data-system-name', name);
      if (visited) {
        ring.setAttribute('fill', VISITED_FILL);
        ring.setAttribute('stroke', VISITED_FILL);
      } else {
        ring.setAttribute('fill', UNSEEN_FILL);
        ring.setAttribute('stroke', UNSEEN_STROKE);
      }
      ring.setAttribute('stroke-width', String(RING_OUTER - RING_INNER));
      svg.appendChild(ring);
      if (name === this.selected) {
        const sel = document.createElementNS(SVG_NS, 'circle');
        sel.setAttribute('cx', p.x.toFixed(1));
        sel.setAttribute('cy', p.y.toFixed(1));
        sel.setAttribute('r', String(RING_OUTER + 5));
        sel.setAttribute('class', 'map-ring map-ring--selected');
        svg.appendChild(sel);
      }
      // Names — in normal charting only for systems the pilot knows
      // (KnowsName); full for the player's and the selected system, half
      // alpha otherwise. The debug view (SPEC-0044) names every charted
      // system.
      if (reveal || this.player.knowsName(name)) {
        const label = document.createElementNS(SVG_NS, 'text');
        label.setAttribute('x', p.x.toFixed(1));
        label.setAttribute('y', (p.y + RING_OUTER + 12).toFixed(1));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('class', 'map-name');
        label.setAttribute('fill', name === current || name === this.selected ? NAME_COLOR : NAME_COLOR_DIM);
        label.textContent = name;
        svg.appendChild(label);
      }
    }

    // Mission markers (MapPanel::DrawMissions :1713-1788): one per accepted
    // mission — the destination pointer and the four waypoint-color kinds
    // (waypoint, stopover, marked, tracked) — plus one per available job at
    // its destination's system (available/unavailable job colors). The
    // per-system 30° angle index and the 12/system cap are the builder's
    // accounting (MissionMap.ts). Each pointer is the reference's DrawPointer
    // triangle (MapPanel.cpp:204-211, pointerOffsets above): a black backing
    // with the colored triangle on it, tip toward the system center, sized in
    // screen pixels so it reads at every zoom; the satisfied mission's
    // pointer draws bigger (the reference's `bigger` flag, :211), the
    // deadline blink turns the color rung black (BlinkMissionIndicator,
    // :216-230). Every charted system can carry a marker, seen or not
    // (markersToDraw — SPEC-0040.4).
    let drawnMarkers = 0;
    for (const marker of markersToDraw(this.universe, this.markers)) {
      const entry = this.universe.get(marker.system);
      if (!entry) continue;
      const p = this.toScreen(entry.pos.x, entry.pos.y);
      let fill: string;
      let bigger = false;
      if (marker.kind === 'destination') {
        // The reference's color pick (MapPanel.cpp:1759-1761): blink →
        // black; satisfied (and the deadline still open) → active; else
        // blocked. The bigger flag rides the same isSatisfied reading
        // (:1758-1762): satisfied with the deadline open, blink phase
        // aside.
        const blink = blinkMissionIndicator(marker.daysLeft, this.blinkFrame);
        const satisfied = marker.satisfied && blink.ok;
        bigger = satisfied;
        fill = blink.blink ? MISSION_BLINK_COLOR
          : satisfied ? MISSION_COLOR : MISSION_BLOCKED_COLOR;
      } else if (marker.kind === 'available job') {
        fill = JOB_AVAILABLE_COLOR;
      } else if (marker.kind === 'unavailable job') {
        fill = JOB_UNAVAILABLE_COLOR;
      } else {
        fill = WAYPOINT_COLOR;
      }
      const shape = pointerOffsets(marker.angleIndex, bigger);
      // The black backing first (MapPanel.cpp:209), the colored pointer on
      // top (:210). The colored path carries the marker class and the
      // tooltip; the backing is decoration.
      const backing = document.createElementNS(SVG_NS, 'path');
      backing.setAttribute('d', trianglePath(p, shape.backing));
      backing.setAttribute('fill', MISSION_BLINK_COLOR);
      backing.setAttribute('class', 'map-mission-marker-backing');
      svg.appendChild(backing);
      const dot = document.createElementNS(SVG_NS, 'path');
      dot.setAttribute('d', trianglePath(p, shape.color));
      dot.setAttribute('fill', fill);
      dot.setAttribute('class', 'map-mission-marker');
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = marker.kind === 'destination' ? marker.name : `${marker.name} (${marker.kind})`;
      dot.append(title);
      svg.appendChild(dot);
      ++drawnMarkers;
    }
    // The legend explains the dots while any are on the map.
    if (this.legendEl) this.legendEl.hidden = drawnMarkers === 0;
    this.syncBlinkLoop();

    this.refreshBanner();
    this.refreshDetail();
    if (this.errorEl) this.errorEl.textContent = this.routeError ?? '';
  }

  // Whether the given system is the one the flagship is jumping to right now
  // (the plan's back while entering hyperspace or on the jump autopilot).
  private jumpingTo: string | null = null;
  setJumpingTo(name: string | null): void {
    this.jumpingTo = name;
  }
  private isJumpingTo(name: string): boolean {
    return this.jumpingTo === name;
  }

  private refreshBanner(): void {
    if (!this.bannerEl) return;
    const selected = this.selected;
    const known = this.player.knowsName(selected);
    let text = known ? `Selected system: ${selected}` : 'Selected system: unexplored system';
    if (selected !== this.player.systemName) {
      const plan = this.player.travelPlan;
      const idx = plan.indexOf(selected);
      let jumps = -1;
      if (idx >= 0) {
        // The plan's back is one jump away; the front is plan.length away.
        jumps = plan.length - idx;
      } else {
        const route = planRoute(
          this.universe,
          this.player.visitedSystems,
          this.player.seenSystems,
          this.player.systemName,
          selected,
        );
        if (route) jumps = route.length - 1;
      }
      if (jumps > 0) text += jumps === 1 ? ' (1 jump away)' : ` (${jumps} jumps away)`;
    }
    this.bannerEl.textContent = text;
  }

  // The selected system's planet-service listing (SPEC-0049.4 — the
  // reference's MapPlanetCard reads as text rows, systemDetailRows above):
  // the system name over its planets, each planet carrying its Shipyard /
  // Outfitter rows when the services index has resolved. A selection the
  // universe index does not carry (the debug Eden system) lists nothing.
  private refreshDetail(): void {
    if (!this.detailEl) return;
    this.detailEl.innerHTML = '';
    const entry = this.universe.get(this.selected);
    if (!entry) {
      this.detailEl.hidden = true;
      return;
    }
    this.detailEl.hidden = false;
    const title = document.createElement('div');
    title.className = 'map-detail-title';
    title.textContent = entry.name;
    this.detailEl.append(title);
    for (const row of systemDetailRows(entry, this.services)) {
      const line = document.createElement('div');
      line.className = 'map-detail-planet';
      line.append(document.createTextNode(row.planet));
      if (this.services) {
        if (row.hasShipyard) line.append(serviceTag('Shipyard'));
        if (row.hasOutfitter) line.append(serviceTag('Outfitter'));
      }
      this.detailEl.append(line);
    }
  }

  mount(): void {
    requestAnimationFrame(() => this.element.classList.add('is-visible'));
  }

  unmount(): void {
    this.destroyed = true;
    if (this.blinkLoopHandle) cancelAnimationFrame(this.blinkLoopHandle);
    this.blinkLoopHandle = 0;
    window.removeEventListener('mouseup', this.mouseUpHandler);
    this.element.remove();
  }
}