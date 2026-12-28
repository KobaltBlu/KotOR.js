import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { PLAYER_WEAPON_LIGHT_PRIORITY, WEAPON_LIGHT_PRIORITY } from "@engine/render/odysseyLighting";
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { WeaponType } from '@core/enums/combat/WeaponType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFObject } from '@core/resource/GFFObject';
import { ExcitedDurationRow } from '@engine/combat/combatEngagement';
import { CombatInformation } from '@engine/combat/CombatInformation';
import { checkForfeitOnEquip } from '@engine/combat/battleCircle';
import {
  LOWEST_ATTACK_BONUS,
  getMeleeWeaponScore,
  getRangedWeaponScore,
  getWeaponHand,
  isLightEnoughForOffHand,
  isMeleeWeapon,
  isRangedWeapon,
  withTrialWeapon,
} from '@engine/combat/weaponChoice';
import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { describeAttackEffects, describeDamageEffects } from '@engine/combat/combatInformationLists';
import { getForceResistanceBonus } from '@engine/effects/effectBonuses';
import { Item } from '@engine/module/Item';
import { canCreatureEquipItem } from '@engine/menu/actionMenuUsable';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { applyClothedAppearance } from '@engine/module/creature/clothedAppearance';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

/** baseitems ItemType of a stealth field generator. */
const STEALTH_UNIT_ITEM_TYPE = 0x2c;

/** appearance.2da row of the hooded Handmaiden. */
const HANDMAIDEN_APPEARANCE = 454;

/** Slots an order can empty. */
const UNEQUIP_SLOTS = ([
  'HEAD', 'ARMOR', 'ARMS', 'IMPLANT', 'LEFTARMBAND', 'RIGHTARMBAND', 'LEFTHAND', 'BELT',
  'RIGHTHAND', 'RIGHTHAND2', 'LEFTHAND2', 'CLAW1', 'CLAW2', 'CLAW3', 'HIDE',
] as const).map((name) => [name, ModuleCreatureArmorSlot[name]] as const);

/** Models of weapons on their way into a hand. */
const handModelLoads = new WeakMap<Item, Promise<unknown>>();

function isTwoHandedMelee(item: Item | undefined): boolean {
  return item?.baseItem?.weaponWield === WeaponWield.TWO_HANDED_SWORD;
}

