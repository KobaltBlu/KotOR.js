/**
 * Mutable runtime shadow knobs for cheat-console and debug-panel tuning
 * (lightget / lightset / lightreset). Defaults are the production values the
 * WebGPU shadow path uses; the game view applies them every frame.
 */

import { ODYSSEY_SHADOW_MIN_VERTEX_COLOR } from '@engine/render/odysseyLighting';

export interface IOdysseyLightingDebugValues {
  /** Shadow strength multiplier for local lamps. */
  strengthScaleLocal: number;
  /** Shadow strength multiplier for area/sun lights. */
  strengthScaleDistant: number;
  /** Soft shadows: local lights' PCF tap spacing in texels. */
  softTexelSpreadLocal: number;
  /** Soft shadows: distant lights' PCF tap spacing in texels. */
  softTexelSpreadDistant: number;
  /** Soft shadows: local lights' depth compare half-width. */
  softDepthWidthLocal: number;
  /** Soft shadows: distant lights' depth compare half-width. */
  softDepthWidthDistant: number;
  /** Hard shadows: radial fade start, as a fraction of the light's influence. */
  influenceFadeStart: number;
  /** Soft shadows: radial fade start (a gentler disk falloff). */
  influenceFadeStartSoft: number;
  /** Hard shadows: shadow map UV border fade width. */
  mapEdgeFade: number;
  /** Soft shadows: shadow map UV border fade width. */
  mapEdgeFadeSoft: number;
  /** Receiver bias scale on lightmapped floors. */
  floorBiasScale: number;
  /** Min receiver normal z for the floor bias path. */
  contactNormalZ: number;
  /** Constant receiver bias (shadow NDC). */
  constantBias: number;
  /** Slope-scaled receiver bias coefficient. */
  slopeBias: number;
  /** Darkness floor of a full-strength shadow (ProjectDynamicShadow 0.25). */
  minVertexColor: number;
  /** Seconds a shadow light takes to fade in (out is twice as fast). */
  shadowFadeSec: number;
  /** Score margin a challenger needs to take a shadow from its holder. */
  softStickyScoreMargin: number;
}

export type OdysseyLightingDebugKey = keyof IOdysseyLightingDebugValues;

export const ODYSSEY_LIGHTING_DEBUG_DEFAULTS: Readonly<IOdysseyLightingDebugValues> = Object.freeze({
  strengthScaleLocal: 0.50,
  strengthScaleDistant: 1.35,
  softTexelSpreadLocal: 3.0,
  softTexelSpreadDistant: 0.65,
  softDepthWidthLocal: 0.012,
  softDepthWidthDistant: 0.003,
  influenceFadeStart: 0.65,
  influenceFadeStartSoft: 0.45,
  mapEdgeFade: 0.05,
  mapEdgeFadeSoft: 0.12,
  floorBiasScale: 0.15,
  contactNormalZ: 0.5,
  constantBias: 0.001,
  slopeBias: 0.001,
  minVertexColor: ODYSSEY_SHADOW_MIN_VERTEX_COLOR,
  shadowFadeSec: 0.3,
  softStickyScoreMargin: 0.08,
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
