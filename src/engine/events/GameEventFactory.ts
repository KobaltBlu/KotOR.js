import { GameEventType } from "@core/enums/events/GameEventType";
import { GFFStruct } from "@core/resource/GFFStruct";
import { EventApplyEffect } from "@engine/events/EventApplyEffect";
import { EventAquireItem } from "@engine/events/EventAquireItem";
import { EventAreaTransition } from "@engine/events/EventAreaTransition";
import { EventBroadcastAOO } from "@engine/events/EventBroadcastAOO";
import { EventBroadcastSafeProjectile } from "@engine/events/EventBroadcastSafeProjectile";
import { EventCloseObject } from "@engine/events/EventCloseObject";
import { EventControllerRumble } from "@engine/events/EventControllerRumble";
import { EventDecrementStackSize } from "@engine/events/EventDecrementStackSize";
import { EventDestroyObject } from "@engine/events/EventDestroyObject";
import { EventEnteredTrigger } from "@engine/events/EventEnteredTrigger";
import { EventFeedbackMessage } from "@engine/events/EventFeedbackMessage";
import { EventForcedAction } from "@engine/events/EventForcedAction";
import { EventItemOnHitSpellImpact } from "@engine/events/EventItemOnHitSpellImpact";
import { EventLeftTrigger } from "@engine/events/EventLeftTrigger";
import { EventLockObject } from "@engine/events/EventLockObject";
import { EventOnMeleeAttacked } from "@engine/events/EventOnMeleeAttacked";
import { EventOpenObject } from "@engine/events/EventOpenObject";
import { EventPlayAnimation } from "@engine/events/EventPlayAnimation";
import { EventRemoveEffect } from "@engine/events/EventRemoveEffect";
import { EventRemoveFromArea } from "@engine/events/EventRemoveFromArea";
import { EventSignalEvent } from "@engine/events/EventSignalEvent";
import { EventSpawnBodyBag } from "@engine/events/EventSpawnBodyBag";
import { EventSpellImpact } from "@engine/events/EventSpellImpact";
import { EventSummonCreature } from "@engine/events/EventSummonCreature";
import { EventTimedEvent } from "@engine/events/EventTimedEvent";
import { EventUnlockObject } from "@engine/events/EventUnlockObject";
import type { GameEvent } from "@engine/events/GameEvent";

