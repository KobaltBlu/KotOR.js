import { GFFObject } from "@core/resource/GFFObject";
import { createPlayerCamRelativeState } from "@engine/controls/playerCamRelativeControl";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isItem } from "@engine/module/guards/isItem";
import { layItemOnGround } from "@engine/module/groundItem";
import type { Item } from "@engine/module/Item";
import type { Placeable } from "@engine/module/Placeable";
import type { Trigger } from "@engine/module/Trigger";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { isGuestHero, ownHero } from "@engine/multiplayer/hero/storyParty";
import { heldItems } from "@engine/multiplayer/world/heldItems";
import { emptyObjectState, MinePose, ReplicaFlag, ReplicaKind } from "@engine/multiplayer/world/ObjectState";
import type { ObjectState } from "@engine/multiplayer/world/ObjectState";
import { hasField, readFields } from "@engine/multiplayer/world/objectStateDelta";
import { DISPLAY_DELAY, ReplicaMotion } from "@engine/multiplayer/world/ReplicaMotion";
import { readWorldRecords } from "@engine/multiplayer/world/WorldRecordWriter";
import { isWalkPose } from "@engine/multiplayer/world/walkPose";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { GameState } from "@engine/runtime/GameState";
import type { Vector3 } from "@math";

/** Seconds the guest's own movement wins over the host's updates after the keys are let go. */
const OWN_MOVE_GRACE = 0.4;
/** A placeable this near to where the host has it, or turned this nearly the same way, is left be. */
const PLACE_TOLERANCE = 0.02;
const TURN_TOLERANCE = 0.0005;
/** Metres a creature moves before its room is looked up again. */
const ROOM_CHECK_STEP = 0.5;

interface Replica {
  kind: ReplicaKind;
  state: ObjectState;
  motion: ReplicaMotion;
  /** Told everything about it at least once; until then changes are not animated. */
  known: boolean;
  /** A clip the host started that this machine has not shown yet. */
  clipPending: boolean;
}

/** On a guest: makes the loaded area match what the host sends. */
export class WorldApplier {
  ownCreatureId = 0;
  #replicas = new Map<number, Replica>();
  /** Host's clock minus ours, from the message that arrived soonest after it was sent. */
  #clockOffset = -Infinity;
  #ownMovedAt = -Infinity;
  /** The clip of whoever the guest's hero stands in for has not been shown on the hero yet. */
  #standInPending = false;
  #standsIn = false;
  /** Where each creature was when its room was last looked up. */
  #roomCheckedAt = new Map<number, Vector3>();

  constructor(private now: () => number = () => performance.now() / 1000){}

  receive(time: number, records: Uint8Array): void {
    this.#clockOffset = Math.max(this.#clockOffset, time - this.now());
    readWorldRecords(records, {
      update: (id, kind, reader) => {
        const replica = this.#replica(id, kind);
        const mask = readFields(reader, replica.state);
        this.#apply(id, replica, mask, time);
      },
      create: (id, kind, template) => this.#create(id, kind, template),
      remove: (id) => {
        this.#replicas.delete(id);
        this.#roomCheckedAt.delete(id);
        const object = GameState.GameObjectManager.GetClientObjectById(id);
        if(!object || object.destroyed) return;
        if(isItem(object)){
          // By now its number may belong to one in someone's bag.
          if(!object.placedInWorld) return;
          object.area?.detachObject(object);
        }
        object.destroy();
      },
    });
  }

