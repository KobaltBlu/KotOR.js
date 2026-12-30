import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { KEYManager } from "@core/managers/KEYManager";
import { CacheScope } from "@core/enums/resource/CacheScope";

/**
 * A table map that holds the raw 2DA bytes and parses a table the first time it is asked
 * for. `get` and `has` stay synchronous. Anything that walks every table (size, keys,
 * values, entries, forEach, for...of) parses them all first, so it sees the same thing an
 * eagerly filled map would. Tables that only an override or patch file has are found too,
 * whenever those files were read.
 */
export class LazyTwoDAMap extends Map<string, TwoDAObject> {

  #raw: Map<string, Uint8Array> = new Map();
  /** Override tables that could not be read. */
  #broken: Set<string> = new Set();

  /** Register a table's bytes without parsing them. */
  setRaw(resRef: string, data: Uint8Array): void {
    super.delete(resRef);
    this.#raw.set(resRef, data);
  }

  get(resRef: string): TwoDAObject | undefined {
    const table = super.get(resRef);
    if(table || !this.has(resRef)) return table;
    return this.#parse(resRef);
  }

  has(resRef: string): boolean {
    return super.has(resRef) || this.#raw.has(resRef) || this.#isLoose(resRef);
  }

  set(resRef: string, table: TwoDAObject): this {
    this.#raw.delete(resRef);
    return super.set(resRef, table);
  }

  delete(resRef: string): boolean {
    const hadRaw = this.#raw.delete(resRef);
    return super.delete(resRef) || hadRaw;
  }

  clear(): void {
    this.#raw.clear();
    super.clear();
  }

  get size(): number {
    return super.size + this.#raw.size + this.#looseNames().length;
  }

  /** Parse every table that hasn't been parsed yet. */
  materializeAll(): void {
    for(const resRef of [...this.#raw.keys(), ...this.#looseNames()]){
      this.#parse(resRef);
    }
  }

  keys(): MapIterator<string> { this.materializeAll(); return super.keys(); }
  values(): MapIterator<TwoDAObject> { this.materializeAll(); return super.values(); }
  entries(): MapIterator<[string, TwoDAObject]> { this.materializeAll(); return super.entries(); }
  [Symbol.iterator](): MapIterator<[string, TwoDAObject]> { return this.entries(); }
  forEach(callback: (value: TwoDAObject, key: string, map: Map<string, TwoDAObject>) => void, thisArg?: any): void {
    this.materializeAll();
    super.forEach(callback, thisArg);
  }

  /** Only in the override folder or the patch archive. */
  #isLoose(resRef: string): boolean {
    if(this.#broken.has(resRef)) return false;
    const type = ResourceTypes['2da'];
    return !!ResourceLoader.CacheScopes[CacheScope.OVERRIDE]?.get(type)?.has(resRef) || !!ResourceLoader.getPatchFile(type, resRef);
  }

  #looseNames(): string[] {
    const type = ResourceTypes['2da'];
    const names = new Set([
      ...(ResourceLoader.CacheScopes[CacheScope.OVERRIDE]?.get(type)?.keys() ?? []),
      ...(ResourceLoader.PatchFiles.get(type)?.keys() ?? []),
    ]);
    return [...names].filter((name) => !super.has(name) && !this.#raw.has(name) && this.#isLoose(name));
  }

  #parse(resRef: string): TwoDAObject | undefined {
    const raw = this.#raw.get(resRef);
    this.#raw.delete(resRef);
    // Override files win over the copy from the key table, even one that can't be used.
    if(ResourceLoader.OverrideFiles.get(ResourceTypes['2da'])?.has(resRef)) return undefined;
    const override = ResourceLoader.CacheScopes[CacheScope.OVERRIDE]?.get(ResourceTypes['2da'])?.get(resRef);
    const data = override || ResourceLoader.getPatchFile(ResourceTypes['2da'], resRef) || raw;
    if(!data) return undefined;
    try{
      const table = new TwoDAObject(data);
      super.set(resRef, table);
      return table;
    }catch(e){
      this.#broken.add(resRef);
      console.error('TwoDAManager: failed to parse', resRef, e);
      return undefined;
    }
  }
}

/**
 * TwoDAManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file TwoDAManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TwoDAManager {

  static datatables: Map<string, TwoDAObject> = new LazyTwoDAMap();

  /** Load one table (override first) into datatables. */
  static async LoadTable(resRef: string): Promise<TwoDAObject | undefined> {
    try{
      const d = await ResourceLoader.loadResource(ResourceTypes['2da'], resRef);
      if(!d) return undefined;
      const table = new TwoDAObject(d);
      TwoDAManager.datatables.set(resRef, table);
      return table;
    }catch(e){
      console.error(e);
      return undefined;
    }
  }

  /**
   * Register every 2DA in the key table. The bytes are read up front (one read per BIF)
   * but each table is only parsed the first time something asks for it.
   */
  static async Load2DATables(){
    const tables = new LazyTwoDAMap();
    const keys = KEYManager.Key.getKeysByResType(ResourceTypes['2da']);
    await ResourceLoader.readKeyBuffers(keys, (key, buffer) => {
      tables.setRaw(key.resRef, buffer);
    });
    TwoDAManager.datatables = tables;
  }

}
