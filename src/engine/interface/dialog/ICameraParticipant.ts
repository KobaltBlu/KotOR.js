import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Vector3 } from "@math";

/**
 * ICameraParticipant interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ICameraParticipant.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface ICameraParticipant {
  participant: GameObject;
  position: Vector3;
  rotation: Vector3;
}