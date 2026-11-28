import { Camera } from "@gpu/scene/Camera";
import type { Raycaster } from "@math";
import type { LightManager } from "@engine/managers/LightManager";
import type { WindManager } from "@engine/managers/WindManager";
import type { IGameStateGroups } from "@engine/interface/engine/IGameStateGroups";

export interface IGameContext {
  camera: Camera;
  raycaster: Raycaster;
  lightManager: LightManager;
  deltaTime: number;
  group: IGameStateGroups;
  /**
   * Optional wind simulation for dangly meshes / grass.
   * GameState implements this; preview contexts may omit it.
   */
  getWindManager?: () => WindManager | undefined;
}
