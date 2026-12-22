import type { Area } from "@engine/module/area/Area";
import { AreaAreBootstrap } from "@engine/module/area/AreaAreBootstrap";
import { AreaGITDeserializer } from "@engine/module/area/AreaGITDeserializer";
import {
  getDefaultAreaLoadContext,
  type AreaLoadContext,
} from "@engine/module/area/AreaLoadContext";
import { AreaResourceBootstrap } from "@engine/module/area/AreaResourceBootstrap";

/**
 * Orchestrates Area data attachment: ARE → GIT → VIS/LYT/scripts.
 * Scene realization is AreaSceneBootstrap (via Area.loadScene).
 */
export class AreaDataBootstrap {
  static async load(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    //BEGIN AREA LOAD
    AreaAreBootstrap.hydrate(area, context);
    AreaGITDeserializer.deserialize(area, context);
    await AreaResourceBootstrap.bootstrap(area, context);
  }
}
