import { GameEvent } from "@engine/events/GameEvent";
import { GameEventType } from "@core/enums/events/GameEventType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import type { NWScriptEvent } from "@engine/nwscript/events/NWScriptEvent";
import { NWScriptEventFactory } from "@engine/nwscript/events/NWScriptEventFactory";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { ScriptHook, SignalEventType } from "@core/enums";
import { NWScriptEventType } from "@core/enums/nwscript/NWScriptEventType";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Item } from "@engine/module/Item";
import { disarmMinedObject, isSafeFromGroundMines, runMineEvent } from "@engine/actions/minedObject";
import { runTriggerOnDisarmScript, setOffGroundMine } from "@engine/actions/mineSkill";

import { isPlayerRequest } from "@engine/multiplayer/multiplayerRole";
import { isCreature } from "@engine/module/guards/isCreature";
import { isAreaEffect } from "@engine/module/guards/isAreaEffect";
import { isDoor } from "@engine/module/guards/isDoor";
import { isMGEnemy } from "@engine/module/guards/isMGEnemy";
import { isMGObstacle } from "@engine/module/guards/isMGObstacle";
import { isMGPlayer } from "@engine/module/guards/isMGPlayer";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { isTrigger } from "@engine/module/guards/isTrigger";

/**
 * EventSignalEvent class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file EventSignalEvent.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class EventSignalEvent extends GameEvent {
  event: NWScriptEvent;
  eventType: number;
  /** Integer data of an engine event, saved with it. */
  ints: number[] = [];
  /** Objects of an engine event, saved with it. */
  objects: GameObject[] = [];
  /** Set when the module itself is signalled, so its scripts run instead of the object's. */
  signalModule: boolean = false;
  constructor(){
    super();

    //Event Type
    this.type = GameEventType.EventSignalEvent;

    this.event = undefined;

  }

  setEvent(event: NWScriptEvent){
    if(event){
      this.event = event;
    }
  }

  eventDataFromStruct(struct: GFFStruct){
    if(struct instanceof GFFStruct){
      this.eventType = struct.getFieldByLabel('EventType')?.getValue();
      const scriptEvent = NWScriptEventFactory.EventFromStruct(struct);
      if(scriptEvent){
        this.event = scriptEvent;
        // The module has no object of its own, so its events are saved with object id 0
        if((this.objectId | 0) === 0 && GameState.module?.area){
          this.signalModule = true;
          this.setObject(GameState.module.area as any);
        }
        return;
      }
      const intList = struct.getFieldByLabel('IntList');
      this.ints = (intList?.getChildStructs() ?? []).map(
        (entry) => entry.getFieldByLabel('Parameter')?.getValue() | 0
      );
      const objectList = struct.getFieldByLabel('ObjectList');
      this.objects = (objectList?.getChildStructs() ?? []).map(
        (entry) => GameState.GameObjectManager.GetObjectById(entry.getFieldByLabel('Parameter')?.getValue())
      );
      if(this.isItemHandOver() && GameState.module?.area){
        this.signalModule = true;
        this.setObject(GameState.module.area as any);
      }
    }
  }

  /** An item came to a creature or left one; the module's scripts hear of it. */
  private isItemHandOver(): boolean {
    return this.eventType === SignalEventType.OnAcquireItem || this.eventType === SignalEventType.OnLoseItem;
  }

  private runItemHandOver(){
    const mod = GameState.module;
    if(!mod) return;
    const item = this.objects[0] as Item;
    let hook = ScriptHook.ModuleOnPlayerAcquireItem;
    if(this.eventType === SignalEventType.OnAcquireItem){
      mod.lastItemAcquired = item;
      mod.lastItemAcquiredFrom = this.objects[1];
    }else{
      // Both games answer GetModuleItemLostBy with the item itself
      mod.lastItemLost = item;
      mod.lastItemLostBy = item;
      hook = ScriptHook.ModuleOnUnAcquireItem;
    }
    mod.scripts?.[hook]?.newInstance().run(mod.area, 0);
  }

  execute(){
    if(this.signalModule && this.isItemHandOver()){
      this.runItemHandOver();
      return;
    }
    const obj = this.getObject() as GameObject;
    // NWScript SignalEvent path — queued EventSignalEvent carries an NWScriptEvent
    if(this.event){
      const mod = GameState.module;
      if(this.signalModule && mod){
        if(this.event.type === NWScriptEventType.EventUserDefined){
          const onUserDefined = mod.scripts[ScriptHook.ModuleOnUserDefined];
          if(onUserDefined){
            const caller = mod.area ?? obj;
            if(caller) caller.userDefinedEventNumber = this.event.getInt(0) | 0;
            onUserDefined.run(caller, 0);
          }
          return;
        }
        if(this.event.type === NWScriptEventType.EventActivateItem){
          mod.itemActivated = this.event.getObject(0) as Item;
          mod.itemActivator = (this.event.getObject(1) as Creature) ?? (this.getCaller() as Creature);
          mod.itemActivatedTarget = this.event.getObject(3);
          mod.itemActivatedTargetLocation = new EngineLocation(
            this.event.getFloat(0) || 0,
            this.event.getFloat(1) || 0,
            this.event.getFloat(2) || 0,
            0, 0, 0,
            mod.area ?? mod.itemActivator?.area
          );
          const onActivate = mod.scripts[ScriptHook.ModuleOnPlayerActivateItem];
          if(onActivate){
            onActivate.run(mod.area ?? obj, 0);
          }
          return;
        }
      }
      if(isGameObject(obj)){
        if(this.event.type === NWScriptEventType.EventUserDefined && isPlayerRequest(this.getCaller(), obj, this.event.getInt(0) | 0)) return;
        if(GameState.GameKey === GameEngineType.KOTOR && isTrigger(obj) && this.event.type === NWScriptEventType.EventUserDefined){
          // In KotOR the sender of the event runs a trigger's script; the trigger keeps the number.
          const sender = this.getCaller();
          obj.userDefinedEventNumber = this.event.getInt(0) | 0;
          obj.getScriptInstance(ScriptHook.TriggerOnUserDefined)?.run(isGameObject(sender) ? sender : obj);
          return;
        }
        obj.scriptEventHandler(this.event);
      }
      return;
    }

    if(!isGameObject(obj)){
      return;
    }

    switch(this.eventType){
      case SignalEventType.OnClose:
        if(isPlaceable(obj)){
          const instance = obj.getScriptInstance(ScriptHook.PlaceableOnClosed);
          if(instance){
            instance.run(obj);
          }
        }else if(isDoor(obj)){
          const instance = obj.getScriptInstance(ScriptHook.DoorOnClosed);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnOpen:
        if(isPlaceable(obj)){
          const instance = obj.getScriptInstance(ScriptHook.PlaceableOnOpen);
          if(instance){
            instance.run(obj);
          }
        }else if(isDoor(obj)){
          const instance = obj.getScriptInstance(ScriptHook.DoorOnOpen);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnDamaged:
        if(isPlaceable(obj)){
          const instance = obj.getScriptInstance(ScriptHook.PlaceableOnDamaged);
          if(instance){
            instance.run(obj);
          }
        }else if(isDoor(obj)){
          const instance = obj.getScriptInstance(ScriptHook.DoorOnDamaged);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGObstacle(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGEnemyOnDamage);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGEnemy(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGEnemyOnDamage);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGPlayer(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGPlayerOnDamage);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnDeath:
        if(isCreature(obj)){
          const instance = obj.getScriptInstance(ScriptHook.CreatureOnDeath);
          if(instance){
            instance.run(obj);
          }
        }else if(isPlaceable(obj)){
          const instance = obj.getScriptInstance(ScriptHook.PlaceableOnDeath);
          if(instance){
            instance.run(obj);
          }
        }else if(isDoor(obj)){
          const instance = obj.getScriptInstance(ScriptHook.DoorOnDeath);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGObstacle(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGEnemyOnDeath);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGEnemy(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGEnemyOnDeath);
          if(instance){
            instance.run(obj);
          }
        }else if(isMGPlayer(obj)){
          const instance = obj.getScriptInstance(ScriptHook.MGPlayerOnDeath);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnDisarm:
        if(isPlaceable(obj) || isDoor(obj)) disarmMinedObject(obj);
        else if(isTrigger(obj)) runTriggerOnDisarmScript(obj);
        obj.trapDetectedByIds.length = 0;
        obj.trapDetected = false;
      break;
      case SignalEventType.OnFailToOpen:
        if(isDoor(obj)){
          obj.failToOpen(this.getCaller());
        }else if(isPlaceable(obj)){
          // TSL containers have this script too.
          const instance = obj.getScriptInstance(ScriptHook.PlaceableOnFailToOpen);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnClicked:
        if(isDoor(obj)){
          const instance = obj.getScriptInstance(ScriptHook.DoorOnClick);
          if(instance){
            instance.run(obj);
          }
        }else if(isTrigger(obj)){
          const instance = obj.getScriptInstance(ScriptHook.TriggerOnClick);
          if(instance){
            instance.run(obj);
          }
        }
      break;
      case SignalEventType.OnObjectEnter:
        obj.lastEnteringObject = this.getCaller();
        if(isTrigger(obj)){
          const onEnter = obj.getScriptInstance(ScriptHook.TriggerOnEnter);
          if(onEnter){
            onEnter.enteringObject = this.getCaller();
            onEnter.run(obj);
          }
        }else if(isAreaEffect(obj)){
          const onEnter = obj.getScriptInstance(ScriptHook.AoEOnEnter);
          if(onEnter){
            onEnter.enteringObject = this.getCaller();
            onEnter.run(obj);
          }
        }
      break;
      case SignalEventType.OnObjectExit:
        obj.lastExitingObject = this.getCaller();
        if(isTrigger(obj)){
          const onExit = obj.getScriptInstance(ScriptHook.TriggerOnExit);
          if(onExit){
            onExit.exitingObject = this.getCaller();
            onExit.run(obj);
          }
        }else if(isAreaEffect(obj)){
          const onExit = obj.getScriptInstance(ScriptHook.AoEOnExit);
          if(onExit){
            onExit.exitingObject = this.getCaller();
            onExit.run(obj);
          }
        }
      break;
      case SignalEventType.OnTrapTriggered:
        if(isDoor(obj) || isPlaceable(obj)){
          runMineEvent(obj, this.getCaller(), this.ints);
        }else if(isTrigger(obj)){
          // Even a botched disarm doesn't set it off for someone mines spare.
          if(isSafeFromGroundMines(this.getCaller())){
            obj.trapTriggered = false;
            break;
          }
          setOffGroundMine(obj, this.getCaller());
        }
      break;
    }
  }

  export(){
    let struct = new GFFStruct( 0xABCD );

    struct.addField( new GFFField(GFFDataType.DWORD, 'CallerId') ).setValue( this.exportCallerId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Day') ).setValue(this.day);
    let eventData = struct.addField( new GFFField(GFFDataType.STRUCT, 'EventData') );
    if(this.event){
      let eStruct = this.event.save();
      eStruct.setType(0x4444);
      eventData.addChildStruct( eStruct );
    }else{
      const eStruct = new GFFStruct( 0x4444 );
      eStruct.addField( new GFFField(GFFDataType.WORD, 'EventType') ).setValue(this.eventType ?? 0);
      const intList = this.ints.length ? eStruct.addField( new GFFField(GFFDataType.LIST, 'IntList') ) : undefined;
      for(let i = 0; i < this.ints.length; i++){
        const entry = new GFFStruct( 0x69 );
        entry.addField( new GFFField(GFFDataType.INT, 'Parameter') ).setValue(this.ints[i] | 0);
        intList.addChildStruct(entry);
      }
      const objectList = this.objects.length ? eStruct.addField( new GFFField(GFFDataType.LIST, 'ObjectList') ) : undefined;
      for(let i = 0; i < this.objects.length; i++){
        const entry = new GFFStruct( 0x69 );
        entry.addField( new GFFField(GFFDataType.DWORD, 'Parameter') ).setValue(this.objects[i]?.id ?? GameEvent.INVALID_OBJECT_ID);
        objectList.addChildStruct(entry);
      }
      eventData.addChildStruct( eStruct );
    }
    struct.addField( new GFFField(GFFDataType.DWORD, 'EventId') ).setValue(this.type);
    struct.addField( new GFFField(GFFDataType.DWORD, 'ObjectId') ).setValue( this.signalModule ? 0 : this.exportObjectId() );
    struct.addField( new GFFField(GFFDataType.DWORD, 'Time') ).setValue(this.time);

    return struct;
  }

}

