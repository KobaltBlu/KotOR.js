import { GameState } from "@engine/runtime/GameState";
import { ActionUnlockObject } from "@engine/actions/ActionUnlockObject";
import { refusesLockOrder } from "@engine/actions/lockOrders";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { BaseItemType } from "@core/enums/combat/BaseItemType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { TalentObjectType } from "@engine/enums/engine/TalentObjectType";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { SubSkillType } from "@core/enums/nwscript/SubSkillType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { TwoDAObject } from "@core/resource/TwoDAObject";
import { TalentObject } from "@engine/talents/TalentObject";

import { isCreature } from "@engine/module/guards/isCreature";
import { isItem } from "@engine/module/guards/isItem";

interface SkillClass {
  class: string;
  isClassSkill: boolean;
  recommendedLevel: number;
}

/**
 * TalentSkill class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TalentSkill.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TalentSkill extends TalentObject {
  rank: number;

  label: string;
  name: number;
  description: number;
  icon: string;
  untrained: boolean;
  keyAbility: string;
  armorCheckPenalty: boolean;
  allClassesCanUse: boolean;
  constant: string;
  hostileSkill: boolean;
  droidCanUse: boolean;
  npcCanUse: boolean;

  classData: Map<string, SkillClass> = new Map();

  constructor( id = 0, rank = 0 ){
    super( id );
    this.objectType = TalentObjectType.TalentObject | TalentObjectType.TalentSkill;
    this.rank = rank;
  }
  
  useTalentOnObject(oTarget: GameObject, oCaster: GameObject, nSubSkill: number = 0, oItemUsed?: GameObject){
    this.oCaster = oCaster;
    this.oTarget = oTarget;
    if(this.id == SkillType.SECURITY){
      if(refusesLockOrder(oCaster, true)) return;
      const action = new ActionUnlockObject();
      action.setParameter(0, ActionParameterType.DWORD, this.oTarget.id || GameObjectConstant.OBJECT_INVALID);
      action.setParameter(1, ActionParameterType.DWORD, oItemUsed || GameObjectConstant.OBJECT_INVALID);
      this.oCaster.actionQueue.add(action);
      return;
    }

    if(this.id == SkillType.DEMOLITIONS){
      let action: any;
      if(nSubSkill == SubSkillType.RECOVERTRAP){
        action = new GameState.ActionFactory.ActionRecoverMine();
      }else if(nSubSkill == SubSkillType.EXAMINETRAP){
        action = new GameState.ActionFactory.ActionExamineMine();
      }else if(nSubSkill == SubSkillType.FLAGTRAP){
        action = new GameState.ActionFactory.ActionFlagMine();
      }else{
        action = new GameState.ActionFactory.ActionDisarmMine();
      }
      action.setParameter(0, ActionParameterType.DWORD, this.oTarget.id || GameObjectConstant.OBJECT_INVALID);
      this.oCaster.actionQueue.add(action);
      return;
    }

    // Scripts slip characters in and out of stealth this way; no stealth
    // field generator is needed.
    if(this.id == SkillType.STEALTH){
      if(!isCreature(oCaster) || oCaster.getHP() <= 0 || !oCaster.getCanUseSkill(this.id)) return;
      if(!oCaster.stealthMode && oCaster.combatData.combatState) return;
      oCaster.setActivity(1, !oCaster.stealthMode);
      return;
    }

    // In TSL Awareness turns searching on and off.
    if(this.id == SkillType.AWARENESS){
      if(GameState.GameKey !== GameEngineType.TSL || !isCreature(oCaster) || !oCaster.getCanUseSkill(this.id)) return;
      oCaster.setActivity(2, !oCaster.detectMode);
      return;
    }

    if(this.id == SkillType.TREAT_INJURY || this.id == SkillType.REPAIR){
      if(!isCreature(oCaster)){
        return;
      }
      const caster = oCaster as Creature;
      let kit = isItem(oItemUsed)
        ? oItemUsed as Item
        : undefined;

      // Both medpac and repair-kit use the heal action (skill always Treat Injury).
      if(!kit && this.id == SkillType.TREAT_INJURY){
        kit = caster.getInventory().find((item) => item.baseItemId === BaseItemType.MEDICAL_EQUIPMENT);
      }
      if(!kit && this.id == SkillType.REPAIR){
        kit = caster.getInventory().find((item) => item.baseItemId === BaseItemType.DROID_REPAIR_EQUIPMENT);
      }

      if(!kit){
        return;
      }

      const action = new GameState.ActionFactory.ActionHeal();
      action.setParameter(0, ActionParameterType.DWORD, oTarget.id || GameObjectConstant.OBJECT_INVALID);
      action.setParameter(1, ActionParameterType.DWORD, kit);
      action.setParameter(2, ActionParameterType.INT, 0); // requeue scratch — not skill
      action.setParameter(3, ActionParameterType.INT, 1); // bAllowMove
      caster.actionQueue.add(action);
    }
  }

  setId( value = 0 ){
    this.id = value;
  }

  getRank(){
    return this.rank;
  }

  setRank( value = 0){
    this.rank = value;
  }

  getIcon(){
    return this.icon;
  }

  getName(){
    return this.name != -1 ? GameState.TLKManager.GetStringById(this.name).Value : this.label;
  }

  getDescription(){
    return this.description != -1 ? GameState.TLKManager.GetStringById(this.description).Value : '';
  }

  isUntrained(){
    return this.untrained || false;
  }

  getKeyAbility(){
    return this.keyAbility || '';
  }

  hasArmorCheckPenalty(){
    return this.armorCheckPenalty || false;
  }

  canAllClassesUse(){
    return this.allClassesCanUse || false;
  }

  getCategory(){
    return this.category || 0;
  }

  getMaxCR(){
    return this.maxCR || 0;
  }

  getConstant(){
    return this.constant || '';
  }

  isHostileSkill(){
    return this.hostileSkill || false;
  }

  save(){
    let skillStruct = new GFFStruct();
    skillStruct.addField( new GFFField(GFFDataType.BYTE, 'Rank') ).setValue(this.getRank());
    return skillStruct;
  }

  clone(){
    const skill = new TalentSkill(this.id, this.rank);
    skill.id = this.id;
    skill.label = this.label;
    skill.name = this.name;
    skill.description = this.description;
    skill.icon = this.icon;
    skill.untrained = this.untrained;
    skill.keyAbility = this.keyAbility;
    skill.armorCheckPenalty = this.armorCheckPenalty;
    skill.allClassesCanUse = this.allClassesCanUse;
    skill.category = this.category;
    skill.maxCR = this.maxCR;
    skill.constant = this.constant;
    skill.hostileSkill = this.hostileSkill;
    skill.droidCanUse = this.droidCanUse;
    skill.npcCanUse = this.npcCanUse;
    skill.classData = new Map(this.classData);
    return skill;
  }

  static From2DA(row: any = {}){
    const skill = new TalentSkill();
    skill.id = TwoDAObject.normalizeValue(row.__index, 'number', -1);
    skill.label = TwoDAObject.normalizeValue(row.label, 'string', '');
    skill.name = TwoDAObject.normalizeValue(row.name, 'number', -1);
    skill.description = TwoDAObject.normalizeValue(row.description, 'number', -1);
    skill.icon = TwoDAObject.normalizeValue(row.icon, 'string', '');
    skill.untrained = TwoDAObject.normalizeValue(row.untrained, 'boolean', false);
    skill.keyAbility = TwoDAObject.normalizeValue(row.keyability, 'string', '');
    skill.armorCheckPenalty = TwoDAObject.normalizeValue(row.armorcheckpenalty, 'boolean', false);
    skill.allClassesCanUse = TwoDAObject.normalizeValue(row.allclassescanuse, 'boolean', false);
    skill.category = TwoDAObject.normalizeValue(row.category, 'number', 0);
    skill.maxCR = TwoDAObject.normalizeValue(row.maxcr, 'number', 0);
    skill.constant = TwoDAObject.normalizeValue(row.constant, 'string', '');
    skill.hostileSkill = TwoDAObject.normalizeValue(row.hostileskill, 'boolean', false);
    skill.droidCanUse = TwoDAObject.normalizeValue(row.droidcanuse, 'boolean', false);
    skill.npcCanUse = TwoDAObject.normalizeValue(row.npccanuse, 'boolean', false);

    const classes = GameState.SWRuleSet?.classes;
    if(classes?.length){
      for(let i = 0; i < classes.length; i++){
        const cls = classes[i];
        const classCode = cls?.skillstable || '';
        if(classCode === '')
          continue;

        const classCodeLower = classCode.toLowerCase();

        const isClassSkill = TwoDAObject.normalizeValue(row[`${classCodeLower}_class`], 'boolean', false);
        const recommendedLevel = TwoDAObject.normalizeValue(row[`${classCodeLower}_reco`], 'number', -1);

        const skillClass: SkillClass = {
          class: classCode,
          isClassSkill: isClassSkill,
          recommendedLevel: recommendedLevel,
        };
        
        skill.classData.set(classCode, skillClass);
      }
    }else{
      const classData = GameState.TwoDAManager.datatables.get('classes');
      if(classData){
        for(let i = 0; i < classData.RowCount; i++){
          const classRow = classData.rows[i];

          const classCode = TwoDAObject.normalizeValue(classRow.skillstable, 'string', '');
          if(classCode === '')
            continue;

          const classCodeLower = classCode.toLowerCase();

          const isClassSkill = TwoDAObject.normalizeValue(row[`${classCodeLower}_class`], 'boolean', false);
          const recommendedLevel = TwoDAObject.normalizeValue(row[`${classCodeLower}_reco`], 'number', -1);

          const skillClass: SkillClass = {
            class: classCode,
            isClassSkill: isClassSkill,
            recommendedLevel: recommendedLevel,
          };
          
          skill.classData.set(classCode, skillClass);
        }
      }
    }

    return skill;
  }

}
