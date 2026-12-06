// CargoHold — the reference's CargoHold (endless-sky/source/CargoHold.h/.cpp):
// the outfit store, the size/bunks capacity limits, the mission-cargo and
// passenger maps, and the OutfitsSize/Used math.
//
// The reference semantics mirrored here:
// - The outfits map is name → count, parsed from "outfits" name/count pairs
//   resolved against the outfit registry (CargoHold.cpp:84-91).
// - OutfitsSize = ceil(Σ count × Mass()) — the total rounded up to the
//   nearest ton, because some outfits have non-integral masses
//   (CargoHold.cpp:217-230).
// - Used() = CommoditiesSize() + OutfitsSize() + MissionCargoSize()
//   (CargoHold.cpp:191-194). This build's holds carry outfits + the mission
//   cargo and passengers placed on them (the per-ship holds a fleet cargo
//   accept places onto); commodities stay fleet-level on PlayerInfo (the
//   trading surface reads its map), so used() here is the outfit tonnage +
//   the mission cargo — the fleet capacity path (hasSpace/capacityText) adds
//   the mission reservations itself, the way the reference's Free() subtracts
//   them.
// - The capacity limits (CargoHold.h:120-122): size (tons) and bunks both
//   default to -1 = unlimited; Free() = size − Used() (CargoHold.cpp:175-178)
//   and BunksFree() = bunks − Passengers() (:306-309). The clamps that read
//   them live with the transfers (Transfer/TransferPassengers, :431-476 —
//   this build's placement clamps live on PlayerInfo, which owns the fleet
//   reservation the shares come from); Add itself stays unclamped here, the
//   way the reference's does for the unlimited holds (planetary storage and
//   the fleet hold: the reference default-constructs each planet's hold,
//   PlayerInfo.h:516, and CargoHold's size defaults to -1).
// - The mission-cargo map is keyed by mission (the reference keys by
//   Mission*, CargoHold.h:125); this build's missions are identified by name
//   (the same key the fleet-level reservation maps use). AddMissionCargo
//   (:565-576) adds the cargo tons first and the passengers second, and an
//   entry exists even at zero tons when the mission defines a cargo string
//   (so a listing can show "important documents" — our listing reads the
//   fleet reservation, which keeps the zero entry). RemoveMissionCargo
//   (:579-584) erases both maps' entries.
// - Add/Remove/Get/Transfer (CargoHold.cpp:508-560): Remove clamps to the
//   held amount and reports what actually moved; Transfer moves up to the
//   amount. IsEmpty (CargoHold.cpp:288-294) tolerates zero-count entries and
//   counts the mission maps.
// - Add's only bound is the capacity clamp (CargoHold.cpp:523-537: when the
//   hold has a size limit, at most FreePrecise/mass fit). The attribute
//   bounds (Outfit::CanAdd, Outfit.cpp:659-681) never apply to a hold — they
//   gate ship install/removal (Ship::AddOutfit).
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
// - Commodities: the reference's per-ship holds carry them (distributed at
//   takeoff, pooled at landing); this build keeps them fleet-level on
//   PlayerInfo (the trading surface), so a hold here never carries commodities
//   and used() drops the CommoditiesSize term.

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
  // The capacity limits (CargoHold.h:120-122): -1 = unlimited. A ship's hold
  // is sized to its "cargo space" (Ship.cpp:1136) with bunks − required crew
  // (DistributeCargo's SetBunks, PlayerInfo.cpp:2133/:2147); the fleet-level
  // holds stay unlimited and the PlayerInfo methods clamp against them.
  private sizeLimit = -1;
  private bunkLimit = -1;
  // The mission cargo and passengers (CargoHold.h:125-126), keyed by mission
  // name — the reference keys by Mission* pointer.
  private missionCargoTons = new Map<string, number>();
  private passengerCounts = new Map<string, number>();

  // The size limit in tons (Size(), CargoHold.cpp:167-170) and its setter
  // (SetSize, :159-163).
  get size(): number {
    return this.sizeLimit;
  }

  setSize(tons: number): void {
    this.sizeLimit = tons;
  }

  // The bunk limit and its setter (SetBunks, CargoHold.cpp:298-301).
  get bunks(): number {
    return this.bunkLimit;
  }

  setBunks(count: number): void {
    this.bunkLimit = count;
  }

  // The free cargo space (Free(), CargoHold.cpp:175-178): the size minus
  // Used(). Meaningful while the hold has a size limit (size >= 0) — the
  // unlimited holds never read it for a clamp (the reference checks
  // `size >= 0` first, CargoHold.cpp:514, :530, :443, :466).
  free(massOf: OutfitMassLookup): number {
    return this.sizeLimit - this.used(massOf);
  }

  // The free bunks (BunksFree(), CargoHold.cpp:306-309).
  bunksFree(): number {
    return this.bunkLimit - this.passengersCount();
  }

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

  // The total space used — the reference's Used() (CargoHold.cpp:191-194):
  // commodities + outfits + mission cargo. This build's holds carry no
  // commodities (the trading surface reads PlayerInfo's fleet-level map), so
  // the term here is the outfit tonnage + the mission cargo; Ship::Mass()
  // reads it for the flight physics (Ship.cpp:3726-3729).
  used(massOf: OutfitMassLookup): number {
    return this.outfitsSize(massOf) + this.missionCargoSize();
  }

  // The mission cargo tons (Get(const Mission*), CargoHold.cpp:343-348).
  getMissionCargo(name: string): number {
    return this.missionCargoTons.get(name) ?? 0;
  }

  // The passengers for the given mission (GetPassengers, CargoHold.cpp:
  // 352-357).
  getPassengers(name: string): number {
    return this.passengerCounts.get(name) ?? 0;
  }

  // Add the mission's cargo tons — AddMissionCargo's cargo half
  // (CargoHold.cpp:570-571): the entry exists even at zero tons when the
  // mission defines a cargo string. The placement clamps live with the
  // caller (PlayerInfo's distribution, mirroring Transfer's clamp, :443-444).
  addMissionCargo(name: string, tons: number): void {
    this.missionCargoTons.set(name, this.getMissionCargo(name) + tons);
  }

  // Add the mission's passengers — AddMissionCargo's passenger half
  // (CargoHold.cpp:572-573): the reference adds whenever the mission has
  // any; a zero count adds nothing observable.
  addPassengers(name: string, count: number): void {
    if (count <= 0) return;
    this.passengerCounts.set(name, this.getPassengers(name) + count);
  }

  // The total mission cargo tons (the MissionCargoSize term of Used(),
  // CargoHold.cpp:193).
  missionCargoSize(): number {
    let size = 0;
    for (const tons of this.missionCargoTons.values()) size += tons;
    return size;
  }

  // The total passengers (Passengers(), CargoHold.cpp:314-320).
  passengersCount(): number {
    let count = 0;
    for (const n of this.passengerCounts.values()) count += n;
    return count;
  }

  // Remove the mission's cargo and passengers (RemoveMissionCargo,
  // CargoHold.cpp:579-584): both maps' entries go.
  removeMissionCargo(name: string): void {
    this.missionCargoTons.delete(name);
    this.passengerCounts.delete(name);
  }

  // Drop the mission allocations for every mission the keep set does not
  // carry — this build's sweep for the reference's per-ship RemoveMissionCargo
  // (PlayerInfo.cpp:2870-2872 runs it on every ship when a mission leaves).
  pruneMissionCargo(keep: Set<string>): void {
    for (const name of [...this.missionCargoTons.keys()])
      if (!keep.has(name)) this.missionCargoTons.delete(name);
    for (const name of [...this.passengerCounts.keys()])
      if (!keep.has(name)) this.passengerCounts.delete(name);
  }

  // The non-zero mission cargo / passenger entries for serialization — the
  // reference never saves a hold's mission cargo (CargoHold.cpp:152-154: it
  // is repopulated from the missions); this build's ship-hold blob fields
  // carry the allocations, zero entries carrying nothing.
  missionCargoEntries(): [string, number][] {
    return [...this.missionCargoTons.entries()].filter(([, tons]) => tons !== 0);
  }

  passengerEntries(): [string, number][] {
    return [...this.passengerCounts.entries()].filter(([, count]) => count !== 0);
  }

  // Whether the hold carries nothing (the reference's IsEmpty,
  // CargoHold.cpp:288-294 — zero-count entries do not count, and the mission
  // maps must be empty).
  isEmpty(): boolean {
    for (const entries of this.outfits.values())
      if (entries.some(e => e.count > 0)) return false;
    for (const tons of this.missionCargoTons.values())
      if (tons !== 0) return false;
    for (const count of this.passengerCounts.values())
      if (count !== 0) return false;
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