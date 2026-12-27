import { replaceUnwearableArmor } from "@engine/managers/partyClothes";
import { GFFObject } from "@core/resource/GFFObject";
import type { Area } from "@engine/module/area/Area";
import { Creature } from "@engine/module/creature/Creature";
import { PlayerCharacter } from "@engine/module/PlayerCharacter";
import EngineLocation from "@engine/runtime/EngineLocation";
import {
  getDefaultAreaLoadContext,
  type AreaLoadContext,
} from "@engine/module/area/AreaLoadContext";

/**
 * Party / player placement during area scene realization.
 */
export class AreaPartyBootstrap {
  static getSpawnLocation(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): EngineLocation {
    const pending = context.getPendingJumpSpawn();
    if(pending){
      context.clearPendingJumpSpawn();
      return new EngineLocation(pending.x, pending.y, pending.z, pending.ox, pending.oy, 0, area);
    }
    const partyManager = context.getPartyManager();
    if(context.isLoadingSave()){
      return new EngineLocation(
        partyManager.PlayerTemplate.RootNode.getFieldByLabel('XPosition').getValue(),
        partyManager.PlayerTemplate.RootNode.getFieldByLabel('YPosition').getValue(),
        partyManager.PlayerTemplate.RootNode.getFieldByLabel('ZPosition').getValue(),
        partyManager.PlayerTemplate.RootNode.getFieldByLabel('XOrientation').getValue(),
        partyManager.PlayerTemplate.RootNode.getFieldByLabel('YOrientation').getValue(),
        0,
        area
      );
    }else if(area.transWP instanceof GFFObject){
      console.log('TransWP', area.transWP);
      return new EngineLocation(
        area.transWP.RootNode.getFieldByLabel('XPosition').getValue(),
        area.transWP.RootNode.getFieldByLabel('YPosition').getValue(),
        area.transWP.RootNode.getFieldByLabel('ZPosition').getValue(),
        area.transWP.RootNode.getFieldByLabel('XOrientation').getValue(),
        area.transWP.RootNode.getFieldByLabel('YOrientation').getValue(),
        0,
        area
      );
    }else{
      console.log('No TransWP');
      return new EngineLocation(
        area.module.entryX,
        area.module.entryY,
        area.module.entryZ,
        area.module.entryDirectionX,
        area.module.entryDirectionY,
        0,
        area
      );
    }
  }

  static async loadPlayer(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    const partyManager = context.getPartyManager();
    const groups = context.getSceneGroups();
    console.log('Loading Player', partyManager.Player)
    try{
      if(partyManager.Player instanceof Creature){
        // A character switched in by SwitchPlayerCharacter stays that NPC.
        const switchedNPC = partyManager.SwitchedPlayerNPC;
        partyManager.Player.npcId = typeof switchedNPC === 'number' && switchedNPC >= 0 ? switchedNPC : -1;

        if(!area.miniGame){
          partyManager.party[ partyManager.GetCreatureStartingPartyIndex(partyManager.Player) ] = partyManager.Player;
        }

        area.assignArea(partyManager.Player);

        // Reset actions between modules; preserve mid-combat ActionList on save load.
        if(!context.isLoadingSave()){
          partyManager.Player.clearAllActions();
        }
        partyManager.Player.force = 0;
        partyManager.Player.collisionManager.groundFace = undefined;
        partyManager.Player.collisionManager.lastGroundFace = undefined;
        partyManager.Player.load();
        partyManager.NotePlayerAlignment?.(partyManager.Player);
        await replaceUnwearableArmor(partyManager.Player);
        try{
          const model = await partyManager.Player.loadModel();
          partyManager.Player.model = model;
          partyManager.Player.model.hasCollision = true;
          let spawnLoc = partyManager.GetSpawnLocation(partyManager.Player);
          partyManager.Player.position.copy(spawnLoc.position);
          partyManager.Player.setFacing(-Math.atan2(spawnLoc.rotation.x, spawnLoc.rotation.y), true);

          partyManager.Player.getCurrentRoom();
          if(!area.miniGame){
            groups.party.add( partyManager.Player.container );
          }
        }catch(e){
          console.error(e);
        }
      }else if(AreaPartyBootstrap.getSwitchedPlayerMember(area, context)){
        // The character switched in (SwitchPlayerCharacter) is still the
        // player; loadParty spawns it with the party.
        return;
      }else{
        let player = new PlayerCharacter( area.getPlayerTemplate() );
        // A save made while switched holds the switched-in NPC as its player.
        const switchedNPC = partyManager.SwitchedPlayerNPC;
        player.npcId = typeof switchedNPC === 'number' && switchedNPC >= 0 ? switchedNPC : -1;

        player.load();
        partyManager.Player = player;
        partyManager.NotePlayerAlignment?.(player);

        if(!area.miniGame){
          partyManager.party[ partyManager.GetCreatureStartingPartyIndex(player) ] = player;
        }

        area.assignArea(player);
        await replaceUnwearableArmor(player);

        try{
          const model = await player.loadModel();
          model.userData.gameObject = player;
          model.hasCollision = true;

          let spawnLoc = partyManager.GetSpawnLocation(player);

          player.position.copy(spawnLoc.position);
          player.setFacing(-Math.atan2(spawnLoc.rotation.x, spawnLoc.rotation.y), true);

          player.getCurrentRoom();
          player.computeBoundingBox(true);
          if(!area.miniGame){
            groups.party.add( player.container );
          }
        }catch(e){
          console.error(e);
        }
      }
    }catch(e){
      console.error(e);
    }
  }

