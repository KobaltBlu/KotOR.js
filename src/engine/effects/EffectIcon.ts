import { GameEffect } from "@engine/effects/GameEffect";
import { GameState } from "@engine/runtime/GameState";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { IEffectIconListItem } from "@engine/interface/module/IEffectIconListItem";
import { TextureLoader } from "@engine/loaders";
// import { TwoDAManager } from "@engine/managers";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { BitWise } from "@core/utility/BitWise";

/**
 * EffectIcon class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EffectIcon.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EffectIcon extends GameEffect {
  constructor(){
    super();
    this.type = GameEffectType.EffectIcon;
    
    //intList[0] : icon id

  }

  onApply(){
    if(this.applied)
      return;

    super.onApply();

    // An instant effect shows no icon.
    if(this.getDurationType() === GameEffectDurationType.INSTANT) return;

    const iconId = this.getInt(0);
    if(!BitWise.InstanceOf(this.object?.objectType, GameObjectType.GameObject)) return;
    const icons = this.object.effectIconList;
    if(icons.some((effectIcon: IEffectIconListItem) => effectIcon.id == iconId)) return;

    const row = GameState.TwoDAManager.datatables.get('effecticon')?.rows?.[iconId];
    if(!row) return;
    const resref: string = row['iconresref'];
    const good = parseInt(row['good']);
    const priority = parseInt(row['priority']);
    if(!resref || resref === '****' || isNaN(priority)) return;
    // TSL lists effects by name under helpful or harmful, so a row without either is left out.
    if(GameState.GameKey === GameEngineType.TSL && (isNaN(good) || isNaN(parseInt(row['namestrref'])))) return;

    const icon: IEffectIconListItem = {
      id: iconId,
      resref: resref,
      good: isNaN(good) ? undefined : good !== 0,
      priority: priority
    };
    // Lowest priority number first; equal ones in the order they came.
    const at = icons.findIndex((other: IEffectIconListItem) => priority < other.priority);
    icons.splice(at < 0 ? icons.length : at, 0, icon);
    TextureLoader.Load(resref).then((texture: OdysseyTexture) => {
      icon.texture = texture;
    });
  }

  onRemove(): void {
    super.onRemove();
    const iconId = this.getInt(0);
    if(BitWise.InstanceOf(this.object?.objectType, GameObjectType.GameObject)){
      const icon = this.object.effectIconList.find( (effectIcon: IEffectIconListItem) => {
        return effectIcon.id == iconId;
      });
      if(icon){
        const idx = this.object.effectIconList.indexOf(icon);
        if(idx >= 0) this.object.effectIconList.splice( idx, 1 );
        if(icon.texture){
          icon.texture.dispose();
        }
      }
    }
  }

}

