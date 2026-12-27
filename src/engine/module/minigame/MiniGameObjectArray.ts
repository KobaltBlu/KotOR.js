/**
 * 
 * client-global 255-slot registry of live minigame objects (followers + obstacles).
 * Ctor claims findNextEmptyIndex; dtor clears the slot.
 * GetMiniGameObjectByName scans objects[0..0xfe] by name.
 *
 * Distinct from MiniGame.obstacleTemplates (ARE Obstacles Name→Scripts structs).
 *
 * @file MiniGameObjectArray.ts
 */

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import type { GameObject } from '@engine/module/game-object/GameObject';

export class MiniGameObjectArray {
  /** loop bound — 0xff slots (indices 0..254). */
  static readonly CAPACITY = 0xff;
  /** empty / invalid mgo_index. */
  static readonly INVALID_INDEX = 0xff;

  static objects: (GameObject | undefined)[] = new Array(MiniGameObjectArray.CAPACITY);
  /** findNextEmptyIndex cursor (wraps at 0xff). */
  static index = 0;

  /** TSL ignores case when it looks a name up; K1 does not. */
  static normalizeName(name: string | undefined | null): string {
    const text = String(name ?? '').replace(/\0[\s\S]*$/g, '');
    return GameState.GameKey == GameEngineType.TSL ? text.toLowerCase() : text;
  }

  static clear(){
    for(let i = 0; i < MiniGameObjectArray.CAPACITY; i++){
      MiniGameObjectArray.objects[i] = undefined;
    }
    MiniGameObjectArray.index = 0;
  }

  /**
   * findNextEmptyIndex
   * walk from cursor to first empty slot; wrap; return 0xff if full.
   */
  static findNextEmptyIndex(): number {
    const start = MiniGameObjectArray.index;
    let curr = start;
    while(true){
      if(!MiniGameObjectArray.objects[curr]){
        MiniGameObjectArray.index = curr;
        return curr;
      }
      curr = curr + 1;
      if(curr === MiniGameObjectArray.CAPACITY){
        curr = 0;
      }
      MiniGameObjectArray.index = curr;
      if(curr === start){
        return MiniGameObjectArray.INVALID_INDEX;
      }
    }
  }

  /**
   * ctor registration.
   * Stores slot on `object.mgoIndex` and syncs `object.id` for NWScript
   * StackPushObject / StoreState (pushes mgo_index).
   */
  static register(object: GameObject | undefined): number {
    if(!object){ return MiniGameObjectArray.INVALID_INDEX; }
    const existing = object.mgoIndex;
    if(typeof existing === 'number' && existing >= 0 && existing < MiniGameObjectArray.CAPACITY){
      if(MiniGameObjectArray.objects[existing] === object){
        object.id = existing;
        return existing;
      }
    }
    const slot = MiniGameObjectArray.findNextEmptyIndex();
    if(slot === MiniGameObjectArray.INVALID_INDEX){
      console.warn('MiniGameObjectArray: registry full (255)');
      object.mgoIndex = MiniGameObjectArray.INVALID_INDEX;
      return slot;
    }
    MiniGameObjectArray.objects[slot] = object;
    object.mgoIndex = slot;
    // StackPushObject(VirtualMachine, mgo_index) — NWScript object id == slot.
    object.id = slot;
    MiniGameObjectArray.index = slot + 1;
    if(MiniGameObjectArray.index === MiniGameObjectArray.CAPACITY){
      MiniGameObjectArray.index = 0;
    }
    return slot;
  }

  /** ~ — clear objects[mgo_index]. */
  static unregister(object: GameObject | undefined): void {
    if(!object){ return; }
    const slot = object.mgoIndex;
    if(typeof slot !== 'number' || slot < 0 || slot >= MiniGameObjectArray.CAPACITY){
      return;
    }
    if(MiniGameObjectArray.objects[slot] === object){
      MiniGameObjectArray.objects[slot] = undefined;
    }
    object.mgoIndex = MiniGameObjectArray.INVALID_INDEX;
  }

  /** GetMiniGameObject — by index. */
  static get(index: number): GameObject | undefined {
    if(index < 0 || index >= MiniGameObjectArray.CAPACITY){ return undefined; }
    return MiniGameObjectArray.objects[index];
  }

  /**
   * GetMiniGameObjectByName
   * linear scan of live slots; name compare ignores case in TSL only.
   */
  static getByName(name: string | undefined | null): GameObject | undefined {
    const n = MiniGameObjectArray.normalizeName(name);
    if(!n){ return undefined; }
    for(let i = 0; i < MiniGameObjectArray.CAPACITY; i++){
      const obj = MiniGameObjectArray.objects[i];
      if(!obj){ continue; }
      if(MiniGameObjectArray.normalizeName(obj.name) === n){
        return obj;
      }
    }
    return undefined;
  }
}