export class CreatureEquipmentService {
  constructor(
    private readonly host: Creature,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * Everything the creature could hold: what is in `inHand`, then what it
   * carries. The party's shared items are kept in order of type and name.
   */
  private collectWeaponCandidates(inHand: Array<Item | undefined>): Item[] {
    const candidates: Item[] = [];
    for(const item of [...inHand, ...(this.host.getInventory() || [])]){
      if(item && !candidates.includes(item)) candidates.push(item);
    }
    if(this.host.isPartyMember?.()){
      candidates.sort((a, b) => (a.baseItemId - b.baseItemId) || a.getName().localeCompare(b.getName()));
    }
    return candidates;
  }

  /**
   * The melee weapon that does the most damage to `target`, judged with its
   * bonuses on and against the target's protections. Of equal ones the last
   * counts. While the other hand holds something, the main hand can't change.
   */
  findMostDamagingMelee(target?: GameObject, offHand = false): { item: Item, slot: number } | undefined {
    const { RIGHTHAND, LEFTHAND } = this.host.equipment;
    let slot: number = offHand ? ModuleCreatureArmorSlot.LEFTHAND : ModuleCreatureArmorSlot.RIGHTHAND;
    let held = offHand ? LEFTHAND : RIGHTHAND;
    let otherHand = offHand ? RIGHTHAND : LEFTHAND;
    if(isRangedWeapon(held)){
      held = undefined;
      if(!offHand) otherHand = undefined;
    }
    if(offHand && !held && isTwoHandedMelee(RIGHTHAND)){
      slot = ModuleCreatureArmorSlot.RIGHTHAND;
      held = RIGHTHAND;
      otherHand = undefined;
    }
    const main = slot === ModuleCreatureArmorSlot.LEFTHAND ? otherHand : undefined;
    const off = slot === ModuleCreatureArmorSlot.LEFTHAND ? undefined : otherHand;
    const emptied = [slot];
    if(!main) emptied.push(ModuleCreatureArmorSlot.RIGHTHAND);
    if(!off) emptied.push(ModuleCreatureArmorSlot.LEFTHAND);

    let best: { item: Item, slot: number } | undefined;
    let bestScore = 0;
    for(const item of this.collectWeaponCandidates([RIGHTHAND, LEFTHAND].filter((worn) => worn !== main && worn !== off))){
      if(!isMeleeWeapon(item)) continue;
      const hand = getWeaponHand(item, slot, main, off);
      if(!hand || !canCreatureEquipItem(this.host, item)) continue;
      if(offHand && !isLightEnoughForOffHand(this.host, item)) continue;
      const score = withTrialWeapon(this.host, item, hand, emptied, () =>
        getMeleeWeaponScore(this.host, item, hand === ModuleCreatureArmorSlot.LEFTHAND, target));
      if(score >= bestScore){
        best = { item, slot: hand };
        bestScore = score;
      }
    }
    return best;
  }

  /**
   * The ranged weapon with the best chance to hit `target`; the one in hand is
   * kept unless another is better.
   */
  findMostDamagingRanged(target?: GameObject): Item | undefined {
    const { RIGHTHAND, LEFTHAND } = this.host.equipment;
    let best: Item | undefined;
    let bestScore = LOWEST_ATTACK_BONUS;
    if(RIGHTHAND && isRangedWeapon(RIGHTHAND)){
      best = RIGHTHAND;
      bestScore = getRangedWeaponScore(this.host, RIGHTHAND, target);
    }
    // A weapon in the main hand is put away for this along with the off-hand one.
    const off = RIGHTHAND ? undefined : LEFTHAND;
    const emptied = [ModuleCreatureArmorSlot.RIGHTHAND, ModuleCreatureArmorSlot.LEFTHAND];
    for(const item of this.collectWeaponCandidates(RIGHTHAND ? [RIGHTHAND, LEFTHAND] : [])){
      if(!isRangedWeapon(item)) continue;
      const hand = getWeaponHand(item, ModuleCreatureArmorSlot.RIGHTHAND, undefined, off);
      if(!hand || !canCreatureEquipItem(this.host, item)) continue;
      const score = withTrialWeapon(this.host, item, hand, emptied, () =>
        getRangedWeaponScore(this.host, item, target));
      if(score > bestScore){
        best = item;
        bestScore = score;
      }
    }
    return best;
  }

  /**
   * Order the creature to draw its most damaging melee weapon. Ranged weapons
   * are put away at once, even with no melee weapon to replace them.
   */
  equipMostDamagingMelee(target?: GameObject, offHand = false){
    const choice = this.findMostDamagingMelee(target, offHand);
    const slot = offHand ? ModuleCreatureArmorSlot.LEFTHAND : ModuleCreatureArmorSlot.RIGHTHAND;
    if(isRangedWeapon(this.GetItemInSlot(slot) || undefined)){
      this.host.unequipSlot(slot);
      if(!offHand) this.host.unequipSlot(ModuleCreatureArmorSlot.LEFTHAND);
    }
    if(!choice || this.GetItemInSlot(choice.slot) === choice.item) return;
    this.orderEquip(choice.item, choice.slot);
  }

  /**
   * Order the creature to draw its best ranged weapon, putting an off-hand
   * weapon away.
   * @returns false when it has none better than the one it holds
   */
  equipMostDamagingRanged(target?: GameObject): boolean {
    const choice = this.findMostDamagingRanged(target);
    const held = this.host.equipment.RIGHTHAND;
    if(held && this.host.equipment.LEFTHAND) this.host.unequipSlot(ModuleCreatureArmorSlot.LEFTHAND);
    if(!choice || choice === held) return false;
    this.orderEquip(choice, ModuleCreatureArmorSlot.RIGHTHAND);
    return true;
  }

  private orderEquip(item: Item, slot: number){
    // In combat the change takes its turn in the round.
    if(this.host.combatData?.combatState && this.host.combatRound){
      this.host.combatRound.addEquipAction(item, slot, false);
      return;
    }
    const action = new GameState.ActionFactory.ActionEquipItem();
    action.setParameter(0, ActionParameterType.DWORD, item);
    action.setParameter(1, ActionParameterType.INT, slot);
    action.setParameter(2, ActionParameterType.INT, 0);
    this.host.actionQueue.addFront(action);
  }

  /**
   * Take an item off as an order does. When it leaves the main hand, a weapon
   * in the off hand moves over to take its place.
   */
  unequipItem(item: Item): boolean {
    for(const [name, slot] of UNEQUIP_SLOTS){
      if(this.host.equipment[name] !== item) continue;
      this.host.unequipSlot(slot);
      const offName = name === 'RIGHTHAND' ? 'LEFTHAND' : (name === 'RIGHTHAND2' ? 'LEFTHAND2' : undefined);
      const off = offName ? this.host.equipment[offName] : undefined;
      if(offName && off?.baseItem?.weaponType){
        // Straight from hand to hand, without passing through the inventory.
        off.removingFromPossessor = true;
        try{
          this.host.unequipSlot(ModuleCreatureArmorSlot[offName]);
        }finally{
          off.removingFromPossessor = false;
        }
        void this.host.equipItem(slot, off);
      }
      return true;
    }
    return false;
  }

  updateItems(delta = 0){

    // Weapon meshes are updated via updateWeaponModels() after body animation so
    // saber trails see fresh bone matrices and are not double-ticked per frame.
    if(this.host.equipment.RIGHTHAND){
      this.host.equipment.RIGHTHAND.updatePoweredAnimation?.();
    }

    if(this.host.equipment.LEFTHAND){
      this.host.equipment.LEFTHAND.updatePoweredAnimation?.();
    }

    if(this.host.weaponGestureState?.active){
      this.host.weaponGestureState.remaining -= delta;
      if(this.host.weaponGestureState.remaining <= 0){
        this.host.weaponGestureState.active = false;
        this.host.resetWeaponGestureState();
        // OnFlourishClipFinished → RestoreWeaponPoweredState (keep on while combat).
        if(this.host.combatData.combatState){
          this.host.weaponPowered(true);
        }
      }
    }

    if(this.host.gestureState?.active){
      this.host.gestureState.remaining -= delta;
      if(this.host.gestureState.remaining <= 0){
        // Still waiting for something longer to finish: it is too late for it now.
        const { next } = this.host.animationState;
        const waiting = next?.indexOf(this.host.gestureState.animation) ?? -1;
        if(waiting >= 0) next!.splice(waiting, 1);
        this.host.resetGestureState();
        if(this.host.combatData.combatState){
          this.host.weaponPowered(true);
          if(
            this.host.animationState.index == ModuleCreatureAnimState.MELEE_COMBAT_WIELD ||
            this.host.animationState.index == ModuleCreatureAnimState.FLOURISH
          ){
            this.host.setAnimationState(ModuleCreatureAnimState.READY);
          }
        }
      }
    }

  }

  /** Tick hand models the body does not carry (a weapon on its hook advances with the body's update). */
  updateWeaponModels(delta = 0){
    const attachments = this.host.model?.attachments;
    for(const item of [this.host.equipment.RIGHTHAND, this.host.equipment.LEFTHAND]){
      const model = item?.model;
      if(model instanceof GpuOdysseyModel && !attachments?.includes(model)){
        model.update(delta);
      }
      item?.updateSpecialAttackVisual?.(delta);
    }
  }

  /**
   * Tick non-weapon equipped items + hand powered state after body animation.
   * Mid-frame gesture/hand powered work stays in updateItems().
   */
  updateWearableEquipment(delta = 0){
    // A helmet on the head's gogglehook advances with the body's update.
    const helm = this.host.equipment.HEAD;
    if(helm && !(helm.model && this.host.model?.attachments?.includes(helm.model))){
      helm.update(delta);
    }
    if(this.host.equipment.ARMS){
      this.host.equipment.ARMS.update(delta);
    }

    if(this.host.equipment.RIGHTARMBAND){
      this.host.equipment.RIGHTARMBAND.update(delta);
    }

    if(this.host.equipment.LEFTARMBAND){
      this.host.equipment.LEFTARMBAND.update(delta);
    }

    // Hands: powered/item logic only — model tick is updateWeaponModels after body anim.
    if(this.host.equipment.RIGHTHAND){
      this.host.equipment.RIGHTHAND.updatePoweredAnimation?.();
    }

    if(this.host.equipment.LEFTHAND){
      this.host.equipment.LEFTHAND.updatePoweredAnimation?.();
    }

    if(this.host.equipment.ARMOR){
      this.host.equipment.ARMOR.update(delta);
    }

    if(this.host.equipment.BELT){
      this.host.equipment.BELT.update(delta);
    }

    if(this.host.equipment.CLAW1){
      this.host.equipment.CLAW1.update(delta);
    }

    if(this.host.equipment.CLAW2){
      this.host.equipment.CLAW2.update(delta);
    }

    if(this.host.equipment.CLAW3){
      this.host.equipment.CLAW3.update(delta);
    }
  }

  hasWeapons(){
    let lWeapon = this.host.equipment.LEFTHAND;
    let rWeapon = this.host.equipment.RIGHTHAND;
    let cWeapon1 = this.host.equipment.CLAW1;
    let cWeapon2 = this.host.equipment.CLAW2;
    let cWeapon3 = this.host.equipment.CLAW3;
    return (lWeapon) || (rWeapon) || (cWeapon1) || (cWeapon2) || (cWeapon3);
  }

  getItemInSlot(slot = 0){
    switch(slot){
      case ModuleCreatureArmorSlot.IMPLANT:
        return this.host.equipment.IMPLANT;
      break;
      case ModuleCreatureArmorSlot.HEAD:
        return this.host.equipment.HEAD;
      break;
      case ModuleCreatureArmorSlot.ARMS:
        return this.host.equipment.ARMS;
      break;
      case ModuleCreatureArmorSlot.LEFTARMBAND:
        return this.host.equipment.LEFTARMBAND;
      break;
      case ModuleCreatureArmorSlot.ARMOR:
        return this.host.equipment.ARMOR;
      break;
      case ModuleCreatureArmorSlot.RIGHTARMBAND:
        return this.host.equipment.RIGHTARMBAND;
      break;
      case ModuleCreatureArmorSlot.LEFTHAND:
        return this.host.equipment.LEFTHAND;
      break;
      case ModuleCreatureArmorSlot.BELT:
        return this.host.equipment.BELT;
      break;
      case ModuleCreatureArmorSlot.RIGHTHAND:
        return this.host.equipment.RIGHTHAND;
      break;
      case ModuleCreatureArmorSlot.CLAW1:
        return this.host.equipment.CLAW1;
      break;
      case ModuleCreatureArmorSlot.CLAW2:
        return this.host.equipment.CLAW2;
      break;
      case ModuleCreatureArmorSlot.CLAW3:
        return this.host.equipment.CLAW3;
      break;
      case ModuleCreatureArmorSlot.HIDE:
        return this.host.equipment.HIDE;
      break;
      case ModuleCreatureArmorSlot.RIGHTHAND2:
        return this.host.equipment.RIGHTHAND2;
      break;
      case ModuleCreatureArmorSlot.LEFTHAND2:
        return this.host.equipment.LEFTHAND2;
      break;
      default:
        return null;
      break;
    }
  }

  GetItemInSlot(slot = 0){

    switch(slot){
      case ModuleCreatureArmorSlot.IMPLANT:
        return this.host.equipment.IMPLANT;
      break;
      case ModuleCreatureArmorSlot.HEAD:
        return this.host.equipment.HEAD;
      break;
      case ModuleCreatureArmorSlot.ARMS:
        return this.host.equipment.ARMS;
      break;
      case ModuleCreatureArmorSlot.LEFTARMBAND:
        return this.host.equipment.LEFTARMBAND;
      break;
      case ModuleCreatureArmorSlot.ARMOR:
        return this.host.equipment.ARMOR;
      break;
      case ModuleCreatureArmorSlot.RIGHTARMBAND:
        return this.host.equipment.RIGHTARMBAND;
      break;
      case ModuleCreatureArmorSlot.LEFTHAND:
        return this.host.equipment.LEFTHAND;
      break;
      case ModuleCreatureArmorSlot.LEFTHAND2:
        return this.host.equipment.LEFTHAND2;
      break;
      case ModuleCreatureArmorSlot.BELT:
        return this.host.equipment.BELT;
      break;
      case ModuleCreatureArmorSlot.RIGHTHAND:
        return this.host.equipment.RIGHTHAND;
      break;
      case ModuleCreatureArmorSlot.RIGHTHAND2:
        return this.host.equipment.RIGHTHAND2;
      break;
      case ModuleCreatureArmorSlot.HIDE:
        return this.host.equipment.HIDE;
      break;
      case ModuleCreatureArmorSlot.CLAW1:
        return this.host.equipment.CLAW1;
      break;
      case ModuleCreatureArmorSlot.CLAW2:
        return this.host.equipment.CLAW2;
      break;
      case ModuleCreatureArmorSlot.CLAW3:
        return this.host.equipment.CLAW3;
      break;
      default:
        return null;
      break;
    }

  }

  async equipItem(slot = 0x1, item: Item){
    if(!item){
      return;
    }
    const worn = await this.wearItem(slot, item);
    GameState.module?.notifyItemEquipped?.(worn);
  }

  /** Put a weapon in a hand, at the size the creature's appearance gives its weapons. */
  attachWeapon(hook: 'lhand' | 'rhand', weapon: GpuOdysseyModel): void {
    weapon.scale.setScalar(this.host.creatureAppearance?.weaponscale || 1);
    // The light of the player's own weapon goes before everyone else's.
    const player = GameState.PartyManager?.party?.[0];
    weapon.setLightPriority(this.host === player ? PLAYER_WEAPON_LIGHT_PRIORITY : WEAPON_LIGHT_PRIORITY);
    this.host.model?.attachToHook(hook, weapon);
  }

  /** A fresh model for a weapon. Taken in hand again while that is on its way, it waits for the same one. */
  private loadHandModel(item: Item): Promise<unknown> {
    let load = handModelLoads.get(item);
    if(!load){
      // The model it had in another hand is out of the scene.
      item.model = undefined;
      load = Promise.resolve(item.loadModel()).finally(() => handModelLoads.delete(item));
      handModelLoads.set(item, load);
    }
    return load;
  }

  private async wearItem(slot: number, item: Item): Promise<Item> {
    // Skip appearance reload on unequip — ARMOR/HEAD re-equip awaits loadModel once.
    // An unawaited unequip reload races the awaited one and disposes hand weapons.
    this.host.unequipSlot(slot, false);
    item = item.onEquip(this.host, slot);
    checkForfeitOnEquip(this.host, slot, item);

    // Stamp hand slots before await so GN_GetWeaponType / attack resolve see the
    // new weapon immediately (ActionEquipItem does not await equipItem).
    switch(slot){
      case ModuleCreatureArmorSlot.RIGHTHAND:
        this.host.equipment.RIGHTHAND = item;
        await this.loadHandModel(item);
        if(this.host.equipment.RIGHTHAND !== item) return item;
        if(item.model instanceof GpuOdysseyModel)
          this.attachWeapon('rhand', item.model);
        // Turned on while its model was still loading.
        if(item.poweredDesired) item.setPowered(true);
        return item;
      case ModuleCreatureArmorSlot.LEFTHAND:
        this.host.equipment.LEFTHAND = item;
        await this.loadHandModel(item);
        if(this.host.equipment.LEFTHAND !== item) return item;
        if(item.model instanceof GpuOdysseyModel)
          this.attachWeapon('lhand', item.model);
        // Turned on while its model was still loading.
        if(item.poweredDesired) item.setPowered(true);
        return item;
      case ModuleCreatureArmorSlot.RIGHTHAND2:
        this.host.equipment.RIGHTHAND2 = item;
        return item;
      case ModuleCreatureArmorSlot.LEFTHAND2:
        this.host.equipment.LEFTHAND2 = item;
        return item;
    }

    // Worn from this moment: another change while the model loads has to find it.
    switch(slot){
      case ModuleCreatureArmorSlot.IMPLANT: this.host.equipment.IMPLANT = item; break;
      case ModuleCreatureArmorSlot.HEAD: this.host.equipment.HEAD = item; break;
      case ModuleCreatureArmorSlot.ARMS: this.host.equipment.ARMS = item; break;
      case ModuleCreatureArmorSlot.LEFTARMBAND: this.host.equipment.LEFTARMBAND = item; break;
      case ModuleCreatureArmorSlot.RIGHTARMBAND: this.host.equipment.RIGHTARMBAND = item; break;
      case ModuleCreatureArmorSlot.ARMOR: this.host.equipment.ARMOR = item; break;
      case ModuleCreatureArmorSlot.BELT: this.host.equipment.BELT = item; break;
      case ModuleCreatureArmorSlot.CLAW1: this.host.equipment.CLAW1 = item; break;
      case ModuleCreatureArmorSlot.CLAW2: this.host.equipment.CLAW2 = item; break;
      case ModuleCreatureArmorSlot.CLAW3: this.host.equipment.CLAW3 = item; break;
      case ModuleCreatureArmorSlot.HIDE: this.host.equipment.HIDE = item; break;
    }
    await item.loadModel();
    // Taken off again meanwhile: whatever replaced it loads the body.
    if(slot === ModuleCreatureArmorSlot.HEAD && this.host.equipment.HEAD === item){
      await this.host.loadModel();
    }else if(slot === ModuleCreatureArmorSlot.ARMOR && this.host.equipment.ARMOR === item){
      applyClothedAppearance(this.host, item);
      await this.host.loadModel();
    }
    return item;
  }

  unequipSlot(slot = 0x1, reloadModel: boolean = true){
    // Without its generator the stealth field drops.
    if(this.host.stealthMode && this.GetItemInSlot(slot)?.baseItem?.itemType === STEALTH_UNIT_ITEM_TYPE){
      this.host.setStealthMode(false);
    }
    try{
      switch(slot){
        case ModuleCreatureArmorSlot.IMPLANT:
          try{
            if(this.host.equipment.IMPLANT){
              const item = this.host.equipment.IMPLANT;
              this.host.equipment.IMPLANT = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.HEAD:
          if(this.host.equipment.HEAD){
            const item = this.host.equipment.HEAD;
            try{ if(item.model) this.host.model?.detachFromHook(item.model); }catch(e){}
            this.host.equipment.HEAD = undefined;
            item.onUnEquip(this.host);
            if(reloadModel){
              this.host.loadModel();
            }
          }
        break;
        case ModuleCreatureArmorSlot.ARMS:
          try{
            if(this.host.equipment.ARMS){
              const item = this.host.equipment.ARMS;
              this.host.equipment.ARMS = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.RIGHTARMBAND:
          try{
            if(this.host.equipment.RIGHTARMBAND){
              const item = this.host.equipment.RIGHTARMBAND;
              this.host.equipment.RIGHTARMBAND = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.LEFTARMBAND:
          try{
            if(this.host.equipment.LEFTARMBAND){
              const item = this.host.equipment.LEFTARMBAND;
              this.host.equipment.LEFTARMBAND = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.ARMOR:

          if(this.host.equipment.ARMOR){
            this.host.equipment.ARMOR.onUnEquip(this.host);
          }

          this.host.equipment.ARMOR = undefined;
          applyClothedAppearance(this.host, undefined);
          if(reloadModel){
            this.host.loadModel();
          }
        break;
        case ModuleCreatureArmorSlot.RIGHTHAND:
          try{
            if(this.host.equipment.RIGHTHAND){
              const item = this.host.equipment.RIGHTHAND;
              try{ if(item.model) this.host.model?.detachFromHook(item.model); }catch(e){}
              this.host.equipment.RIGHTHAND = undefined;
              // Return to inventory — do not destroy (AI weapon switches).
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.RIGHTHAND2:
          try{
            if(this.host.equipment.RIGHTHAND2){
              const item = this.host.equipment.RIGHTHAND2;
              this.host.equipment.RIGHTHAND2 = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.BELT:
          try{
            if(this.host.equipment.BELT){
              const item = this.host.equipment.BELT;
              try{ if(item.model) this.host.model?.detachFromHook(item.model); }catch(e){}
              this.host.equipment.BELT = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.LEFTHAND:
          try{
            if(this.host.equipment.LEFTHAND){
              const item = this.host.equipment.LEFTHAND;
              try{ if(item.model) this.host.model?.detachFromHook(item.model); }catch(e){}
              this.host.equipment.LEFTHAND = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.LEFTHAND2:
          try{
            if(this.host.equipment.LEFTHAND2){
              const item = this.host.equipment.LEFTHAND2;
              this.host.equipment.LEFTHAND2 = undefined;
              item.onUnEquip(this.host);
            }
          }catch(e){
            
          }
        break;
        case ModuleCreatureArmorSlot.CLAW1:
          if(this.host.equipment.CLAW1){
            const item = this.host.equipment.CLAW1;
            this.host.equipment.CLAW1 = undefined;
            item.onUnEquip(this.host);
          }
        break;
        case ModuleCreatureArmorSlot.CLAW2:
          if(this.host.equipment.CLAW2){
            const item = this.host.equipment.CLAW2;
            this.host.equipment.CLAW2 = undefined;
            item.onUnEquip(this.host);
          }
        break;
        case ModuleCreatureArmorSlot.CLAW3:
          if(this.host.equipment.CLAW3){
            const item = this.host.equipment.CLAW3;
            this.host.equipment.CLAW3 = undefined;
            item.onUnEquip(this.host);
          }
        break;
        case ModuleCreatureArmorSlot.HIDE:
          if(this.host.equipment.HIDE){
            const item = this.host.equipment.HIDE;
            this.host.equipment.HIDE = undefined;
            item.onUnEquip(this.host);
          }
        break;
      }
    }catch(e){
      console.error('unequipItem', e);
    }
  }

  UnequipItems(){
    //this.host.unequipSlot(ModuleCreatureArmorSlot.ARMOR);
    this.host.unequipSlot(ModuleCreatureArmorSlot.LEFTHAND);
    this.host.unequipSlot(ModuleCreatureArmorSlot.RIGHTHAND);
  }

  UnequipHeadItem(){
    this.host.unequipSlot(ModuleCreatureArmorSlot.HEAD);
  }

  /**
   * A conversation flagged UnequipItems / UnequipHItem only hides the wielded
   * and head item meshes while it plays. The items stay equipped, so a
   * conversation that ends in a module change can never leave the party
   * without its weapons.
   */
  hideEquippedItemsForDialog(unequipItems: boolean = false, unequipHead: boolean = false){
    if(!unequipItems && !unequipHead) return;
    const hidden = this.host.dialogHiddenItems ?? { hands: false, head: false };
    hidden.hands = hidden.hands || unequipItems;
    hidden.head = hidden.head || unequipHead;
    this.host.dialogHiddenItems = hidden;
    this.applyDialogItemVisibility();
  }

  showEquippedItemsAfterDialog(){
    if(!this.host.dialogHiddenItems) return;
    this.host.dialogHiddenItems = undefined;
    this.applyDialogItemVisibility();
  }

  /**
   * Shows or hides the hand and head item meshes for the dialog state. Hand
   * items stay hidden while an animation that hides them is still playing.
   */
  applyDialogItemVisibility(){
    const hidden = this.host.dialogHiddenItems;
    const handsHidden = !!hidden?.hands || !!this.host.animationHideEquippedItemsActive;
    const setVisible = (item: Item | undefined, visible: boolean) => {
      if(item?.model instanceof GpuOdysseyModel){
        item.model.visible = visible;
      }
    };
    setVisible(this.host.equipment.RIGHTHAND, !handsHidden);
    setVisible(this.host.equipment.LEFTHAND, !handsHidden);
    setVisible(this.host.equipment.HEAD, !hidden?.head);
  }

  /**
   * TSL: Kreia, Visas and the Handmaiden in her own clothes keep their hood or
   * veil. What they wear on the head counts, but is not drawn.
   */
  hidesHeadgear(): boolean {
    if(GameState.GameKey !== GameEngineType.TSL) return false;
    const tag = String(this.host.getTag?.() ?? '').toLowerCase();
    return tag === 'kreia' || tag === 'visasmarr' ||
      (tag === 'handmaiden' && Number(this.host.appearance) === HANDMAIDEN_APPEARANCE);
  }

  parseEquipmentSlots(){
    let slots = Object.keys(this.host.equipment);
    for(let i = 0; i < slots.length; i++){
      const slotKey = slots[i];
      let item: Item = (this.host.equipment as any)[slotKey];
      if(item){
        item.setPossessor(this.host);
        if(!item.load()){
          (this.host.equipment as any)[slotKey] = undefined;
          item.destroy();
        }
      }
    }
  }

  rebindCombatInfoEquipIds(){
    if(!this.host.combatInformation){
      return;
    }
    this.host.combatInformation.rightEquip =
      this.host.equipment.RIGHTHAND?.id ?? GameObjectConstant.OBJECT_INVALID;
    this.host.combatInformation.leftEquip =
      this.host.equipment.LEFTHAND?.id ?? GameObjectConstant.OBJECT_INVALID;
  }

  loadItem( template: GFFObject ){
    let item = new GameState.Module.Area.Item(template);
    item.initProperties();
    if(!item.load()){
      return;
    }
    return this.host.addItem(item);
  }

  syncCombatInformationForSave(){
    const info = this.host.combatInformation;
    if(!info) return;

    info.arcaneSpellFail = this.host.arcaneSpellFailure | 0;
    if(this.host.combatRound){
      info.numAttacks =
        ((this.host.combatRound.onHandAttacks || 0) + (this.host.combatRound.offHandAttacks || 0)) & 0xff;
    }

    const right = this.host.equipment.RIGHTHAND;
    const left = this.host.equipment.LEFTHAND;
    info.rightEquip = right?.id ?? GameObjectConstant.OBJECT_INVALID;
    info.leftEquip = left?.id ?? GameObjectConstant.OBJECT_INVALID;
    info.rightString = right?.getTag?.() || right?.getName?.() || '';
    info.leftString = left?.getTag?.() || left?.getName?.() || '';
    info.offHandWeaponEq = left ? 1 : 0;

    try{
      info.forceResistance = getForceResistanceBonus(this.host) & 0xff;
    }catch{
      /* keep prior */
    }

    info.unarmedDamDice = 1;
    info.unarmedDamDie = CombatAttackData.getUnarmedDamageDie(this.host);
    info.attackList = describeAttackEffects(this.host.effects);
    info.damageList = describeDamageEffects(this.host.effects);

    if(right){
      info.onHandCritRng = right.getCriticalThreatRangeMin?.() ?? info.onHandCritRng;
      info.onHandCritMult = (right.getBaseItem?.()?.criticalHitMultiplier || 2) & 0xff;
    }else{
      info.onHandCritRng = info.onHandCritRng || 20;
      info.onHandCritMult = info.onHandCritMult || 2;
    }

    if(left){
      info.offHandCritRng = left.getCriticalThreatRangeMin?.() ?? info.offHandCritRng;
      info.offHandCritMult = (left.getBaseItem?.()?.criticalHitMultiplier || info.offHandCritMult || 2) & 0xff;
    }

    // ACP: prefer prior loaded value; if zero and armor equipped with armorcheckpen flag, mark 1
    // (full armor.2da accheck magnitude remains Low residual)
    const armor = this.host.equipment.ARMOR;
    if(armor?.getBaseItem?.()?.armorCheckPen && !info.armorCheckPen){
      info.armorCheckPen = 1;
    }
  }
}