/**
 * GameEventFactory class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GameEventFactory.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GameEventFactory {

  static EventTimedEvent: typeof EventTimedEvent = EventTimedEvent;
  static EventEnteredTrigger: typeof EventEnteredTrigger = EventEnteredTrigger;
  static EventLeftTrigger: typeof EventLeftTrigger = EventLeftTrigger;
  static EventRemoveFromArea: typeof EventRemoveFromArea = EventRemoveFromArea;
  static EventApplyEffect: typeof EventApplyEffect = EventApplyEffect;
  static EventCloseObject: typeof EventCloseObject = EventCloseObject;
  static EventOpenObject: typeof EventOpenObject = EventOpenObject;
  static EventSpellImpact: typeof EventSpellImpact = EventSpellImpact;
  static EventPlayAnimation: typeof EventPlayAnimation = EventPlayAnimation;
  static EventSignalEvent: typeof EventSignalEvent = EventSignalEvent;
  static EventDestroyObject: typeof EventDestroyObject = EventDestroyObject;
  static EventUnlockObject: typeof EventUnlockObject = EventUnlockObject;
  static EventLockObject: typeof EventLockObject = EventLockObject;
  static EventRemoveEffect: typeof EventRemoveEffect = EventRemoveEffect;
  static EventOnMeleeAttacked: typeof EventOnMeleeAttacked = EventOnMeleeAttacked;
  static EventDecrementStackSize: typeof EventDecrementStackSize = EventDecrementStackSize;
  static EventSpawnBodyBag: typeof EventSpawnBodyBag = EventSpawnBodyBag;
  static EventForcedAction: typeof EventForcedAction = EventForcedAction;
  static EventItemOnHitSpellImpact: typeof EventItemOnHitSpellImpact = EventItemOnHitSpellImpact;
  static EventBroadcastAOO: typeof EventBroadcastAOO = EventBroadcastAOO;
  static EventBroadcastSafeProjectile: typeof EventBroadcastSafeProjectile = EventBroadcastSafeProjectile;
  static EventFeedbackMessage: typeof EventFeedbackMessage = EventFeedbackMessage;
  // static EventAbilityEffectApplied: typeof EventAbilityEffectApplied = EventAbilityEffectApplied;
  static EventSummonCreature: typeof EventSummonCreature = EventSummonCreature;
  static EventAquireItem: typeof EventAquireItem = EventAquireItem;
  static EventAreaTransition: typeof EventAreaTransition = EventAreaTransition;
  static EventControllerRumble: typeof EventControllerRumble = EventControllerRumble;

  /**
   * Saves made by earlier versions stored every event as type 0. The type can still be told from
   * the event's data; events saved without any data can't be told apart and are dropped.
   */
  static TypeFromEventData( eventData?: GFFStruct ): GameEventType {
    if(!eventData){ return 0 as GameEventType; }
    if(eventData.hasField('InstructionPtr')) return GameEventType.EventTimedEvent;
    if(eventData.hasField('ImpactScript')) return GameEventType.EventSpellImpact;
    if(eventData.hasField('FlightMs')) return GameEventType.EventBroadcastSafeProjectile;
    if(eventData.hasField('BodyBagId')) return GameEventType.EventSpawnBodyBag;
    if(eventData.hasField('SummonId')) return GameEventType.EventSummonCreature;
    if(eventData.hasField('EventType')) return GameEventType.EventSignalEvent;
    if(eventData.hasField('ExpireDay')) return GameEventType.EventApplyEffect;
    return 0 as GameEventType;
  }

  static EventFromStruct( struct: GFFStruct ): GameEvent {
    if(!struct){ return undefined as any; }
    let event: GameEvent = undefined as any;

    let eType: GameEventType = struct.getFieldByLabel('EventId').getValue();
    let eObjectId = struct.getFieldByLabel('ObjectId').getValue();
    let eCallerId = struct.getFieldByLabel('CallerId').getValue();
    let eDay = struct.getFieldByLabel('Day').getValue();
    let eTime = struct.getFieldByLabel('Time').getValue();

    let eventDataField = struct.getFieldByLabel('EventData');
    let eventData: GFFStruct = undefined as any;
    if(eventDataField){
      eventData = eventDataField.getChildStructs()[0];
    }

    if(!eType){
      eType = GameEventFactory.TypeFromEventData(eventData);
    }

    //Initialize the event object based on the type
    switch(eType){
      case GameEventType.EventTimedEvent: //TimedEvent
        event = new EventTimedEvent();
      break;
      case GameEventType.EventEnteredTrigger: //EventEnteredTrigger
        event = new EventEnteredTrigger();
      break;
      case GameEventType.EventLeftTrigger: //EventLeftTrigger
        event = new EventLeftTrigger();
      break;
      case GameEventType.EventRemoveFromArea: //EventRemoveFromArea
        event = new EventRemoveFromArea();
      break;
      case GameEventType.EventApplyEffect: //EventApplyEffect
        event = new EventApplyEffect();
      break;
      case GameEventType.EventCloseObject: //EventCloseObject
        event = new EventCloseObject();
      break;
      case GameEventType.EventOpenObject: //EventOpenObject
        event = new EventOpenObject();
      break;
      case GameEventType.EventSpellImpact: //EventSpellImpact
        event = new EventSpellImpact();
      break;
      case GameEventType.EventPlayAnimation: //EventPlayAnimation
        event = new EventPlayAnimation();
      break;
      case GameEventType.EventSignalEvent: //EventSignalEvent
        event = new EventSignalEvent();
      break;
      case GameEventType.EventDestroyObject: //EventDestroyObject
        event = new EventDestroyObject();
      break;
      case GameEventType.EventUnlockObject: //EventUnlockObject
        event = new EventUnlockObject();
      break;
      case GameEventType.EventLockObject: //EventLockObject
        event = new EventLockObject();
      break;
      case GameEventType.EventRemoveEffect: //EventRemoveEffect
        event = new EventRemoveEffect();
      break;
      case GameEventType.EventOnMeleeAttacked: //EventOnMeleeAttacked
        event = new EventOnMeleeAttacked();
      break;
      case GameEventType.EventDecrementStackSize: //EventDecrementStackSize
        event = new EventDecrementStackSize();
      break;
      case GameEventType.EventSpawnBodyBag: //EventSpawnBodyBag
        event = new EventSpawnBodyBag();
      break;
      case GameEventType.EventForcedAction: //EventForcedAction
        // Both games throw these away on loading.
      break;
      case GameEventType.EventItemOnHitSpellImpact: //EventItemOnHitSpellImpact
        event = new EventItemOnHitSpellImpact();
      break;
      case GameEventType.EventBroadcastAOO: //EventBroadcastAOO
        event = new EventBroadcastAOO();
      break;
      case GameEventType.EventBroadcastSafeProjectile: //EventBroadcastSafeProjectile
        event = new EventBroadcastSafeProjectile();
      break;
      case GameEventType.EventFeedbackMessage: //EventFeedbackMessage
        event = new EventFeedbackMessage();
      break;
      case GameEventType.EventAbilityEffectApplied: //EventAbilityEffectApplied
        // event = new EventAbilityEffectApplied;
      break;
      case GameEventType.EventSummonCreature: //EventSummonCreature
        event = new EventSummonCreature();
      break;
      case GameEventType.EventAquireItem: //EventAquireItem
        event = new EventAquireItem();
      break;
      case GameEventType.EventAreaTransition: //EventAreaTransition
        event = new EventAreaTransition();
      break;
      case GameEventType.EventControllerRumble: //EventControllerRumble
        event = new EventControllerRumble();
      break;
      default:
        event = undefined as any;
      break;
    }

    if(event){
      event.setDay(eDay);
      event.setTime(eTime);
      event.setCallerId(eCallerId);
      event.setObjectId(eObjectId);

      if(eventData){
        event.eventDataFromStruct(eventData);
      }
    }

    return event;
  }

}