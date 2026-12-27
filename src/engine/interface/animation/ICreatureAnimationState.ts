import type { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import type { SWAnimation } from "@engine/rules/SWAnimation";

/**
 * ICreatureAnimationState interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ICreatureAnimationState.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface ICreatureAnimationState {
  index: ModuleCreatureAnimState;
  animation: SWAnimation;
  started: boolean;
  speed: number;
  /** Clips that follow the current one under the same index. */
  next?: SWAnimation[];
  /** The current clip runs backwards; the ones after it don't. */
  reversed?: boolean;
}