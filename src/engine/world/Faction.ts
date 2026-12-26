// import { FactionManager } from "@engine/managers";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Reputation } from "@engine/world/Reputation";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { ReputationConstant } from "@engine/enums/engine/ReputationConstant";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * Faction class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file Faction.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Faction {

  id = 0;
  label = '';
  global = 0;
  parentId = 4294967295;
  creatures: Creature[] = [];

  reputations: Reputation[] = [];

  addMember( creature: Creature ){
    if(isCreature(creature)){
      if(this.creatures.indexOf(creature) == -1){
        this.creatures.push(creature);
      }
    }
  }

  removeMember( creature: Creature ){
    if(isCreature(creature)){
      let index = this.creatures.indexOf(creature);
      if(index >= 0){
        this.creatures.splice(index, 1);
      }
    }
  }

  initReputations( factionCount: number, value = ReputationConstant.FRIENDLY ){
    this.reputations = [];
    for(let i = 0; i < factionCount; i++){
      this.reputations[i] = new Reputation(this.id, i, value);
    }
  }

  setReputation(id = -1, value = 100){
    let reputation = this.reputations[id];
    if(reputation instanceof Reputation){
      reputation.reputation = value;
    }
  }

  adjustReputation(id = -1, value = 100){
    let reputation = this.reputations[id];
    if(reputation instanceof Reputation){
      reputation.reputation = reputation.reputation + value;
      reputation.reputation = Math.max(0, Math.min(reputation.reputation, 100));
    }
  }

  getReputation(id = -1){
    let reputation = this.reputations[id];
    if(reputation instanceof Reputation){
      return reputation.reputation;
    }
    return ReputationConstant.NEUTRAL;
  }

  getCreatureReputation(oTarget: GameObject){
    if(isCreature(oTarget) && oTarget.faction){
      let reputation = this.reputations[oTarget.faction.id];
      if(reputation instanceof Reputation){
        return reputation.reputation;
      }
    }
    return undefined;
  }

  /**
   * The member with the highest score, the first of equals. When it must be
   * visible, only members with a clear line to the given creature count.
   */
  private pickMember(score: (creature: Creature) => number, floor: number, visibleTo?: Creature): Creature | undefined {
    let best = floor;
    let picked: Creature | undefined;
    for(const creature of this.creatures){
      if(creature.faction != this) continue;
      const value = score(creature);
      if(!(value > best)) continue;
      if(visibleTo && !creature.hasLineOfSight(visibleTo, Infinity, { ignorePerceptionRange: true })) continue;
      best = value;
      picked = creature;
    }
    return picked;
  }

  /** The member with the highest challenge rating. */
  getLeader(){
    return this.pickMember((creature) => creature.challengeRating, 0);
  }

  /** The member with the fewest levels. */
  getWeakestMember(visibleTo?: Creature){
    return this.pickMember((creature) => -creature.getTotalClassLevel(), -999, visibleTo);
  }

  /** The member with the most levels. */
  getStrongestMember(visibleTo?: Creature){
    return this.pickMember((creature) => creature.getTotalClassLevel(), 0, visibleTo);
  }

  /** The living member missing the most hit points. */
  getMostDamagedMember(visibleTo?: Creature){
    return this.pickMember((creature) => creature.isDead() ? -Infinity : creature.getMaxHP() - creature.getHP(), -1, visibleTo);
  }

  /** The living member missing the fewest hit points. */
  getLeastDamagedMember(visibleTo?: Creature){
    return this.pickMember((creature) => creature.isDead() ? -Infinity : creature.getHP() - creature.getMaxHP(), -999, visibleTo);
  }

  getWorstACMember(visibleTo?: Creature){
    return this.pickMember((creature) => -creature.getAC(), -999, visibleTo);
  }

  getBestACMember(visibleTo?: Creature){
    return this.pickMember((creature) => creature.getAC(), 0, visibleTo);
  }

  getMemberGold(){
    let gold = 0;
    let creature;
    for(let i = 0, len = this.creatures.length; i < len; i++){
      creature = this.creatures[i];
      if(creature.faction == this){
        gold += creature.getGold();
      }
    }
    return gold;
  }

  getAverageReputation(oTarget: GameObject){
    if(isCreature(oTarget)){
      let totalRep = 0;
      let totalCreatures = 0;
      for(let i = 0, len = this.creatures.length; i < len; i++){
        let creature = this.creatures[i];
        if(creature.faction == this){
          totalRep += this.getCreatureReputation(oTarget);
          totalCreatures++;
        }
      }
      return Math.floor(totalRep / totalCreatures); 
    }
    return -1;
  }

  getAverageGoodEvilAlignment(){
    // if(oTarget instanceof Creature){
      let totalGoodEvil = 0;
      let totalCreatures = 0;
      for(let i = 0, len = this.creatures.length; i < len; i++){
        let creature = this.creatures[i];
        if(creature.faction == this){
          totalGoodEvil += creature.getGoodEvil();
          totalCreatures++;
        }
      }
      return Math.floor(totalGoodEvil / totalCreatures); 
    // }
    return -1;
  }

  getAverageLevel(){
    // if(oTarget instanceof Creature){
      let totalLevel = 0;
      let totalCreatures = 0;
      for(let i = 0, len = this.creatures.length; i < len; i++){
        let creature = this.creatures[i];
        if(creature.faction == this){
          totalLevel += creature.getTotalClassLevel();
          totalCreatures++;
        }
      }
      return Math.floor(totalLevel / totalCreatures); 
    // }
    return -1;
  }

  getAverageExperience(){
    // if(oTarget instanceof Creature){
      let totalExp = 0;
      let totalCreatures = 0;
      for(let i = 0, len = this.creatures.length; i < len; i++){
        let creature = this.creatures[i];
        if(creature.faction == this){
          totalExp += creature.getXP();
          totalCreatures++;
        }
      }
      return Math.floor(totalExp / totalCreatures); 
    // }
    return -1;
  }

  getMostFrequestClass(){
    // if(oTarget instanceof Creature){
      let classCount = new Map();
      for(let i = 0, len = this.creatures.length; i < len; i++){
        let creature = this.creatures[i];
        if(creature.faction == this){
          let creatureClass = creature.getMainClass();
          if(creatureClass){
            classCount.set(creatureClass, (typeof classCount.get(creatureClass) == 'number') ? classCount.get(creatureClass) + 1 : 1);
          }
        }
      }
      if(classCount.size){
        let bestClass = undefined;
        let count = -Infinity;
        for(let c of classCount.entries()){
          if(c[1] > count){
            bestClass = c[0];
            count = c[1];
          }
        }
        return typeof bestClass == 'number' ? bestClass : -1; 
      }else{
        return -1;
      }
    // }
    return -1;
  }

  /** Where the next search for a member carries on. */
  private nextMemberIndex = 0;

  /** The first player character of the faction, or the first member who isn't one. */
  getFirstMember(isPC = true){
    this.nextMemberIndex = 0;
    return this.getNextMember(isPC);
  }

  /** The one after the member found last, whichever script asked for that. */
  getNextMember(isPC = true): Creature | undefined {
    for(let i = this.nextMemberIndex; i < this.creatures.length; i++){
      const creature = this.creatures[i];
      if(creature.faction == this && !!creature.isPC === isPC){
        this.nextMemberIndex = i + 1;
        return creature;
      }
    }
    return undefined;
  }

  toStruct(structIdx: number){
    let struct = new GFFStruct(structIdx);

    struct.addField( new GFFField(GFFDataType.WORD, 'FactionGlobal') ).setValue(this.global);
    struct.addField( new GFFField(GFFDataType.CEXOSTRING, 'FactionName') ).setValue(this.label);
    struct.addField( new GFFField(GFFDataType.DWORD, 'FactionParentID') ).setValue(this.parentId);

    return struct;
  }

  static From2DARow( row: any = undefined ){
    if(typeof row === 'object'){
      let faction = new Faction();
      faction.id = row.__index;
      faction.label = row.label;
      faction.global = 1;



      return faction;
    }
    return undefined;
  }

  static FromStruct( struct: GFFStruct ){
    if( struct instanceof GFFStruct ){
      let faction = new Faction();

      faction.id = struct.getType();

      if(struct.hasField('FactionGlobal'))
        faction.global = struct.getFieldByLabel('FactionGlobal').getValue();

      if(struct.hasField('FactionName'))
        faction.label = struct.getFieldByLabel('FactionName').getValue();

      if(struct.hasField('FactionParentID'))
        faction.parentId = struct.getFieldByLabel('FactionParentID').getValue();

      return faction;
    }
    return undefined;
  }

}