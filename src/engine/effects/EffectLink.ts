import { GameEffect } from "@engine/effects/GameEffect";
import { GameEffectType } from "@core/enums/effects/GameEffectType";

/**
 * EffectLink class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectLink.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectLink extends GameEffect {
  effect1: GameEffect;
  effect2: GameEffect;
  constructor(effect1: GameEffect = undefined, effect2: GameEffect = undefined){
    super();
    this.type = GameEffectType.EffectLink;
    this.effect1 = effect1;
    this.effect2 = effect2;
  }

  /** The linked effects are copied too, so each application gets its own pair. */
  copy(): this {
    const copy = super.copy();
    copy.effect1 = this.effect1?.copy();
    copy.effect2 = this.effect2?.copy();
    return copy;
  }

  setSubType(subType = 0){
    super.setSubType(subType);
    this.updateLinked();
  }

  /** Linked effects are one: both take the link's kind, maker, spell, id and length, and so do links inside it. */
  updateLinked(){
    for(const child of [this.effect1, this.effect2]){
      if(!child) continue;
      child.setCreator(this.getCreator());
      child.setSpellId(this.getSpellId());
      child.setId(this.id);
      child.setDurationType(this.getDurationType());
      child.setDuration(this.getDuration());
      child.setExpireDay(this.expireDay);
      child.setExpireTime(this.expireTime);
      child.setSubType(this.getSubType());
      if(child instanceof EffectLink) child.updateLinked();
    }
  }

  onApply(){
    if(this.applied)
      return;
      
    super.onApply();
  }

}

