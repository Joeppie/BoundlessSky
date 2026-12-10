// The corner HUD — the player status block that stays pinned to the top-right
// corner of the screen at all times (menu, planet menu, shipyard, map/flight).
//
// Faithful to the reference's "hud" interface (player status): location, date
// and credits, plus the flagship glyph inside shield/hull rings and the fuel
// element the reference stacks below the rings (interfaces.txt:1245-1250).
// Honest about what we don't model yet: only the flagship's identity and
// mint-ship integrity are shown, and the fuel element is a capacity readout —
// the bar draws full with the parsed fuel capacity beside it, labeled as such
// (SPEC-0025), because the port models no consumption (docs/LIMITS.md). A
// hull without the attribute omits the element; energy/heat bars stay out
// (resources are Milestone 3+), omitted rather than faked as full.

import type { PlayerInfo } from '../game/PlayerInfo';
import { contentUrl } from '../util/content';

export class CornerHud {
  readonly element: HTMLElement;
  private headerEl: HTMLElement;
  private glyphWrap: HTMLElement;
  private glyphImg: HTMLImageElement;
  private shieldRing: SVGCircleElement;
  private hullRing: SVGCircleElement;
  private fuelWrap: HTMLElement;
  private fuelValue: HTMLElement;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'corner-hud';
    this.element.setAttribute('aria-hidden', 'true');

    this.headerEl = document.createElement('div');
    this.headerEl.className = 'corner-hud-header';

    this.glyphWrap = document.createElement('div');
    this.glyphWrap.className = 'corner-hud-glyph';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 84 84');
    svg.setAttribute('class', 'corner-hud-rings');

    // Outer ring = shields (cyan), inner = hull (olive/tan, like the reference).
    this.shieldRing = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.shieldRing.setAttribute('cx', '42');
    this.shieldRing.setAttribute('cy', '42');
    this.shieldRing.setAttribute('r', '38');
    this.shieldRing.setAttribute('class', 'corner-hud-ring corner-hud-ring--shield');

    this.hullRing = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.hullRing.setAttribute('cx', '42');
    this.hullRing.setAttribute('cy', '42');
    this.hullRing.setAttribute('r', '31');
    this.hullRing.setAttribute('class', 'corner-hud-ring corner-hud-ring--hull');

    svg.append(this.shieldRing, this.hullRing);

    this.glyphImg = document.createElement('img');
    this.glyphImg.className = 'corner-hud-ship';
    this.glyphImg.alt = '';
    this.glyphImg.addEventListener('error', () => { this.glyphImg.style.display = 'none'; });

    this.glyphWrap.append(svg, this.glyphImg);

    // The fuel-capacity element (SPEC-0025): the reference's hud fuel bar
    // (interfaces.txt:1245-1250, color "fuel" :66) below the glyph rings —
    // drawn full with the capacity number beside it, labeled as a capacity
    // readout, never as a depletable level (the port models no consumption,
    // docs/LIMITS.md). setPlayer attaches it while the flagship's fuel
    // capacity is greater than zero and omits it from the DOM entirely at
    // zero (REQ-0025.5 — no bar, no zero); it is not a constructor child.
    this.fuelWrap = document.createElement('div');
    this.fuelWrap.className = 'corner-hud-fuel';
    const fuelRow = document.createElement('div');
    fuelRow.className = 'corner-hud-fuel-row';
    const fuelBar = document.createElement('div');
    fuelBar.className = 'corner-hud-fuel-bar';
    const fuelFill = document.createElement('div');
    fuelFill.className = 'corner-hud-fuel-fill';
    fuelBar.appendChild(fuelFill);
    this.fuelValue = document.createElement('div');
    this.fuelValue.className = 'corner-hud-fuel-value';
    fuelRow.append(fuelBar, this.fuelValue);
    const fuelLabel = document.createElement('div');
    fuelLabel.className = 'corner-hud-fuel-label';
    fuelLabel.textContent = 'fuel capacity';
    this.fuelWrap.append(fuelRow, fuelLabel);

    this.element.append(this.headerEl, this.glyphWrap);
    this.hide();
  }

  // Refresh from the live player. The header always shows (system, date,
  // credits — the reference draws it unconditionally); the flagship glyph
  // shows only once the player has a ship.
  setPlayer(player: PlayerInfo | null): void {
    if (!player || !player.isLoaded()) {
      this.hide();
      this.headerEl.innerHTML = '';
      this.glyphWrap.style.display = 'none';
      return;
    }
    this.element.style.display = '';

    this.headerEl.innerHTML = '';
    const system = document.createElement('div');
    system.className = 'corner-hud-system';
    system.textContent = player.getSystem() || '—';
    const date = document.createElement('div');
    date.className = 'corner-hud-date';
    date.textContent = player.date ? player.date.toString() : '—';
    const credits = document.createElement('div');
    credits.className = 'corner-hud-credits';
    credits.textContent = `${player.account.credits.toLocaleString('en-US')} credits`;
    this.headerEl.append(system, date, credits);

    // The flagship thumbnail + mint-ship integrity rings.
    const ship = player.flagship();
    if (ship) {
      this.glyphWrap.style.display = '';
      const thumb = ship.model.thumbnail;
      if (thumb) {
        this.glyphImg.src = contentUrl(`images/${thumb}.png`);
        this.glyphImg.style.display = '';
      } else {
        this.glyphImg.removeAttribute('src');
        this.glyphImg.style.display = 'none';
      }
      // 100% integrity — our fleet models no damage yet (milestones 3+), so
      // the rings read as full, which is honest for a mint ship.
      this.shieldRing.style.strokeDasharray = 'none';
      this.hullRing.style.strokeDasharray = 'none';
      // The fuel capacity readout (SPEC-0025 REQ-0025.4-.5): attached while
      // the flagship's parsed fuel capacity is greater than zero, omitted
      // from the DOM entirely at zero — a hull parsed without the attribute
      // (e.g. a ship with no hyperdrive) draws no bar, no zero, and no fuel
      // element exists in the HUD's box.
      const capacity = ship.model.fuelCapacity;
      if (capacity > 0) {
        this.fuelValue.textContent = capacity.toLocaleString('en-US');
        if (!this.fuelWrap.isConnected) this.element.appendChild(this.fuelWrap);
      } else {
        this.fuelWrap.remove();
      }
    } else {
      this.glyphWrap.style.display = 'none';
      this.fuelWrap.remove();
    }
  }

  hide(): void {
    this.element.style.display = 'none';
    this.glyphWrap.style.display = 'none';
    this.fuelWrap.remove();
    this.headerEl.innerHTML = '';
  }
}