  #replica(id: number, kind: ReplicaKind): Replica {
    let replica = this.#replicas.get(id);
    if(!replica){
      replica = { kind, state: emptyObjectState(kind), motion: new ReplicaMotion(), known: false, clipPending: false };
      this.#replicas.set(id, replica);
    }
    return replica;
  }

  #apply(id: number, replica: Replica, mask: number, time: number): void {
    const { state } = replica;
    if(hasField(mask, 'x') || hasField(mask, 'y') || hasField(mask, 'z') || hasField(mask, 'facing')){
      replica.motion.push({ time, x: state.x, y: state.y, z: state.z, facing: state.facing });
    }
    if(hasField(mask, 'clip') || hasField(mask, 'clipSerial') || hasField(mask, 'pose')) {
      replica.clipPending = true;
      if(id === GameState.PartyManager.Player?.id) this.#standInPending = true;
    }
    const object = GameState.GameObjectManager.GetClientObjectById(id);
    if(object){
      if(replica.kind === ReplicaKind.Creature) this.#creature(object as Creature, replica, mask);
      else if(replica.kind === ReplicaKind.Door) this.#door(object as Door, replica, mask);
      else if(replica.kind === ReplicaKind.Placeable) this.#placeable(object as Placeable, state, mask);
      else if(replica.kind === ReplicaKind.Mine) this.#mine(object as Trigger, state, mask);
      else this.#item(object as Item, state);
      if(hasField(mask, 'flags')) this.#flags(object, state.flags);
    }
    replica.known = true;
  }

  #flags(object: GameObject, flags: number): void {
    object.plot = !!(flags & ReplicaFlag.Plot);
    object.trapFlag = !!(flags & ReplicaFlag.Trapped);
    object.trapDetected = !!(flags & ReplicaFlag.TrapKnown);
    object.trapFlagged = !!(flags & ReplicaFlag.TrapMarked);
    object.enableRendering = !(flags & ReplicaFlag.Unseen);
  }

  #appearance(creature: Creature, appearance: number): void {
    if(creature.pm_IsDisguised){
      creature.pm_Appearance = appearance;
    }else if(creature.appearance !== appearance && GameState.AppearanceManager.GetCreatureAppearanceById(appearance)){
      creature.setAppearance(appearance);
      void creature.loadModel();
    }
  }

  #creature(creature: Creature, { state }: Replica, mask: number): void {
    if(hasField(mask, 'appearance')) this.#appearance(creature, state.appearance);
    this.#matchVitals(creature, state);
    if(hasField(mask, 'flags')){
      creature.combatData.combatState = !!(state.flags & ReplicaFlag.Combat);
      creature.setStealthMode(!!(state.flags & ReplicaFlag.Stealth));
      creature.headLockedInDialog = !!(state.flags & ReplicaFlag.HeadLocked);
      if(creature.headLockedInDialog) creature.lookAt(undefined);
      creature.heldByHost = !!(state.flags & ReplicaFlag.Helpless);
      // Any running start is lost.
      if(creature.heldByHost) creature.playerControl = createPlayerCamRelativeState();
    }
    if(hasField(mask, 'faction') && creature.faction?.id !== state.faction){
      const { FactionManager } = GameState;
      const faction = FactionManager.factions.get(state.faction);
      if(faction){
        FactionManager.RemoveCreatureFromFaction(creature);
        creature.factionId = state.faction;
        creature.faction = faction;
        FactionManager.AddCreatureToFaction(creature);
      }
    }
    if(hasField(mask, 'target')){
      const target = GameState.GameObjectManager.GetClientObjectById(state.target);
      if(creature.combatRound) creature.combatRound.attackTarget = target;
    }
    if(hasField(mask, 'target') || hasField(mask, 'flags')) this.#combatTarget(creature, state);
    if(hasField(mask, 'overlay') || hasField(mask, 'overlaySerial')){
      if(!state.overlay){
        creature.stopOverlayAnimation();
      }else{
        creature.overlayAnimationState = {
          animationIndex: -1,
          animationName: state.overlay,
          animation: OdysseyModelAnimation.GetAnimation2DA(state.overlay),
          started: false,
          speed: 1,
          stopFlag: 0x80,
        };
      }
    }
  }

  /** The combat camera follows this target. Between rounds the host has none, and the last one stays. */
  #combatTarget(creature: Creature, state: ObjectState): void {
    if(!GameState.PartyManager.party.includes(creature)) return;
    const target = GameState.GameObjectManager.GetClientObjectById(state.target);
    if(!target && state.flags & ReplicaFlag.Combat) return;
    creature.combatData.lastAttackTarget = target;
    creature.combatData.lastAttemptedAttackTarget = target;
  }

  #door(door: Door, replica: Replica, mask: number): void {
    const { state } = replica;
    if(hasField(mask, 'hp')) door.setHP(state.hp);
    if(hasField(mask, 'flags')) door.setLocked(!!(state.flags & ReplicaFlag.Locked));
    if(!hasField(mask, 'pose') && replica.known) return;
    // The first update only confirms the snapshot; a door already in this state is left be.
    if(door.alsoOpenState !== state.pose) door.setOpenState(state.pose, replica.known);
  }

  #placeable(placeable: Placeable, state: ObjectState, mask: number): void {
    const { position, rotation } = placeable;
    if(Math.hypot(position.x - state.x, position.y - state.y, position.z - state.z) > PLACE_TOLERANCE) placeable.setPosition(state.x, state.y, state.z);
    if(1 - Math.cos(rotation.z - state.facing) > TURN_TOLERANCE) placeable.setFacing(state.facing, true);
    if(hasField(mask, 'hp')) placeable.setHP(state.hp);
    if(hasField(mask, 'flags')){
      placeable.setLocked(!!(state.flags & ReplicaFlag.Locked));
      placeable.useable = !!(state.flags & ReplicaFlag.Useable);
    }
    if(hasField(mask, 'pose') && placeable.animStateInfo.currentAnimState !== state.pose){
      placeable.setAnimationState(state.pose);
    }
  }

  #mine(mine: Trigger, state: ObjectState, mask: number): void {
    if(!hasField(mask, 'pose')) return;
    if(state.pose === MinePose.Blown) mine.detonate();
    else if(state.pose === MinePose.Disarmed) mine.shutDown();
  }

  #item(item: Item, { x, y, z, facing }: ObjectState): void {
    // Its number may already belong to one in someone's bag.
    if(!item.placedInWorld) return;
    item.position.set(x, y, z);
    // Its model turns it by these once it has loaded.
    item.xOrientation = -Math.sin(facing);
    item.yOrientation = Math.cos(facing);
    item.rotation.z = facing;
  }

  #create(id: number, kind: ReplicaKind, template: Uint8Array): void {
    this.#replica(id, kind);
    const area = GameState.module?.area;
    // It may have been made while the snapshot was being taken.
    if(!area || GameState.GameObjectManager.GetClientObjectById(id)) return;
    const { Creature, Door, Placeable, Trigger, Item } = GameState.Module.Area;
    const gff = new GFFObject(template);
    if(kind === ReplicaKind.Mine){
      const mine = new Trigger(gff);
      mine.id = id;
      mine.load();
      area.attachObject(mine);
      return;
    }
    if(kind === ReplicaKind.Item){
      const item = new Item(gff);
      item.id = id;
      item.load();
      void layItemOnGround(item, area);
      return;
    }
    const object: Creature | Door | Placeable =
      kind === ReplicaKind.Creature ? new Creature(gff) : kind === ReplicaKind.Door ? new Door(gff) : new Placeable(gff);
    object.id = id;
    object.load();
    if(object instanceof Placeable) object.rotation.set(0, 0, object.getBearing());
    area.attachObject(object);
    const group = kind === ReplicaKind.Creature ? GameState.group.creatures
      : kind === ReplicaKind.Door ? GameState.group.doors : GameState.group.placeables;
    void object.loadModel().then(() => {
      if(object.destroyed) return;
      if(object.model){
        object.model.userData.gameObject = object;
        object.model.name = object.getTag();
      }
      group.add(object.container);
      object.getCurrentRoom();
      object.onSpawn();
    });
  }

  /**
   * In a conversation this player sees their own hero in the place of the host's
   * character: standing there and moving the same way. In a private one everyone is themselves.
   */
  #standIn(hero: Creature): boolean {
    const player = GameState.PartyManager.Player;
    const actor = GameState.Mode === EngineMode.DIALOG && !GameState.CutsceneManager.privateOwner && player && player !== hero ? this.#replicas.get(player.id) : undefined;
    if(!actor){
      const own = this.#replicas.get(hero.id);
      if(this.#standsIn && own) own.clipPending = true;
      this.#standsIn = false;
      return false;
    }
    if(!this.#standsIn) this.#standInPending = true;
    this.#standsIn = true;
    const place = actor.motion.at(this.now() + this.#clockOffset - DISPLAY_DELAY);
    if(place) this.#place(hero, place);
    this.#matchPace(hero, actor.state);
    if(this.#standInPending || this.#fellOutOfStep(hero, actor.state)){
      this.#standInPending = false;
      const { clipPending } = actor;
      this.#showClip(hero, actor);
      actor.clipPending = clipPending;
    }
    return true;
  }

  /** Returns the guest's hero to their own place after a scene, even if the game stays paused. */
  leaveScene(): void {
    if(!this.#standsIn || GameState.Mode === EngineMode.DIALOG) return;
    const hero = ownHero();
    if(hero) this.drive(hero, 0);
  }

  /** Their maximum comes with their levels and gear. */
  #isInParty(creature: Creature): boolean {
    return GameState.PartyManager.party.includes(creature) || isGuestHero(creature);
  }

  /** Levels and gear change the maximum these are counted from, and may arrive later than they do. */
  #matchVitals(creature: Creature, { hp, maxHp, fp, flags }: ObjectState): void {
    if(maxHp > 0 && !this.#isInParty(creature)) creature.hitPoints += maxHp - creature.getMaxHP();
    creature.min1HP = !!(flags & ReplicaFlag.Protected);
    if((creature.getHP() | 0) !== hp) creature.setHP(hp);
    if((creature.getFP() | 0) !== fp) creature.setFP(fp);
  }

  /** Checked every frame, because a weapon's model may load after the host said whether it is on. */
  #matchPower(creature: Creature, { flags }: ObjectState): void {
    const isOn = !!(flags & ReplicaFlag.Powered);
    if(heldItems(creature).some((item) => item.poweredDesired !== isOn)) creature.weaponPowered(isOn);
  }

  /** Nothing here walks by itself, so the steps would not be played without the host's pace. */
  #matchPace(creature: Creature, { pose, clipSpeed }: ObjectState): void {
    creature.animSpeed = isWalkPose(pose) ? clipSpeed : 1;
  }

  /** The driver for every creature on a guest. */
  drive(creature: Creature, _delta: number): boolean {
    const replica = this.#replicas.get(creature.id);
    if(replica?.known){
      this.#matchVitals(creature, replica.state);
      this.#matchPower(creature, replica.state);
    }
    if(isGuestHero(creature) && creature === ownHero() && this.#standIn(creature)) return true;
    const now = this.now();
    if(creature.id === this.ownCreatureId){
      const control = creature.playerControl;
      if(control?.active || Math.hypot(control?.velX ?? 0, control?.velY ?? 0) > 0) this.#ownMovedAt = now;
      if(now - this.#ownMovedAt < OWN_MOVE_GRACE) return false;
    }
    if(!replica) return true;
    const place = replica.motion.at(now + this.#clockOffset - DISPLAY_DELAY);
    if(place) this.#place(creature, place);
    this.#matchPace(creature, replica.state);
    if(replica.clipPending || this.#fellOutOfStep(creature, replica.state)) this.#showClip(creature, replica);
    return true;
  }

  /** Puts the guest's own character where the host says it is. */
  correct(x: number, y: number, z: number, facing: number): void {
    const creature = GameState.GameObjectManager.GetClientObjectById(this.ownCreatureId) as Creature | undefined;
    if(creature) this.#place(creature, { x, y, z, facing });
  }

  #place(creature: Creature, place: { x: number; y: number; z: number; facing: number }): void {
    const { position } = creature;
    const moved = position.x !== place.x || position.y !== place.y || position.z !== place.z;
    if(moved){
      position.set(place.x, place.y, place.z);
      this.#findRoom(creature);
    }
    if(creature.rotation.z !== place.facing) creature.setFacing(place.facing, true);
  }

  /** Nothing walks here, so nothing notices a creature going from one room into the next. */
  #findRoom(creature: Creature): void {
    const { position } = creature;
    const checked = this.#roomCheckedAt.get(creature.id);
    if(checked && creature.room && checked.distanceToSquared(position) < ROOM_CHECK_STEP ** 2) return;
    if(checked) checked.copy(position);
    else this.#roomCheckedAt.set(creature.id, position.clone());
    const { z } = position;
    creature.getCurrentRoom();
    position.z = z;
    creature.updateModelVisibility();
  }

  /** The engine drops to a resting pose by itself when it thinks a walk is over. */
  #fellOutOfStep(creature: Creature, state: ObjectState): boolean {
    const wanted = state.clip && OdysseyModelAnimation.GetAnimation2DA(state.clip);
    return !!wanted && !!wanted.looping && creature.animationState.animation?.name?.toLowerCase() !== state.clip;
  }

  #showClip(creature: Creature, replica: Replica): void {
    replica.clipPending = false;
    const { state } = replica;
    const animation: GameObjectAnimation = OdysseyModelAnimation.GetAnimation2DA(state.clip);
    if(!animation?.name) return;
    const previous = creature.animationState.animation;
    creature.animationState = { index: state.pose, animation, started: false, speed: isWalkPose(state.pose) ? 1 : state.clipSpeed };
    creature.syncAnimationFlagSideEffects(animation, state.pose, previous);
  }

  /** What the host last said about stealth. */
  isHidden(id: number): boolean {
    return !!((this.#replicas.get(id)?.state.flags ?? 0) & ReplicaFlag.Stealth);
  }

  has(object: GameObject): boolean {
    return this.#replicas.has(object.id);
  }
}

type GameObjectAnimation = ReturnType<typeof OdysseyModelAnimation.GetAnimation2DA>;
