import { GameObject } from "@engine/module/game-object/GameObject";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GameState } from "@engine/runtime/GameState";

import { OdysseyModel } from "@engine/odyssey";
import { ILayoutTrack } from "@core/interface/resource/ILayoutTrack";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { MDLLoader } from "@engine/loaders";

/**
* MiniGameTrack class.
*
* LYT track prototype (name + world position). MiniGame stores proto tracks
* (AddTrack); each follower gets its own track Gob via ForceSetTrack (its own model instance).
*
* @file MiniGameTrack.ts
*/
export class MiniGameTrack extends GameObject {
  index: number;
  track: string;
  layout: ILayoutTrack;

  constructor(layout: ILayoutTrack){
    super();
    this.objectType |= GameObjectType.MiniGameTrack;

    this.index = 0;
    this.track = MiniGameTrack.normalizeName(layout?.name);
    this.position.set(layout.position.x, layout.position.y, layout.position.z);
    this.layout = layout;
  }

  static normalizeName(name: string | undefined | null): string {
    return String(name ?? '').replace(/\0[\s\S]*$/g, '').toLowerCase();
  }

  update(delta: number = 0){

  }

  updatePaused(delta: number = 0){
    
  }

  async load(){
    // Proto only — follower models are created in createFollowerModel.
  }

  /**
   * SetPlayer/AddEnemy path — one track model instance (trackResRef) per follower,
   * positioned from proto track Vector.
   */
  async createFollowerModel(): Promise<GpuOdysseyModel> {
    const mdl = await MDLLoader.loader.load(this.track);
    const model = await GameModels.create(mdl, {
        animatedByOwner: true,
      context: this.context,
      castShadow: false,
      receiveShadow: false
    });
    model.name = this.track;
    model.position.copy(this.position);
    model.hasCollision = true;
    model.userData.gameObject = this;
    return model;
  }

  /** @deprecated Prefer createFollowerModel — shared proto model is not used for followers. */
  async loadModel (){
    const model = await this.createFollowerModel();
    this.model = model;
    return this.model;
  }

}
