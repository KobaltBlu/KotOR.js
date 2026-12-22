import type { GameObject } from "@engine/module/game-object/GameObject";
import { OdysseyModelAnimation } from "@engine/odyssey";
import type { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

/**
 * IDLGStuntActor interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file IDLGStuntActor.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface IDLGStuntActor {
  participant: string;
  resref: string;
  model?: GpuOdysseyModel;
  gameObject?: GameObject;
  animations?: OdysseyModelAnimation[];
}