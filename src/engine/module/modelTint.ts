import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/** A colour from -1 to 1 per channel, added to the light an object takes. */
export type ModelTint = [red: number, green: number, blue: number];

/** Chemical containers and plasteel cylinders are drawn a little brighter. */
const BRIGHTER_NAMES: ReadonlyArray<[name: string, extra: number]> = [['Chemical', 0.16], ['Plasteel', 0.1]];

/**
 * The tint of a TSL door or placeable. Mid grey leaves the object as it is,
 * darker darkens it and brighter brightens it. K1 has no tint.
 * @param name a placeable's name, which can brighten it further
 */
export function getModelTint(object: { useTweakColor: boolean; tweakColor: number }, name = ''): ModelTint | undefined {
  if(!object.useTweakColor || GameState.GameKey !== GameEngineType.TSL) return undefined;
  const extra = BRIGHTER_NAMES.reduce((sum, [part, more]) => name.includes(part) ? sum + more : sum, 0);
  const channel = (shift: number) => (((object.tweakColor >>> shift) & 0xff) / 255 + extra) * 2 - 1;
  return [channel(0), channel(8), channel(16)];
}
