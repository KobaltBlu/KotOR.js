import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { AppearanceManager } from "@engine/managers/AppearanceManager";
import type { Creature } from "@engine/module/creature/Creature";
import { WALK_RATE_DEFAULT } from "@engine/pathfinding/movementRate";
import { moveToSafeSpotNear } from "@engine/pathfinding/safeStanding";
import { isSafeWalkPoint } from "@engine/pathfinding/safeWalkPoint";
import { BitWise } from "@core/utility/BitWise";

/**
 * EffectDisguise class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectDisguise.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectDisguise extends GameEffect {
  appearance: any;
  constructor(){
    super();
    this.type = GameEffectType.EffectDisguise;

    //intList[0] : appearance.2da id / disguise id
    this.appearance = AppearanceManager.GetCreatureAppearanceById(this.getInt(0));
    
  }

  initialize(){
    super.initialize();

    this.appearance = AppearanceManager.GetCreatureAppearanceById(this.getInt(0));

    return this;
  }

  onApply(){
    if(this.applied)
      return;

    const wearer = BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature) ? this.object as Creature : undefined;
    // One that comes with a save is on the creature already.
    if(wearer && !wearer.effects?.includes(this)){
      if(wearer.isDead?.()){
        this.refuse();
        return;
      }
      this.takeOffOthers(wearer);
    }

    super.onApply();

    const disguise_appearance = AppearanceManager.GetCreatureAppearanceById(this.getInt(0));
    if(disguise_appearance){
      if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature)){
        const creature = this.object as Creature;
        // Already disguised: a save or transition restores the disguised
        // appearance and the original one (PM_Appearance) on its own, so the
        // original must not be overwritten here.
        if(creature.pm_IsDisguised) return;
        creature.pm_Appearance = creature.appearance;
        creature.pm_IsDisguised = true;
        creature.setAppearance(this.getInt(0));
        this.fitNewSize(creature);
        console.log('Disguise applying', creature, this);
        creature.loadModel().then( () => {
          console.log('Disguise applied', creature, this);
        });
      }
    }
  }

  /** A new disguise replaces the one worn, and whatever came with it. */
  private takeOffOthers(creature: Creature){
    for(const effect of (creature.effects ?? []).slice()){
      if(effect === this || !effect?.applied || effect.type !== this.type || !creature.effects.includes(effect)) continue;
      if(effect.id) creature.removeEffectsById(effect.id);
      if(creature.effects.includes(effect)) creature.removeEffect(effect);
    }
  }

  /** A body stays as it fell, unless it is the player's or one that never goes away. */
  private staysDisguised(creature: Creature): boolean {
    if(!creature.isDead?.() || creature.getDeadTemp?.()) return false;
    return !creature.isPC && creature.isDestroyable !== false;
  }

  /** The new body moves at its own pace, and steps aside if it doesn't fit here. */
  private fitNewSize(creature: Creature){
    creature.walkRate = WALK_RATE_DEFAULT;
    if(creature.destroyed || !creature.area || isSafeWalkPoint(creature.area, creature.position, creature)) return;
    moveToSafeSpotNear(creature, creature.position, 20);
  }

  onRemove(){
    if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.Creature)){
      const creature = this.object as Creature;
      if(this.staysDisguised(creature)) return;
      if(creature.pm_IsDisguised){
        creature.appearance = creature.pm_Appearance;
        creature.pm_IsDisguised = false;
        creature.setAppearance(creature.appearance);
        this.fitNewSize(creature);
      }
      console.log('Disguise removing', creature, this);
      creature.loadModel().then( () => {
        console.log('Disguise removed', creature, this);
      });
    }
  }

}

