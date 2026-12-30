import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { isItem } from "@engine/module/guards/isItem";
import { itemFile } from "@engine/multiplayer/shared/sharedTopics";
import { isWalkPose } from "@engine/multiplayer/world/walkPose";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { heldItems } from "@engine/multiplayer/world/heldItems";
import { emptyObjectState, MinePose, ReplicaFlag, ReplicaKind } from "@engine/multiplayer/world/ObjectState";
import type { ObjectState } from "@engine/multiplayer/world/ObjectState";
import type { WorldSource } from "@engine/multiplayer/world/WorldView";

interface ClipHistory {
  playing?: object;
  clip: string;
  serial: number;
  overlayPlaying?: object;
  overlay: string;
  overlaySerial: number;
}

type Saveable = GameObject & { save(): { getExportBuffer(): Uint8Array } };

/** Reads the parts of the running game that guests are shown. */
export class WorldCapture implements WorldSource {
  readonly states = new Map<number, ObjectState>();
  #objects = new Map<number, GameObject>();
  #clips = new WeakMap<object, ClipHistory>();

  capture(area: Area, party: readonly Creature[]): void {
    this.states.clear();
    this.#objects.clear();
    for(const creature of party) if(creature) this.#creature(creature);
    for(const creature of area.creatures) if(creature) this.#creature(creature);
    for(const door of area.doors) if(door) this.#add(door, ReplicaKind.Door, door.alsoOpenState);
    for(const placeable of area.placeables){
      const state = placeable && this.#add(placeable, ReplicaKind.Placeable, placeable.animStateInfo.currentAnimState);
      if(state && placeable.useable) state.flags |= ReplicaFlag.Useable;
    }
    for(const trigger of area.triggers){
      if(trigger?.type !== ModuleTriggerType.TRAP || !trigger.id) continue;
      this.#add(trigger, ReplicaKind.Mine, !trigger.spent ? MinePose.Set : trigger.trapTriggered ? MinePose.Blown : MinePose.Disarmed);
    }
    for(const item of area.items) if(item?.id && item.placedInWorld) this.#add(item, ReplicaKind.Item, 0);
  }

  template(id: number): Uint8Array | undefined {
    const object = this.#objects.get(id);
    return isItem(object) ? itemFile(object) : (object as Saveable | undefined)?.save().getExportBuffer();
  }

  #add(object: GameObject & { locked?: boolean }, kind: ReplicaKind, pose: number): ObjectState | undefined {
    if(object.destroyed) return undefined;
    const state = emptyObjectState(kind);
    state.x = object.position.x;
    state.y = object.position.y;
    state.z = object.position.z;
    state.facing = object.rotation.z;
    state.hp = object.getHP() | 0;
    state.pose = pose | 0;
    if(object.locked) state.flags |= ReplicaFlag.Locked;
    if(object.plot) state.flags |= ReplicaFlag.Plot;
    if(object.trapFlag) state.flags |= ReplicaFlag.Trapped;
    if(object.trapDetected) state.flags |= ReplicaFlag.TrapKnown;
    if(object.trapFlagged) state.flags |= ReplicaFlag.TrapMarked;
    if(object.enableRendering === false) state.flags |= ReplicaFlag.Unseen;
    this.states.set(object.id, state);
    this.#objects.set(object.id, object);
    return state;
  }

  #creature(creature: Creature): void {
    const state = this.#add(creature, ReplicaKind.Creature, creature.animationState.index);
    if(!state) return;
    state.maxHp = creature.getMaxHP() | 0;
    state.fp = creature.getFP() | 0;
    state.maxFp = creature.getMaxFP() | 0;
    if(creature.combatData?.combatState) state.flags |= ReplicaFlag.Combat;
    if(creature.isDead()) state.flags |= ReplicaFlag.Dead;
    if(creature.stealthMode) state.flags |= ReplicaFlag.Stealth;
    if(creature.min1HP) state.flags |= ReplicaFlag.Protected;
    if(creature.isDebilitated()) state.flags |= ReplicaFlag.Helpless;
    if(creature.willDestroy) state.flags |= ReplicaFlag.Destroying;
    if(heldItems(creature).some((item) => item.poweredDesired)) state.flags |= ReplicaFlag.Powered;
    if(creature.headLockedInDialog) state.flags |= ReplicaFlag.HeadLocked;
    state.appearance = (creature.pm_IsDisguised ? creature.pm_Appearance : creature.appearance) & 0xffff;
    state.faction = (creature.faction?.id ?? creature.factionId) >>> 0;
    state.target = creature.combatRound?.attackTarget?.id ?? 0;

    let history = this.#clips.get(creature);
    if(!history) this.#clips.set(creature, history = { clip: '', serial: 0, overlay: '', overlaySerial: 0 });
    const clip = creature.animationState.animation?.name?.toLowerCase() ?? '';
    // Each one-off clip gets a state object of its own, so the same swing twice still counts as two.
    if(history.playing !== creature.animationState || history.clip !== clip){
      history.playing = creature.animationState;
      history.clip = clip;
      history.serial = (history.serial + 1) & 0xffff;
    }
    const overlay = creature.overlayAnimationState?.animationName ?? '';
    if(history.overlayPlaying !== creature.overlayAnimationState || history.overlay !== overlay){
      history.overlayPlaying = creature.overlayAnimationState;
      history.overlay = overlay;
      history.overlaySerial = (history.overlaySerial + 1) & 0xffff;
    }
    state.clip = clip;
    state.clipSerial = history.serial;
    state.clipSpeed = (isWalkPose(state.pose) ? creature.animSpeed : creature.animationState.speed) || 1;
    state.overlay = overlay;
    state.overlaySerial = history.overlaySerial;
  }
}
