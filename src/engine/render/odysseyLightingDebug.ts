/**
 * Mutable runtime shadow knobs for cheat-console and debug-panel tuning
 * (lightget / lightset / lightreset). Defaults are the production values the
 * WebGPU shadow path uses; the game view applies them every frame.
 */

export interface IOdysseyLightingDebugValues {
  /** Shadow darkness multiplier. */
  shadowStrength: number;
  /** Soft shadows: how far apart the blur's taps are (1 = a 512th of the screen). */
  softTapSpread: number;
  /** Metres a surface is moved towards the light before its shadow test. */
  shadowBias: number;
  /** How much of its strength a shadow gains or loses in a second. */
  shadowFadeRate: number;
}

export type OdysseyLightingDebugKey = keyof IOdysseyLightingDebugValues;

export const ODYSSEY_LIGHTING_DEBUG_DEFAULTS: Readonly<IOdysseyLightingDebugValues> = Object.freeze({
  shadowStrength: 1,
  softTapSpread: 1,
  shadowBias: 0.01,
  shadowFadeRate: 3,
});

/** Keys shown in the cheat console Lighting panel (stable order). */
export const ODYSSEY_LIGHTING_DEBUG_KEYS: readonly OdysseyLightingDebugKey[] = Object.freeze(
  Object.keys(ODYSSEY_LIGHTING_DEBUG_DEFAULTS) as OdysseyLightingDebugKey[],
);

class OdysseyLightingDebugClass {
  readonly values: IOdysseyLightingDebugValues = { ...ODYSSEY_LIGHTING_DEBUG_DEFAULTS };

  /** Bumped on every mutation. */
  revision = 0;

  get(key: OdysseyLightingDebugKey): number {
    return this.values[key];
  }

  set(key: OdysseyLightingDebugKey, value: number): boolean {
    if(!(key in this.values)){ return false; }
    if(!Number.isFinite(value)){ return false; }
    this.values[key] = value;
    this.revision++;
    return true;
  }

  reset(key?: OdysseyLightingDebugKey): void {
    if(key){
      if(!(key in ODYSSEY_LIGHTING_DEBUG_DEFAULTS)){ return; }
      this.values[key] = ODYSSEY_LIGHTING_DEBUG_DEFAULTS[key];
    }else{
      Object.assign(this.values, ODYSSEY_LIGHTING_DEBUG_DEFAULTS);
    }
    this.revision++;
  }

  /** Snapshot for dump / lightget with no args. */
  dump(): Record<string, number> {
    const out: Record<string, number> = {};
    for(const k of ODYSSEY_LIGHTING_DEBUG_KEYS){
      out[k] = this.values[k];
    }
    return out;
  }

  isKey(raw: string): raw is OdysseyLightingDebugKey {
    return Object.prototype.hasOwnProperty.call(this.values, raw);
  }

  /** Resolve a key case-insensitively (the cheat console lowercases the whole command). */
  resolveKey(raw: string | undefined): OdysseyLightingDebugKey | null {
    if(raw == null || raw === ''){ return null; }
    if(this.isKey(raw)){ return raw; }
    const lower = raw.toLowerCase();
    for(const k of ODYSSEY_LIGHTING_DEBUG_KEYS){
      if(k.toLowerCase() === lower){ return k; }
    }
    return null;
  }
}

/** Process-wide lighting debug knobs (cheat console / live tuning). */
export const OdysseyLightingDebug = new OdysseyLightingDebugClass();
