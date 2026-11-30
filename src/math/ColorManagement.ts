/**
 * Minimal color-space management for `Color`. Behaves like three.js
 * `ColorManagement` for the two spaces the engine uses (sRGB and linear
 * sRGB, which share Rec.709 primaries, so only the transfer curve differs).
 *
 * The engine disables color management at startup (see GameState), so in
 * practice hex/style values are stored as-is; the switch is kept so
 * behaviour matches three.js exactly when it is enabled.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */

export const NoColorSpace = '';
export const SRGBColorSpace = 'srgb';
export const LinearSRGBColorSpace = 'srgb-linear';

export type ColorSpace = typeof NoColorSpace | typeof SRGBColorSpace | typeof LinearSRGBColorSpace | string;

interface RGB { r: number; g: number; b: number }

export function SRGBToLinear(c: number): number {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

export function LinearToSRGB(c: number): number {
  return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055;
}

function isSRGBTransfer(space: ColorSpace): boolean {
  return space === SRGBColorSpace;
}

export const ColorManagement = {
  enabled: true,
  workingColorSpace: LinearSRGBColorSpace as ColorSpace,

  convert<T extends RGB>(color: T, sourceColorSpace: ColorSpace, targetColorSpace: ColorSpace): T {
    if (this.enabled === false || sourceColorSpace === targetColorSpace || !sourceColorSpace || !targetColorSpace) {
      return color;
    }
    if (isSRGBTransfer(sourceColorSpace)) {
      color.r = SRGBToLinear(color.r);
      color.g = SRGBToLinear(color.g);
      color.b = SRGBToLinear(color.b);
    }
    if (isSRGBTransfer(targetColorSpace)) {
      color.r = LinearToSRGB(color.r);
      color.g = LinearToSRGB(color.g);
      color.b = LinearToSRGB(color.b);
    }
    return color;
  },

  workingToColorSpace<T extends RGB>(color: T, targetColorSpace: ColorSpace): T {
    return this.convert(color, this.workingColorSpace, targetColorSpace);
  },

  colorSpaceToWorking<T extends RGB>(color: T, sourceColorSpace: ColorSpace): T {
    return this.convert(color, sourceColorSpace, this.workingColorSpace);
  },
};
