// CargoHold — the reference's CargoHold (endless-sky/source/CargoHold.h/.cpp)
// reduced to the outfit store this milestone needs: the outfits map, the
// OutfitsSize/Used math, and add/remove/get/transfer.
//
// The reference semantics mirrored here:
// - The outfits map is name → count, parsed from "outfits" name/count pairs
//   resolved against the outfit registry (CargoHold.cpp:84-91).
// - OutfitsSize = ceil(Σ count × Mass()) — the total rounded up to the
//   nearest ton, because some outfits have non-integral masses
//   (CargoHold.cpp:217-230).
// - Used() = CommoditiesSize() + OutfitsSize() + MissionCargoSize()
//   (CargoHold.cpp:191-194). The holds this module serves carry outfits only:
//   commodities and the mission-cargo reservations are fleet-level on
//   PlayerInfo (src/game/PlayerInfo.ts), so used() here is the outfit tonnage
//   alone — the fleet capacity path (hasSpace/capacityText) adds the mission
//   reservations itself, the way the reference's Free() subtracts them.
// - Add/Remove/Get/Transfer (CargoHold.cpp:508-560): Remove clamps to the
//   held amount and reports what actually moved; Transfer moves up to the
//   amount. IsEmpty (CargoHold.cpp:288-294) tolerates zero-count entries.
// - Add's only bound is the capacity clamp (CargoHold.cpp:523-537: when the
//   hold has a size limit, at most FreePrecise/mass fit). The attribute
//   bounds (Outfit::CanAdd, Outfit.cpp:659-681) never apply to a hold — they
//   gate ship install/removal (Ship::AddOutfit). Planetary storage holds have
//   no limit at all: the reference default-constructs each planet's hold
//   (PlayerInfo.h:516) and CargoHold's size defaults to -1 = unlimited
//   (CargoHold.h:121), so the holds here accept any amount.
//
// Reductions (documented):
// - The reference's map is name → count; each unit's acquisition day lives in
//   the persistent Depreciation records, which never lose an outfit's day.
//   Our depreciation record is per item (OwnedOutfit.boughtDay), so the day
//   must travel with the item across storage round-trips — entries here carry
//   count + boughtDay. Same name and day merge into one entry (the reference's
//   Depreciation bins merge by day, Depreciation.cpp:86-89).
// - remove() takes the newest units first: the reference's CargoHold is
//   day-agnostic (any unit leaves), while our entries carry days, so the
//   order is ours — newest first, matching the fleet-record walk that prices
//   sales (Depreciation.cpp:331, Depreciate's non-stock branch).
// - No size/clamp parameter: the holds this module serves are planetary
//   storage (unlimited). The fleet-cargo capacity path lives on PlayerInfo.

// One stored acquisition: how many units, and the day they were bought (the
// depreciation record the reference keeps in its persistent bins).
export interface CargoHoldEntry {
  count: number;
  boughtDay: number;
}

// The mass lookup the reference reads off the stored outfit pointer
// (Outfit::Mass, CargoHold.cpp:224-229) — this hold is keyed by name, so the
// caller supplies the catalog lookup (0 for an unknown name: the same
// skip-and-warn the outfit resolution does).
export type OutfitMassLookup = (outfitName: string) => number;

// One planet's storage in serialized form: outfit name → entries.
export type CargoHoldManifest = [string, { count: number; boughtDay: number }[]][];

export class CargoHold {
  private outfits = new Map<string, CargoHoldEntry[]>();

  // How many of the outfit the hold carries (the reference's
  // CargoHold::Get(const Outfit*), CargoHold.cpp:334-340).
  get(name: string): number {
    const entries = this.outfits.get(name);
    if (!entries) return 0;
    return entries.reduce((sum, e) => sum + e.count, 0);
  }

