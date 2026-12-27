import type { GameObject } from '@engine/module/game-object/GameObject';
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { isCreature } from '@engine/module/guards/isCreature';
import { isProtectedFromDestroy } from '@engine/module/creature/destroyProtection';
import { isPlaceable } from '@engine/module/guards/isPlaceable';
import { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/**
 * Once a destroy fade starts the model loses 1/2000 of its alpha per ms, so
 * the fade always takes two seconds whatever the fade-out wait was.
 */
export const DESTROY_FADE_LENGTH = 2.0;

export class GameObjectDestructionService {
  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  updateDestroy(delta: number = 0){
    if(!this.host.willDestroy || this.host.destroyed) return;
    this.host.timeSinceDestroyStarted += delta;
    if(this.isKeptByProtection()){
      this.host.willDestroy = false;
      return;
    }
    this.host.updateDestroyFade(delta);
    const fadeEnd = this.host.noFadeOnDestroy
      ? 0
      : this.getFadeStart() + DESTROY_FADE_LENGTH;
    if(this.host.timeSinceDestroyStarted >= Math.max(this.host.delayUntilDestroy, fadeEnd)){
      this.tellOthersItIsGone();
      this.host.destroy();
    }
  }

  /** Creatures that saw or heard this one notice it vanish, then forget it. */
  private tellOthersItIsGone(){
    if(!isCreature(this.host)) return;
    for(const other of (this.host.area?.creatures ?? []).slice()){
      if(other === this.host || !other.perceptionList?.some((entry) => entry.object === this.host)) continue;
      if(!other.isDead()){
        other.notifyPerceptionHeardObject(this.host, false);
        other.notifyPerceptionSeenObject(this.host, false);
      }
      const index = other.perceptionList.findIndex((entry) => entry.object === this.host);
      if(index >= 0) other.perceptionList.splice(index, 1);
    }
  }

  /** Protection counts when the destroy delay runs out, not when it was ordered. */
  private isKeptByProtection(): boolean {
    const host = this.host;
    if(!isCreature(host) || host.serverDestroyed) return false;
    if(host.timeSinceDestroyStarted < host.delayUntilDestroy) return false;
    if(!isProtectedFromDestroy(host)) return false;
    host.corpseDestroyScheduled = false;
    return true;
  }

  updateDestroyFade(_delta: number = 0){
    if(this.host.noFadeOnDestroy || this.host.destroyed) return;
    if(this.host.timeSinceDestroyStarted >= this.getFadeStart()){
      this.host.setOpacity(this.getDestroyFadeOpacity());
    }
  }

  /** Destroy timer value at which the model starts fading. */
  getFadeStart(): number {
    return this.host.delayUntilFade + this.host.fadeOutTime;
  }

  getDestroyFadeOpacity(): number {
    if(this.host.noFadeOnDestroy) return 1;
    const elapsed = this.host.timeSinceDestroyStarted - this.getFadeStart();
    if(elapsed <= 0) return 1;
    return Math.max(0, 1 - elapsed / DESTROY_FADE_LENGTH);
  }


  setWillDestroy(willDestroy: boolean){
    this.host.willDestroy = willDestroy;
    this.host.timeSinceDestroyStarted = 0;
  }

  setDelayUntilDestroy(delay: number){
    this.host.delayUntilDestroy = delay;
    this.host.timeSinceDestroyStarted = 0;
  }

  setDelayUntilFade(delay: number){
    this.host.delayUntilFade = isCreature(this.host) || isPlaceable(this.host) ? delay : 0;
  }

  setFadeOutTime(seconds: number){
    this.host.fadeOutTime = Math.max(0, seconds || 0);
  }

  setNoFadeOnDestroy(noFade: boolean){
    this.host.noFadeOnDestroy =
      isCreature(this.host) || isPlaceable(this.host) ? noFade : false;
  }

  destroy(){
    this.host.destroyed = true;
    try{ console.log('destroy', this.host.getTag(), this.host); }catch(_error){}
    try{
      this.host.container.removeFromParent();
      this.host.removeShadowBlob();
      if(this.host.model instanceof GpuOdysseyModel){
        this.host.model.removeFromParent();
        this.host.model.dispose();
        this.host.model = undefined;
      }
      this.host.disposeEndingVisuals();
      this.host.audioEmitter?.destroy();
      this.host.audioEmitter = undefined;
      this.host.footstepEmitter?.destroy();
      this.host.footstepEmitter = undefined;
      for(let i = this.host.effects.length - 1; i >= 0; i--){
        this.host.effects[i]?.onRemove();
      }
      this.host.effects.length = 0;
      Object.keys(this.host.scripts).forEach((key) => {
        if(this.host.scripts[key] instanceof NWScriptInstance) this.host.scripts[key].dispose();
      });
      this.host.scripts = {};
      this.host.actionQueue?.clear();
      this.host.actionQueue = undefined;
      this.host.setComputedPath(undefined);
      if(this.host.perceptionList) this.host.perceptionList.length = 0;
      if(this.host.inventory){
        for(let i = this.host.inventory.length - 1; i >= 0; i--){
          this.host.inventory[i]?.destroy();
        }
        this.host.inventory.length = 0;
      }
      if(this.host.rooms) this.host.rooms.length = 0;
      if(this.host.objectsInside) this.host.objectsInside.length = 0;
      this.host.forceVector = undefined;
      this.host.box = undefined;
      this.host.sphere = undefined;
      this.host.v20 = undefined;
      this.host.v21 = undefined;
      this.host.area?.detachObject(this.host);
      this.host.area = undefined;
      this.host.room = undefined;
      this.host.lookAtObject = undefined;
      this.host.lastTriggerEntered = undefined;
      this.host.lastTriggerExited = undefined;
      this.host.lastAreaEntered = undefined;
      this.host.lastAreaExited = undefined;
      this.host.lastModuleEntered = undefined;
      this.host.lastModuleExited = undefined;
      this.host.lastDoorEntered = undefined;
      this.host.lastDoorExited = undefined;
      this.host.lastPlaceableEntered = undefined;
      this.host.lastPlaceableExited = undefined;
      this.host.lastAoeEntered = undefined;
      this.host.lastAoeExited = undefined;
      this.host.conversation = undefined;
      this.host.linkedToObject = undefined;
      this.runtime.remove(this.host);
    }catch(error){
      console.error('GameObject.destroy', error);
    }
  }
}
