import type * as KotOR from "@apps/forge/KotOR";

/**
 * What only TSL's areas hold and the editor has no controls for yet. Saving an
 * area writes these back as they were read.
 *
 * @file tslAreaFields.ts
 */

/** Third grass colour, quick travel switched off, and the three kinds of dust in the air. */
export const TSL_AREA_FIELDS: readonly string[] = [
  'DisableTransit', 'Grass_Emissive',
  'DirtyARGBOne', 'DirtySizeOne', 'DirtyFormulaOne', 'DirtyFuncOne',
  'DirtyARGBTwo', 'DirtySizeTwo', 'DirtyFormulaTwo', 'DirtyFuncTwo',
  'DirtyARGBThree', 'DirtySizeThree', 'DirtyFormulaThre', 'DirtyFuncThree',
];

/** No weather in the room, and how strong the Force is there. */
export const TSL_ROOM_FIELDS: readonly string[] = ['DisableWeather', 'ForceRating'];

/** The struct's own fields with one of these labels. */
export function pickFields(struct: KotOR.GFFStruct | undefined, labels: readonly string[]): KotOR.GFFField[] {
  return struct ? struct.getFields().filter((field) => labels.includes(field.getLabel())) : [];
}
