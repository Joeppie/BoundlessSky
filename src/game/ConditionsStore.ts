// The condition store — named flags ("license: Pilot's", "species: human",
// "start: default", ...) and derived conditions ("total ships",
// "ships: Fighter", ...) that conditions read and assignments write.
//
// Faithful-enough subset of the reference's ConditionsStore (endless-sky/source/
// ConditionsStore.h): plain named primary entries plus derived providers —
// a named provider (exact name) and a prefixed provider (a prefix + suffix),
// resolved lazily at read time, exactly like the reference's get/set split.
// A direct primary write on a name that has a read-only provider fails
// silently, like the reference.

export class ConditionsStore {
  private entries = new Map<string, number>();
  // The reference's ConditionEntry carries a get function AND an optional set
  // function (ConditionsStore.cpp:130-150 — operator[] provisions the entry
  // with the provider, and a write runs the provider's setter); a provider
  // without a setter is read-only, like the reference's getFunction-only
  // entries.
  private namedProviders = new Map<string, { get: () => number; set?: ((value: number) => void) }>();
  // Insertion-ordered: the first prefix that matches the name wins, like the
  // reference's prefix-provider lookup (longest prefixes registered last
  // still match — the reference resolves by prefix match on the entry name).
  private prefixedProviders: {
    prefix: string;
    get: (nameWithoutPrefix: string) => number;
    set?: (nameWithoutPrefix: string, value: number) => void;
  }[] = [];

  // A condition is true when the store holds a non-zero value for it.
  has(name: string): boolean {
    return this.get(name) !== 0;
  }

  get(name: string): number {
    // Primary value wins over derived providers (the reference's storage
    // holds the exact-entry first, then falls back to prefix matching).
    if (this.entries.has(name)) return this.entries.get(name)!;

    const named = this.namedProviders.get(name);
    if (named) return named.get();

    for (const { prefix, get } of this.prefixedProviders) {
      if (name.startsWith(prefix)) return get(name.slice(prefix.length));
    }

    return 0;
  }

  set(name: string, value: number): void {
    // A derived condition with a setter routes the write to it (the
    // reference's provider set functions — e.g. "salary: " records the income,
    // "license: " adds or removes the license). One without a setter stays
    // read-only.
    const named = this.namedProviders.get(name);
    if (named) {
      named.set?.(value);
      return;
    }
    for (const { prefix, set } of this.prefixedProviders) {
      if (name.startsWith(prefix)) {
        set?.(name.slice(prefix.length), value);
        return;
      }
    }
    if (value === 0) {
      this.entries.delete(name);
    } else {
      this.entries.set(name, value);
    }
  }

  add(name: string, value: number): void {
    this.set(name, this.get(name) + value);
  }

  // Register a named derived condition (exact-name match, e.g. "total ships").
  provideNamed(name: string, get: () => number, set?: (value: number) => void): void {
    this.namedProviders.set(name, { get, set });
    // A primary value registered before the provider would shadow it; clear it.
    this.entries.delete(name);
  }

  // Register a prefixed derived condition (e.g. "ships: " → "ships: Fighter").
  providePrefixed(
    prefix: string,
    get: (nameWithoutPrefix: string) => number,
    set?: (nameWithoutPrefix: string, value: number) => void,
  ): void {
    this.prefixedProviders.push({ prefix, get, set });
  }

  // Apply a set of "set" conditions (from a start scenario's conditions block).
  apply(set: Set<string>): void {
    for (const name of set) this.set(name, 1);
  }
}