  // Add the given copies of the outfit, carrying their acquisition day — the
  // reference's CargoHold::Add(const Outfit*, amount) (CargoHold.cpp:523-537)
  // without the capacity clamp (these holds are unlimited). Same name and day
  // merge into one entry; a new day is a new entry. Returns the amount added.
  add(name: string, count: number, boughtDay: number): number {
    if (count <= 0) return 0;
    let entries = this.outfits.get(name);
    if (!entries) {
      entries = [];
      this.outfits.set(name, entries);
    }
    const existing = entries.find(e => e.boughtDay === boughtDay);
    if (existing) existing.count += count;
    else entries.push({ count, boughtDay });
    return count;
  }

  // Remove up to the given copies and return what actually moved (the
  // reference's CargoHold::Remove, CargoHold.cpp:552-560: clamped to the held
  // amount). Newest units first — see the header note. Empty entries are
  // pruned (the reference keeps zero entries and IsEmpty accounts for them).
  remove(name: string, count: number): CargoHoldEntry[] {
    const entries = this.outfits.get(name);
    const removed: CargoHoldEntry[] = [];
    if (!entries || count <= 0) return removed;
    let remaining = count;
    for (let i = entries.length - 1; i >= 0 && remaining > 0; --i) {
      const take = Math.min(entries[i].count, remaining);
      removed.push({ count: take, boughtDay: entries[i].boughtDay });
      entries[i].count -= take;
      remaining -= take;
    }
    const kept = entries.filter(e => e.count > 0);
    if (kept.length) this.outfits.set(name, kept);
    else this.outfits.delete(name);
    return removed;
  }

  // Move up to the given copies to another hold — the reference's
  // CargoHold::Transfer(const Outfit*, amount, to) (CargoHold.cpp:411-428):
  // the destination takes what it can; with unlimited holds that is all of
  // it. Returns the amount moved.
  transfer(name: string, count: number, to: CargoHold): number {
    const removed = this.remove(name, count);
    let moved = 0;
    for (const entry of removed) {
      to.add(name, entry.count, entry.boughtDay);
      moved += entry.count;
    }
    return moved;
  }

  // The total mass of the outfit cargo, rounded up to the nearest ton (the
  // reference's OutfitsSize, CargoHold.cpp:217-221).
  outfitsSize(massOf: OutfitMassLookup): number {
    return Math.ceil(this.outfitsSizePrecise(massOf));
  }

  // The precise (unrounded) outfit mass (OutfitsSizePrecise, CargoHold.cpp:
  // 224-230).
  outfitsSizePrecise(massOf: OutfitMassLookup): number {
    let size = 0;
    for (const [name, entries] of this.outfits)
      for (const entry of entries)
        size += entry.count * massOf(name);
    return size;
  }

  // The total space used — the reference's Used() (CargoHold.cpp:190-193)
  // over the outfit store alone: commodities and mission cargo are
  // fleet-level on PlayerInfo in this build (see the header note).
  used(massOf: OutfitMassLookup): number {
    return this.outfitsSize(massOf);
  }

  // Whether the hold carries nothing (the reference's IsEmpty,
  // CargoHold.cpp:288-294 — zero-count entries do not count).
  isEmpty(): boolean {
    for (const entries of this.outfits.values())
      if (entries.some(e => e.count > 0)) return false;
    return true;
  }

  // The manifest for serialization: outfit name → entries, in insertion
  // order, skipping empty holds' empty names (the reference's Save writes
  // only non-zero counts, CargoHold.cpp:120-149).
  serialize(): CargoHoldManifest {
    const manifest: CargoHoldManifest = [];
    for (const [name, entries] of this.outfits) {
      const kept = entries.filter(e => e.count > 0);
      if (kept.length) manifest.push([name, kept.map(e => ({ count: e.count, boughtDay: e.boughtDay }))]);
    }
    return manifest;
  }

  // Rebuild a hold from a manifest (the reference's Load, CargoHold.cpp:69-93
  // — "outfits" name/count pairs; our entries also carry the day).
  static deserialize(manifest: CargoHoldManifest): CargoHold {
    const hold = new CargoHold();
    for (const [name, entries] of manifest)
      for (const entry of entries)
        if (entry.count > 0) hold.add(name, entry.count, entry.boughtDay);
    return hold;
  }
}