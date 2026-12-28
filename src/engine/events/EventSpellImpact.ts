import { GameState } from "@engine/runtime/GameState";
import { GameEvent } from "@engine/events/GameEvent";
import { GameEventType } from "@core/enums/events/GameEventType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { TalentSpell } from "@engine/talents/TalentSpell";
import { Vector3 } from "@math";

import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";

/**
 * EventSpellImpact — SpellCastAndImpact AddEventDeltaTime type 0x08.
 * Runs the spell impactscript after CalculateLastSpellProjectileTime delay.
 *
 * @file EventSpellImpact.ts
 */
export class EventSpellImpact extends GameEvent {

  spellId: number = -1;
  impactScript: string = '';
  targetId: number = GameObjectConstant.OBJECT_INVALID;
  itemId: number = GameObjectConstant.OBJECT_INVALID;
  impactPosition: Vector3 = new Vector3();
  /** Force points the cast cost. TSL keeps it in the save. */
  finalForceCost: number = 0;

  constructor(){
    super();
    this.type = GameEventType.EventSpellImpact;
  }

  eventDataFromStruct(struct: GFFStruct){
    if(!(struct instanceof GFFStruct)) return;
    const num = (label: string, fallback = 0) => {
      const f = struct.getFieldByLabel(label);
      return f ? Number(f.getValue()) : fallback;
    };
    const str = (label: string) => {
      const f = struct.getFieldByLabel(label);
      return f ? String(f.getValue() ?? '') : '';
    };
    this.spellId = num('SpellId', -1);
    this.impactScript = str('Script') || str('ImpactScript');
    this.targetId = num('TargetId', GameObjectConstant.OBJECT_INVALID);
    this.itemId = num('ItemId', GameObjectConstant.OBJECT_INVALID);
    this.finalForceCost = num('FinalForceCost');
    // Saves made before the field names matched the original games use PosX/PosY/PosZ
    this.impactPosition.set(
      num('TargetPosX', num('PosX')), num('TargetPosY', num('PosY')), num('TargetPosZ', num('PosZ'))
    );
  }

  execute(){
    const caster = this.getCaller();
    if(!caster) return;

    const scriptName = String(this.impactScript || '').trim();
    if(!scriptName || scriptName === '****') return;

    // Stamp spell-target fields before the impactscript runs
    caster.spellTargetPosition.copy(this.impactPosition);
    if(isCreature(caster)){
      const cre = caster as Creature;
      if(this.itemId !== GameObjectConstant.OBJECT_INVALID){
        const item = GameState.GameObjectManager.GetObjectById(this.itemId);
        if(item) cre.spellCastItem = item as any;
      }
    }

    let spell: TalentSpell | undefined;
    if(this.spellId >= 0){
      spell = new GameState.TalentSpell(this.spellId);
      if(this.targetId !== GameObjectConstant.OBJECT_INVALID){
        const target = GameState.GameObjectManager.GetObjectById(this.targetId);
        if(isGameObject(target)){
          spell.oTarget = target as GameObject;
          if(caster.combatData) caster.combatData.lastSpellTarget = target;
          // A target that moved meanwhile is hit where it is now
          if(target.area === caster.area) caster.spellTargetPosition.copy(target.position);
        }
      }else{
        spell.oTarget = undefined;
      }
    }

    const instance = GameState.NWScript.Load(scriptName);
    if(!instance) return;
    instance.talent = spell;
    instance.run(caster, 0);
  }

  export(){
    const struct = new GFFStruct(0xABCD);
    struct.addField(new GFFField(GFFDataType.DWORD, 'CallerId')).setValue(this.exportCallerId());
    struct.addField(new GFFField(GFFDataType.DWORD, 'Day')).setValue(this.day);
    const eventData = struct.addField(new GFFField(GFFDataType.STRUCT, 'EventData'));
    const data = new GFFStruct(0x6666);
    data.addField(new GFFField(GFFDataType.INT, 'SpellId')).setValue(this.spellId);
    data.addField(new GFFField(GFFDataType.DWORD, 'CasterId')).setValue(this.exportCallerId());
    data.addField(new GFFField(GFFDataType.DWORD, 'TargetId')).setValue(this.targetId);
    data.addField(new GFFField(GFFDataType.DWORD, 'AreaId')).setValue(GameState.module?.area?.id ?? GameObjectConstant.OBJECT_INVALID);
    data.addField(new GFFField(GFFDataType.DWORD, 'ItemId')).setValue(this.itemId);
    data.addField(new GFFField(GFFDataType.CEXOSTRING, 'Script')).setValue(this.impactScript);
    data.addField(new GFFField(GFFDataType.FLOAT, 'TargetPosX')).setValue(this.impactPosition.x);
    data.addField(new GFFField(GFFDataType.FLOAT, 'TargetPosY')).setValue(this.impactPosition.y);
    data.addField(new GFFField(GFFDataType.FLOAT, 'TargetPosZ')).setValue(this.impactPosition.z);
    if(GameState.GameKey === GameEngineType.TSL){
      data.addField(new GFFField(GFFDataType.INT, 'FinalForceCost')).setValue(this.finalForceCost);
    }
    eventData.addChildStruct(data);
    struct.addField(new GFFField(GFFDataType.DWORD, 'EventId')).setValue(this.type);
    struct.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(this.exportObjectId());
    struct.addField(new GFFField(GFFDataType.DWORD, 'Time')).setValue(this.time);
    return struct;
  }
}

/**
 * The waiting impact of a power on its way, as saved games hold it. While the
 * game runs, the cast itself keeps the time (SpellCastInstance).
 */
export function createSpellImpactEvent(opts: {
  caster: GameObject;
  spell: TalentSpell | undefined;
  target?: GameObject;
  itemId?: number;
  impactPosition: Vector3;
  delayMs: number;
}): EventSpellImpact | undefined {
  if(!GameState.module?.timeManager) return undefined;
  const script = String(opts.spell?.impactscript || '').trim();
  if(!script || script === '****') return undefined;

  const delaySec = Math.max(0, (opts.delayMs | 0) / 1000);
  const future = GameState.module.timeManager.getFutureTimeFromSeconds(delaySec);
  const evt = new GameState.GameEventFactory.EventSpellImpact() as EventSpellImpact;
  evt.setCaller(opts.caster);
  evt.setObject(opts.caster);
  evt.setDay(future.pauseDay);
  evt.setTime(future.pauseTime);
  evt.spellId = opts.spell?.id ?? -1;
  evt.impactScript = script;
  evt.targetId = opts.target?.id ?? GameObjectConstant.OBJECT_INVALID;
  evt.finalForceCost = opts.spell && isCreature(opts.caster) ? opts.caster.getAdjustedForcePointCost(opts.spell) : 0;
  evt.itemId = opts.itemId ?? GameObjectConstant.OBJECT_INVALID;
  evt.impactPosition.copy(opts.impactPosition);
  return evt;
}