  /**
   * The party member the player character was switched to, when it is coming
   * into this area with the party.
   */
  static getSwitchedPlayerMember(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ){
    if(area.miniGame){
      return undefined;
    }
    const partyManager = context.getPartyManager();
    const npcId = partyManager.SwitchedPlayerNPC;
    if(typeof npcId !== 'number' || npcId < 0){
      return undefined;
    }
    return partyManager.CurrentMembers.find(
      (m) => m.memberID == npcId && partyManager.IsAvailable(npcId)
    );
  }

  /**
   * Nobody in the area wears the player's face: whoever has the same head gets
   * the spare one from their appearance row. Someone in disguise counts by the
   * appearance underneath.
   */
  static async replaceSharedHeads(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    const playerHead = context.getPartyManager().Player?.creatureAppearance?.normalhead ?? -1;
    if(playerHead < 0) return;
    for(const creature of area.creatures){
      const own = creature.pm_IsDisguised ? creature.pm_Appearance : creature.appearance;
      if(creature.useBackupHead || context.getCreatureAppearance(own)?.normalhead !== playerHead) continue;
      creature.useBackupHead = 1;
      await creature.loadHead();
    }
  }

  /**
   * After the party loads, the switched-in character leads it as the player.
   */
  static restoreSwitchedPlayer(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): void {
    if(!AreaPartyBootstrap.getSwitchedPlayerMember(area, context)){
      return;
    }
    const partyManager = context.getPartyManager();
    const npcId = partyManager.SwitchedPlayerNPC;
    const members = partyManager.party.filter((pm) => !!pm);
    const player = members.find((pm) => pm.npcId == npcId);
    if(!player){
      return;
    }
    player.isPC = 1;
    partyManager.Player = player;
    partyManager.party.length = 0;
    partyManager.party.push(player, ...members.filter((pm) => pm !== player));
  }

  /**
   * Load the active party members.
   * Minigame areas leave party empty (see loadPlayer) — companions would otherwise
   * land at PortraitOrder indices with party[0] unset, which breaks GetObjectByTag.
   */
  static async loadParty(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    if(area.miniGame){
      return;
    }
    const partyManager = context.getPartyManager();
    console.log('Loading Party Member');
    for(let i = 0; i < partyManager.CurrentMembers.length; i++){
      await partyManager.LoadPartyMember(i);
    }
    AreaPartyBootstrap.restoreSwitchedPlayer(area, context);
    // Portrait-order mismatch can leave Player in the scene but not in party.
    // initAreaObjects only onSpawns party members — re-insert if missing.
    const player = partyManager.Player;
    if(player && partyManager.party.indexOf(player) < 0){
      const idx = partyManager.GetCreatureStartingPartyIndex(player);
      if(!partyManager.party[idx]){
        partyManager.party[idx] = player;
      }else{
        partyManager.party.push(player);
      }
    }
    // The saved order can still name a companion who left the party while nobody
    // was spawned (a turret fight, say). Close the gap so the party has a leader.
    const present = partyManager.party.filter((pm) => !!pm);
    if(present.length != partyManager.party.length){
      partyManager.party.length = 0;
      partyManager.party.push(...present);
    }
    // Area transit reuses locomotion state from the prior module (WASD walk into
    // a door, etc.). PositionParty leaves creatures in PAUSE (10000).
    for(let i = 0; i < partyManager.party.length; i++){
      const pm = partyManager.party[i];
      if(pm && typeof pm.clearLocomotionState === 'function'){
        pm.clearLocomotionState(true);
        // clearLocomotion may demote walk/run → PAUSE with started=false; apply
        // before fade-in (Mode is still LOADING so tick update skips anim).
        if(typeof pm.primeAnimationPose === 'function'){
          pm.primeAnimationPose();
        }
      }
    }
    // PositionParty → ResetAllFollowData after placing the party.
    partyManager.resetFollowPath(partyManager.party[0]);
    for(const pm of partyManager.party){
      partyManager.QueueFollowLeader(pm);
    }
    // Attach every party member to a room (companions skip this in LoadPartyMember;
    // controlled NPC as party[0] must have a room for UpdateRoom VIS).
    for(let i = 0; i < partyManager.party.length; i++){
      const pm = partyManager.party[i];
      if(!pm) continue;
      if(pm.area !== area){
        area.assignArea(pm);
      }
      if(!pm.room){
        pm.getCurrentRoom();
      }
    }
    // CombatRound fromStruct may run before partners are registered — re-resolve now.
    area.resolveCombatRoundObjectReferences();
  }

  /**
   * Once the party stands in the area: its puppets join it, and unless a save
   * is being loaded nobody arrives sneaking or in solo mode.
   */
  static async settleArrival(
    area: Area,
    context: AreaLoadContext = getDefaultAreaLoadContext(),
  ): Promise<void> {
    const partyManager = context.getPartyManager();
    const isLoadingSave = context.isLoadingSave();
    if(!isLoadingSave) partyManager.LeaveStealthAndSolo();
    if(!area.miniGame) await partyManager.LoadPuppets(area, isLoadingSave);
  }
}
