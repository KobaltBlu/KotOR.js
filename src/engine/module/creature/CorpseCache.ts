import type { Creature } from "@engine/module/creature/Creature";
import type { Placeable } from "@engine/module/Placeable";

import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * corpse ring — effective capacity 3 retained KeepCorpse shells.
 * Overflow reveals the oldest linked body bag and fades out the oldest shell.
 * Bodies whose bodybag.2da row is a corpse (krayt dragon, rancor) never enter
 * the ring: they stay where they fell until the area unloads.
 */
export class CorpseCache {
  /** ring holds 4 slots with one empty sentinel → 3 live corpses. */
  static readonly CAPACITY = 3;

  /** Seconds a body pushed out of the ring still lies there, and then takes to fade. */
  static readonly EVICT_DELAY_SEC = 1;
  static readonly EVICT_FADE_SEC = 2;

  private shells: Creature[] = [];

  /** Corpse-flagged bodies kept outside the ring (never evicted). */
  private kept: Creature[] = [];

  get size(): number {
    return this.shells.length;
  }

  /** Live KeepCorpse shells for selection / raycast (not saved). */
  get retainedShells(): readonly Creature[] {
    return this.shells;
  }

  has(creature: Creature): boolean {
    return this.shells.indexOf(creature) >= 0 || this.kept.indexOf(creature) >= 0;
  }

  /** Bodies kept outside the ring. */
  get keptBodies(): readonly Creature[] {
    return this.kept;
  }

  /** Whether any retained shell still claims this source creature id. */
  hasSourceCreatureId(sourceId: number): boolean {
    if(!sourceId) return false;
    for(let i = 0; i < this.shells.length; i++){
      if(this.shells[i]?.id === sourceId) return true;
    }
    for(let i = 0; i < this.kept.length; i++){
      if(this.kept[i]?.id === sourceId) return true;
    }
    return false;
  }

  add(creature: Creature){
    if(!creature || this.has(creature)) return;
    while(this.shells.length >= CorpseCache.CAPACITY){
      const oldest = this.shells.shift();
      if(oldest) this.evict(oldest);
    }
    this.shells.push(creature);
  }

  /** Keep a corpse-flagged body outside the ring; it is never evicted. */
  keep(creature: Creature){
    if(!creature || this.has(creature)) return;
    this.kept.push(creature);
  }

  remove(creature: Creature){
    const idx = this.shells.indexOf(creature);
    if(idx >= 0) this.shells.splice(idx, 1);
    const keptIdx = this.kept.indexOf(creature);
    if(keptIdx >= 0) this.kept.splice(keptIdx, 1);
  }

  /** Reveal linked bag and fade/delete the retained shell (cache overflow). */
  evict(creature: Creature){
    this.remove(creature);
    const bag = creature.getBodyBagPlaceable?.();
    if(
      bag &&
      isPlaceable(bag)
    ){
      (bag as Placeable).setBodyBagVisible(true);
    }
    creature.beginRetainedCorpseFadeOut?.(CorpseCache.EVICT_FADE_SEC, CorpseCache.EVICT_DELAY_SEC);
  }

  update(delta: number = 0){
    for(let i = this.shells.length - 1; i >= 0; i--){
      const shell = this.shells[i];
      if(!shell || shell.destroyed){
        this.shells.splice(i, 1);
        continue;
      }
      shell.updateRetainedCorpse?.(delta);
    }
  }

  /** Area unload / dispose — drop all shells without revealing bags. */
  clear(){
    while(this.shells.length){
      const shell = this.shells.pop();
      if(shell && !shell.destroyed){
        shell.disposeRetainedCorpse?.(false);
      }
    }
    while(this.kept.length){
      const body = this.kept.pop();
      if(body && !body.destroyed){
        body.disposeRetainedCorpse?.(false);
      }
    }
  }
}
