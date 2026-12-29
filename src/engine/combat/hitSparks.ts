import { Quaternion, Vector3 } from "@math";
import { AttackResult } from "@core/enums/combat/AttackResult";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import type { CombatAttackData } from "@engine/combat/CombatAttackData";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { spawnWorldImpactVfx } from "@engine/combat/rangedImpactVfx";
import { sharedVisuals } from "@engine/multiplayer/multiplayerRole";

/**
 * What a melee blow does to whatever it hits: sparks, and beasts and droids flinch.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file hitSparks.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** visualeffects.2da rows. */
export const VFX_COM_SPARKS_LARGE = 4003;
export const VFX_COM_SPARKS_LIGHTSABER = 4004;
export const VFX_COM_SPARKS_PARRY_METAL = 4011;

/** Weapon attack type of a blow without a weapon. */
const UNARMED = 7;
/** How far the sparks lean over, in radians. */
const SPARK_TILT = 1;

const LANDED_RESULTS: readonly number[] = [
  AttackResult.HIT_SUCCESSFUL,
  AttackResult.CRITICAL_HIT,
  AttackResult.AUTOMATIC_HIT,
  AttackResult.ATTACK_RESISTED,
];

const Z_AXIS = new Vector3(0, 0, 1);
const X_AXIS = new Vector3(1, 0, 0);

/**
 * Which way the sparks fly: turned by the angle between the target's facing
 * and the attacker, then leaned over.
 * @param targetFacing the target's rotation about Z (0 faces +Y)
 */
export function hitSparkOrientation(attacker: Vector3, target: Vector3, targetFacing: number): Quaternion {
  const direction = attacker.clone().sub(target).normalize();
  const facing = new Vector3(-Math.sin(targetFacing), Math.cos(targetFacing), 0);
  const angle = Math.acos(Math.max(-1, Math.min(1, direction.dot(facing))));
  const turn = direction.x * facing.y - direction.y * facing.x >= 0 ? -angle : angle;
  return new Quaternion().setFromAxisAngle(Z_AXIS, turn)
    .multiply(new Quaternion().setFromAxisAngle(X_AXIS, SPARK_TILT));
}

function meleeBlowLanded(attack: CombatAttackData): boolean {
  return !attack.rangedAttack && LANDED_RESULTS.includes(attack.attackResult);
}

/**
 * A melee blow landed on a creature with a simple model (beasts, most droids):
 * it flinches over whatever it is doing. People don't.
 */
export function playHitFlinch(attack: CombatAttackData): void {
  const target = attack.reactObject as GameObject | undefined;
  if(!target?.model || !meleeBlowLanded(attack) || !BitWise.InstanceOf(target.objectType, GameObjectType.Creature)) return;
  const creature = target as Creature;
  if(!creature.isSimpleCreature() || creature.isDebilitated()) return;
  creature.playOverlayAnimation(ModuleCreatureAnimState.DAMAGED);
}

/** What everyone sees of a melee blow that lands. */
export function showHit(attack: CombatAttackData, attacker: Creature): void {
  if(!attack.reactObject || !meleeBlowLanded(attack)) return;
  sharedVisuals()?.hit(attacker, attack);
  playHitSparks(attack, attacker);
  playHitFlinch(attack);
}

/** A melee blow landed: sparks at a creature's impact node, or on a door. */
export function playHitSparks(attack: CombatAttackData, attacker: Creature): void {
  const target = attack.reactObject as GameObject | undefined;
  if(!target?.model || !meleeBlowLanded(attack)) return;

  if(BitWise.InstanceOf(target.objectType, GameObjectType.Creature)){
    const position = nodePosition(target, 'impact');
    if(!position) return;
    spawnWorldImpactVfx(
      attack.weaponAttackType === UNARMED ? VFX_COM_SPARKS_LARGE : VFX_COM_SPARKS_LIGHTSABER,
      position,
      attacker.context,
      hitSparkOrientation(attacker.position, target.position, target.getFacing())
    );
  }else if(BitWise.InstanceOf(target.objectType, GameObjectType.Door)){
    const position = nodePosition(target, 'lookathook') ?? target.position;
    spawnWorldImpactVfx(VFX_COM_SPARKS_LARGE, position, attacker.context);
    spawnWorldImpactVfx(VFX_COM_SPARKS_PARRY_METAL, position, attacker.context);
  }
}

function nodePosition(target: GameObject, name: string): Vector3 | undefined {
  return target.getModelNodeByName(name)?.getWorldPosition(new Vector3());
}
