import { AttackResult } from "@core/enums/combat/AttackResult";
import { WeaponWield } from "@core/enums/combat/WeaponWield";
import { SSFType } from "@core/enums/resource/SSFType";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { GameEffectType } from "@core/enums/effects/GameEffectType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { BitWise } from "@core/utility/BitWise";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Door } from "@engine/module/door/Door";
import { HeardAs, sharedVisuals } from "@engine/multiplayer/multiplayerRole";
import type { SWWeaponSound } from "@engine/rules/SWWeaponSound";

/**
 * What is heard when a melee swing connects: the weapon on whatever the target
 * is made of, the target's cry of pain, or the clash of a parry.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file hitSounds.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** weaponsounds.2da row of a blow without a weapon. */
const UNARMED_SOUNDS = 0;
/** Of everyone but the player's own character, one hit in this many is cried out at. */
const PAIN_ODDS = 5;

const LANDED_RESULTS: readonly number[] = [
  AttackResult.HIT_SUCCESSFUL,
  AttackResult.CRITICAL_HIT,
  AttackResult.AUTOMATIC_HIT,
  AttackResult.ATTACK_RESISTED,
];

/** An appearancesndset.2da cell for a creature's body, '' when blank. */
function bodySound(creature: Creature, column: 'armortype' | 'weapon'): string {
  const row = GameState.TwoDAManager.datatables.get('appearancesndset')?.rows?.[creature.creatureAppearance?.soundapptype];
  const cell = String(row?.[column] ?? '').toLowerCase();
  return cell === '****' ? '' : cell;
}

/** The weaponsounds.2da row of a swing: the body's own (Gamorreans), else the weapon's. */
function swingSounds(attacker: Creature, attack: CombatAttackData): SWWeaponSound | undefined {
  const rows = GameState.SWRuleSet.weaponSounds;
  const own = parseInt(bodySound(attacker, 'weapon'));
  if(own) return rows[own];

  const { RIGHTHAND: right, LEFTHAND: left } = attacker.equipment;
  const twoHanded = !left && right?.baseItem?.weaponWield === WeaponWield.TWO_HANDED_SWORD;
  let weapon;
  if(twoHanded || attack.weaponAttackType === 1 || attack.weaponAttackType === 6) weapon = right;
  else if(attack.weaponAttackType === 2) weapon = left;
  return weapon?.weaponSound ?? rows[UNARMED_SOUNDS];
}

/** What the blow lands on, as the weaponsounds.2da columns name it. */
export function struckMaterial(target: GameObject): string {
  if(!BitWise.InstanceOf(target.objectType, GameObjectType.Creature)){
    const cell = String((target as Door).getObjectSounds?.()?.armortype ?? '').toLowerCase();
    return cell === '****' ? '' : cell;
  }
  const creature = target as Creature;
  if(creature.effects.find((effect) => effect.type === GameEffectType.EffectForceShield)?.getInt(0)) return 'forcefield';
  return bodySound(creature, 'armortype') || creature.equipment.ARMOR?.baseItem?.armorType?.toLowerCase() || 'leather';
}

function materialSound(sounds: SWWeaponSound, material: string): string {
  switch(material){
    case 'cloth': return sounds.getClothResRef();
    case 'armor': return sounds.getArmorResRef();
    case 'forcefield': return sounds.getForceFieldResRef();
    case 'metal': return sounds.getMetalResRef();
    case 'wood': return sounds.getWoodResRef();
    case 'stone': return sounds.getStoneResRef();
    default: return sounds.getLeatherResRef();
  }
}

function play(attacker: Creature, resRef: string | undefined): void {
  if(!resRef || resRef === '****') return;
  attacker.audioEmitter.setPriorityGroupId(AudioPriorityGroup.COMBAT);
  attacker.audioEmitter.playSoundFireAndForget(resRef);
  sharedVisuals()?.sound(attacker, HeardAs.Blow, resRef);
}

function cryOut(attack: CombatAttackData): void {
  const target = attack.reactObject as Creature;
  if(!BitWise.InstanceOf(target.objectType, GameObjectType.Creature) || attack.killingBlow || target.getHP() <= 0) return;
  if(target !== GameState.PartyManager.Player && Math.random() * PAIN_ODDS >= 1) return;
  target.playSoundSet(Math.random() < 0.5 ? SSFType.PAIN_1 : SSFType.PAIN_2);
}

/** The attacker's swing reaches its target. */
export function playHitSounds(attacker: Creature, attack: CombatAttackData | undefined): void {
  const target = attack?.reactObject as GameObject | undefined;
  if(!attack || !target || attack.rangedAttack) return;

  if(LANDED_RESULTS.includes(attack.attackResult)){
    const sounds = swingSounds(attacker, attack);
    if(sounds) play(attacker, materialSound(sounds, struckMaterial(target)));
    cryOut(attack);
    return;
  }

  if(attack.attackResult !== AttackResult.MISS && attack.attackResult !== AttackResult.PARRIED) return;
  if(!(target as Creature).isCurrentAnimationParry?.()) return;
  play(attacker, swingSounds(attacker, attack)?.getHitParryResRef());
  if(attacker.getAppearance()?.abortonparry){
    attacker.model?.animationManager?.stopOverlayAnimation?.(0x80);
    attacker.setAnimationState(ModuleCreatureAnimState.READY);
  }
}
