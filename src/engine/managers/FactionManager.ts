import { CurrentGame } from "@engine/save/CurrentGame";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";

import * as path from "path";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { Faction } from "@engine/world/Faction";
import { Reputation } from "@engine/world/Reputation";
import { SWFaction } from "@engine/rules/SWFaction";
import { ReputationConstant } from "@engine/enums/engine/ReputationConstant";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { GameState } from "@engine/runtime/GameState";
import { TwoDAManager } from "@core/managers/TwoDAManager";

import { isArea } from "@engine/module/guards/isArea";
import { isAreaOfEffect } from "@engine/module/guards/isAreaOfEffect";
import { isCreature } from "@engine/module/guards/isCreature";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { isTrigger } from "@engine/module/guards/isTrigger";

const blacklist = ['(Row Label)', '__index', 'label'];

const REPUTATION_STATUS = {
  HOSTILE: 0,
  NEUTRAL: 1,
  FRIENDLY: 2,
};

/**
 * FactionManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file FactionManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class FactionManager {

  static FACTION_COUNT = 0;
  static factions = new Map<number, Faction>();

  static Init(){
    FactionManager.FACTION_COUNT = 0;
    FactionManager.factions.clear();
  }

  static AddCreatureToFaction( creature: GameObject ){
    if(BitWise.InstanceOf(creature?.objectType, GameObjectType.Creature)){
      FactionManager.RemoveCreatureFromFaction(creature);
      if(creature.faction){
        creature.faction.addMember(creature as Creature);
      }
    }
  }

  static RemoveCreatureFromFaction( creature: GameObject){
    if(BitWise.InstanceOf(creature?.objectType, GameObjectType.Creature)){
      let faction = creature.faction;
      if(faction){
        faction.removeMember(creature as Creature);
      }
    }
  }

  static GetFactionLeader( creature: GameObject ){
    if(BitWise.InstanceOf(creature?.objectType, GameObjectType.Creature)){
      if(creature.faction?.id === 0){
        // The player's own character, also while a companion leads.
        return GameState.PartyManager.Player ?? GameState.PartyManager.party[0];
      }else{
        let faction = FactionManager.GetCreatureFaction(creature);
        if(faction){
          return faction.getLeader();
        }
      }
    }
    return undefined;
  }

  static GetCreatureFaction(oSource: GameObject){
    if(BitWise.InstanceOf(oSource?.objectType, GameObjectType.Creature)){
      return oSource.faction;
    }

    return undefined;
  }

  static GetFactionByLabel( label = '' ){
    label = label.toLocaleLowerCase();
    let faction;
    for (let key of FactionManager.factions.keys()) {
      faction = FactionManager.factions.get(key);
      if(faction.label.toLocaleLowerCase() == label){
        return faction;
      }
    }
    return undefined;
  }

  static SetFactionReputation(oSource: GameObject, oTarget: GameObject, value = 50){

    if(!(BitWise.InstanceOf(oSource?.objectType, GameObjectType.GameObject)) || !(BitWise.InstanceOf(oTarget?.objectType, GameObjectType.GameObject)))
      return false;

    if(oSource.faction == oTarget.faction)
      return false;

    value = Math.max(0, Math.min(value, ReputationConstant.FRIENDLY));
    if(oSource.faction && oTarget.faction){
      oSource.faction.setReputation(oTarget.faction.id, value);
      return true;
    }
    return false;
  }

  static AdjustFactionReputation(oSource: GameObject, oTarget: GameObject, value = 50){

    if(!(BitWise.InstanceOf(oSource?.objectType, GameObjectType.GameObject)) || !(BitWise.InstanceOf(oTarget?.objectType, GameObjectType.GameObject)))
      return false;

    if(oSource.faction == oTarget.faction)
      return false;

    value = Math.max(-100, Math.min(value, 100));
    let fac1 = oSource.faction;
    let fac2 = oTarget.faction;
    if(fac1 && fac2){
      fac1.adjustReputation(oTarget.faction.id, value);
      return true;
    }
    return false;
  }

  static IsHostile(oSource: GameObject, oTarget: GameObject): boolean {
    return FactionManager.GetReputation(oSource, oTarget) <= 10;
  }

  static IsNeutral(oSource: GameObject, oTarget: GameObject): boolean {
    let rep = FactionManager.GetReputation(oSource, oTarget);
    return (rep >= 11) && (rep <= 89);
  }

  static IsFriendly(oSource: GameObject, oTarget: GameObject): boolean {
    return FactionManager.GetReputation(oSource, oTarget) >= 90;
  }

  static GetReputation(oSource: GameObject, oTarget: GameObject): number {
    // -> 0-10 means oSource is hostile to oTarget
    // -> 11-89 means oSource is neutral to oTarget
    // -> 90-100 means oSource is friendly to oTarget
    // -> an invalid object or one without a faction is neutral (50)
    if(!(BitWise.InstanceOf(oSource?.objectType, GameObjectType.GameObject)) || !(BitWise.InstanceOf(oTarget?.objectType, GameObjectType.GameObject)))
      return 50;

    // An area of effect stands for whoever made it.
    if(isAreaOfEffect(oSource)) return FactionManager.GetReputation(oSource.creator, oTarget);
    if(isAreaOfEffect(oTarget)) return FactionManager.GetReputation(oSource, oTarget.creator);

    if(oSource === oTarget) return ReputationConstant.FRIENDLY;

    // Party members count as the Player faction whatever faction their
    // template gives them, and always like each other.
    const sourceInParty = FactionManager.isPartyCreature(oSource);
    const targetInParty = isCreature(oSource) && FactionManager.isPartyCreature(oTarget);
    if(sourceInParty && targetInParty) return ReputationConstant.FRIENDLY;

    const sourceFaction = sourceInParty ? FactionManager.factions.get(0) : oSource.faction;
    const targetFactionId = targetInParty ? 0 : oTarget.faction?.id;
    if(sourceFaction && targetFactionId !== undefined){
      let reputation = sourceFaction.reputations[targetFactionId];
      if(reputation instanceof Reputation){
        return reputation.reputation;
      }
    }

    return 50;
  }

  private static isPartyCreature(object: GameObject): boolean {
    return isCreature(object) && !!(object as Creature).isPartyMember?.();
  }

  /**
   * The Player faction and each other faction share one reputation value,
   * read the same way from either side. The repute.2da loader builds them
   * shared; a saved table is read back as separate values, so link them
   * again with the Player faction's value.
   */
  static linkPlayerReputations(){
    const player = FactionManager.factions.get(0);
    if(!player) return;
    FactionManager.factions.forEach((faction, id) => {
      if(id === 0) return;
      const shared = player.reputations[id];
      if(shared instanceof Reputation){
        faction.reputations[0] = shared;
      }
    });
  }

  static Load2DA(): void {
    console.log('FactionManager.Load2DA', 'loading...');
    //Clear the factions list
    FactionManager.Init();

    let swFactions = GameState.SWRuleSet?.factions;
    if(!swFactions?.length){
      // The rules have not loaded repute.2da yet
      const repute2DA = TwoDAManager.datatables.get('repute');
      if(!repute2DA) return;
      swFactions = [];
      for(let i = 0; i < repute2DA.RowCount; i++){
        swFactions.push(SWFaction.From2DA(repute2DA.rows[i], repute2DA.columns));
      }
    }

    FactionManager.FACTION_COUNT = swFactions.length;
    for(const sw of swFactions){
      if(!sw) continue;
      const faction = new Faction();
      faction.id = sw.id;
      faction.label = sw.label;
      faction.global = 1;
      faction.initReputations(FactionManager.FACTION_COUNT, ReputationConstant.FRIENDLY);
      // Each faction has its own opinion of every other one.
      for(let i = 0; i < FactionManager.FACTION_COUNT; i++){
        if(sw.id === 0 && i === 0) continue;
        faction.setReputation(i, sw.getReputation(i));
      }
      FactionManager.factions.set(faction.id, faction);
    }
    FactionManager.linkPlayerReputations();
  }

  /**
   * Both games start from repute.2da here too: its factions beyond the saved
   * list are added, and its values stand wherever the save holds none. A value
   * of 100 is never saved, so one that a script raised to 100 goes back.
   */
  static LoadFAC( gff: GFFObject ){
    console.log('FactionManager.LoadFAC');
    if(gff instanceof GFFObject){
      FactionManager.Load2DA();
      const tableCount = FactionManager.FACTION_COUNT;

      let factionList = gff.RootNode.getFieldByLabel('FactionList').getChildStructs();
      FactionManager.FACTION_COUNT = Math.max(tableCount, factionList.length);
      for(let i = 0, len = factionList.length; i < len; i++){
        const saved = Faction.FromStruct(factionList[i]);
        if(!saved) continue;
        saved.id = i;
        const known = FactionManager.factions.get(i);
        if(known){
          known.label = saved.label;
          known.global = saved.global;
          known.parentId = saved.parentId;
        }else{
          FactionManager.factions.set(i, saved);
        }
      }

      FactionManager.factions.forEach((faction, id) => {
        for(let i = faction.reputations.length; i < FactionManager.FACTION_COUNT; i++){
          faction.reputations[i] = new Reputation(id, i, ReputationConstant.FRIENDLY);
        }
      });

      let repList = gff.RootNode.getFieldByLabel('RepList').getChildStructs();
      for(let i = 0, len = repList.length; i < len; i++){
        let repStruct = repList[i];
        if(repStruct instanceof GFFStruct){
          let reputation = Reputation.FromStruct(repStruct);
          // What others think of the player is read from the player's own row.
          if(reputation instanceof Reputation && reputation.id2 > 0){
            let faction = FactionManager.factions.get(reputation.id1);
            if(faction){
              faction.setReputation(reputation.id2, Math.max(0, Math.min(reputation.reputation, ReputationConstant.FRIENDLY)));
            }
          }
        }
      }
      FactionManager.linkPlayerReputations();
      return true;
    }
    return false;
  }

  static async Load(){
    let fac_path = path.join( CurrentGame.gameinprogress_dir, 'repute.fac');
    const exists = await GameFileSystem.exists( fac_path );
    try{
      if(exists){
        const buffer = await GameFileSystem.readFile( fac_path )
        if(FactionManager.LoadFAC( new GFFObject(buffer) )){
          console.log('ReputationLoader: loaded', 'CurrentGame .fac');
        }else{
          console.error('ReputationLoader: failed', `couldn't load repute.fac`);
          FactionManager.Load2DA();
          console.log('ReputationLoader: loaded', 'default faction data');
        }
      }else{
        // A new game has no repute.fac until the first module save: repute.2da is the source.
        FactionManager.Load2DA();
        console.log('ReputationLoader: loaded', 'default faction data');
      }
    }catch(e){
      console.error(e);
      FactionManager.Load2DA();
      console.log('ReputationLoader: loaded', 'default faction data');
    }
  }

  static Save(){
    let gff = new GFFObject();
    gff.FileType = 'FAC ';

    let factionList = gff.RootNode.addField( new GFFField(GFFDataType.LIST, 'FactionList') );
    let repList = gff.RootNode.addField( new GFFField(GFFDataType.LIST, 'RepList') );

    let facIdx = 0;
    let repIdx = 0;

    FactionManager.factions.forEach( (faction, id) => {
      let facStruct = faction.toStruct(facIdx++);
      if(facStruct instanceof GFFStruct){
        factionList.addChildStruct(facStruct);
      }

      for(let i = 0; i < faction.reputations.length; i++){
        let reputation = faction.reputations[i];
        if(reputation.reputation < ReputationConstant.FRIENDLY){
          let repStruct = reputation.toStruct(repIdx++, id, i);
          if(repStruct instanceof GFFStruct){
            repList.addChildStruct(repStruct);
          }else{
            console.log('FactionManager.save', 'invalid struct', id, i, repStruct);
          }
        }else{
          //console.log('FactionManager.save', 'skipping because 100', id, i, reputation.reputation);
        }
      }
    });

    return gff;
  }

  static Export( filename = '' ){
    console.log('FactionManager.Export', filename);
    return new Promise<void>( (resolve, reject) => {
      let fac = FactionManager.Save();
      if(fac instanceof GFFObject){
        fac.export( filename, () => {
          resolve();
        }, () => {
          resolve();
        });
      }
    });
  }

  /**
   * Put an object on another side. Creatures and doors drop their orders, and
   * a living creature looks at everyone around it afresh.
   */
  static moveToFaction(object: GameObject, factionId: number): void {
    FactionManager.RemoveCreatureFromFaction(object);
    object.factionId = factionId;
    object.faction = FactionManager.factions.get(factionId);
    if(isPlaceable(object) || isTrigger(object)) return;
    FactionManager.AddCreatureToFaction(object);
    object.clearAllActions(true);
    if(isCreature(object) && !object.isDead() && !object.getDeadTemp()) object.clearVisibleList();
  }

  /**
   * Resolve the area used by ChangeByFaction.
   * Caller may be a creature/object (→ GetArea) or the area itself.
   */
  static resolveCallerArea(caller: GameObject | undefined): Area | undefined {
    if(!caller) return undefined;
    if(isArea(caller)){
      return caller as Area;
    }
    return caller.area;
  }

  /**
   * ChangeByFaction
   * ChangeFactionByFaction / SurrenderByFaction.
   *
   * All creatures in the caller's area whose FactionID matches `fromFactionId`
   * join `toFactionId`. Surrender also clears combat/actions and pacifies.
   */
  static changeFactionByFaction(
    caller: GameObject | undefined,
    fromFactionId: number,
    toFactionId: number,
    surrender: boolean = false,
  ): void {
    const area = FactionManager.resolveCallerArea(caller);
    if(!area?.creatures?.length) return;

    const toFaction = FactionManager.factions.get(toFactionId);
    if(!toFaction) return;

    for(let i = 0; i < area.creatures.length; i++){
      const creature = area.creatures[i] as Creature;
      if(!creature) continue;

      const factionId = creature.faction?.id ?? creature.factionId;
      if(factionId !== fromFactionId) continue;

      creature.faction = toFaction;
      creature.factionId = toFactionId;
      FactionManager.AddCreatureToFaction(creature);

      if(surrender){
        // SetCombatState(0, 1), ClearAllActions(1), PacifyCreature
        creature.setCombatState(false);
        creature.clearAllActions(true);
        creature.pacifyCreature();
      }else{
        // ClearVisibleList + UpdateVisibleList(0)
        creature.clearVisibleList();
      }
    }
  }

}
