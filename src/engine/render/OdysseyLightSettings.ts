import { TwoDAManager } from "@core/managers/TwoDAManager";
import { MAX_ODYSSEY_LIGHTS, odysseyVideoQualityRowIndex } from "@engine/render/odysseyLighting";

/** What the limits read: the 2DA tables and the INI, and where the Shadows option lands. */
export interface LightSettingsContext {
  TwoDAManager?: { datatables?: { get?(name: string): unknown } };
  iniConfig?: { getProperty?(key: string): unknown };
  userShadowsEnabled?: boolean;
}

interface VideoQualityTable {
  rows?: Record<number, Record<string, unknown>>;
  RowCount?: number;
  getByID?(id: number): Record<string, unknown> | undefined;
}

/**
 * The graphics options that bound scene lighting: how many lights the
 * prioritized pool keeps (videoquality.2da NumDynamicLights), how many lights
 * cast shadows (NumShadowCastingLights), and Soft Shadows.
 */
export class OdysseyLightSettings {
  /** Lights the prioritized pool keeps and fades (at most MAX_ODYSSEY_LIGHTS). */
  static maxDynamicLights = MAX_ODYSSEY_LIGHTS;
  /** Steady shadow-casting lights. */
  static maxShadowLights = 3;
  /** Soft Shadows: one soft primary shadow light. */
  static softShadows = false;

  static reset(): void {
    this.maxDynamicLights = MAX_ODYSSEY_LIGHTS;
    this.maxShadowLights = 3;
    this.softShadows = false;
  }

  /**
   * Read NumDynamicLights / NumShadowCastingLights from the active
   * videoquality.2da row (Video Quality, else Texture Quality, from the INI),
   * and the Soft Shadows and Shadows options.
   */
  static applyVideoQualityLimits(context: LightSettingsContext): void {
    const vq = (context?.TwoDAManager?.datatables?.get?.('videoquality')
      ?? TwoDAManager.datatables?.get?.('videoquality')) as VideoQualityTable | undefined;
    if (!vq?.rows) return;
    const ini = context?.iniConfig;
    const count = vq.RowCount | 0;
    const textureQuality = Number(ini?.getProperty?.('Graphics Options.Texture Quality'));
    const videoQuality = Number(ini?.getProperty?.('Graphics Options.Video Quality'));
    const rowIndex = odysseyVideoQualityRowIndex(count, textureQuality, videoQuality);
    const row = vq.rows[rowIndex] || vq.rows[0] || vq.getByID?.(0);
    if (!row) return;
    const dyn = Number(row.numdynamiclights ?? row.NumDynamicLights ?? row.dynamiclights);
    const sh = Number(row.numshadowcastinglights ?? row.NumShadowCastingLights ?? row.shadowlights);
    if (Number.isFinite(dyn) && dyn > 0) this.maxDynamicLights = Math.min(MAX_ODYSSEY_LIGHTS, Math.max(1, Math.floor(dyn)));
    if (Number.isFinite(sh) && sh > 0) this.maxShadowLights = Math.max(1, Math.floor(sh));
    this.softShadows = Number(ini?.getProperty?.('Graphics Options.Soft Shadows')) === 1;
    const shadowsIni = ini?.getProperty?.('Graphics Options.Shadows');
    if (shadowsIni !== undefined && shadowsIni !== null && shadowsIni !== '') {
      context.userShadowsEnabled = String(shadowsIni) !== '0';
    }
  }
}
