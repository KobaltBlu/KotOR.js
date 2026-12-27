/**
 * Creature animation-constant → animations.2da row resolution
 * (ServerToClientAnimation).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file resolveCreatureAnimation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
import { ModuleCreatureAnimState } from '@core/enums/module/ModuleCreatureAnimState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import type { SWAnimation } from '@engine/rules/SWAnimation';
import type { CreatureAnimationContext } from '@engine/module/animation/CreatureAnimationContext';
import {
  readyAnimationRow,
  damagedAnimationRow,
  blasterDeflection1HAnimationRow,
  blasterDeflection2HAnimationRow,
  tslDeflectionAnimationRow,
  meleeWieldAnimationRow,
  meleeCombatWieldAnimationRow,
  flourishAnimationRow,
} from '@engine/module/animation/combatWieldDigit';

/**
 * Fixed constant → 2DA row index mappings (no creature runtime state).
 * Row 0 is a valid walk default — always test with `!== undefined`.
 */
const DIRECT_ANIMATION_ROWS: Partial<Record<ModuleCreatureAnimState, number>> = {
  [ModuleCreatureAnimState.PAUSE_BORED]: 13,
  [ModuleCreatureAnimState.PAUSE_TIRED]: 14,
  [ModuleCreatureAnimState.PAUSE_DRUNK]: 15,
  [ModuleCreatureAnimState.PAUSE_INJ]: 8,
  [ModuleCreatureAnimState.RUN_INJ]: 4,
  // ServerToClientAnimation: fixed 302 for all creature types
  [ModuleCreatureAnimState.DODGE]: 302,
  // ServerToClientAnimation: fixed 301 (not dodge 302)
  [ModuleCreatureAnimState.PARRY]: 301,
  [ModuleCreatureAnimState.GREETING]: 31,
  [ModuleCreatureAnimState.LISTEN]: 18,
  [ModuleCreatureAnimState.LISTEN_INJURED]: 371,
  [ModuleCreatureAnimState.TALK_NORMAL]: 25,
  [ModuleCreatureAnimState.TALK_PLEADING]: 27,
  [ModuleCreatureAnimState.TALK_FORCEFUL]: 26,
  [ModuleCreatureAnimState.TALK_LAUGHING]: 29,
  [ModuleCreatureAnimState.TALK_SAD]: 28,
  [ModuleCreatureAnimState.TALK_INJURED]: 370,
  [ModuleCreatureAnimState.MEDITATE]: 24,
  [ModuleCreatureAnimState.WORSHIP]: 24,
  [ModuleCreatureAnimState.SALUTE]: 16,
  [ModuleCreatureAnimState.BOW]: 19,
  [ModuleCreatureAnimState.GET_LOW]: 40,
  [ModuleCreatureAnimState.GET_MID]: 41,
  [ModuleCreatureAnimState.INJECT]: 37,
  [ModuleCreatureAnimState.DAMAGE]: 303,
  [ModuleCreatureAnimState.DAMAGE2]: 303,
  [ModuleCreatureAnimState.CASTOUT1]: 62,
  [ModuleCreatureAnimState.CASTOUT2]: 64,
  [ModuleCreatureAnimState.CASTOUT1_LP]: 63,
  [ModuleCreatureAnimState.CASTOUT2_LP]: 65,
  [ModuleCreatureAnimState.CASTOUT3_LP]: 67,
  [ModuleCreatureAnimState.CASTOUT3]: 66,
  [ModuleCreatureAnimState.USE_COMPUTER_LP]: 44,
  [ModuleCreatureAnimState.WHIRLWIND]: 75,
  [ModuleCreatureAnimState.DEACTIVATE]: 270,
  [ModuleCreatureAnimState.FLIRT]: 32,
  [ModuleCreatureAnimState.USE_COMPUTER]: 44,
  [ModuleCreatureAnimState.DANCE]: 53,
  [ModuleCreatureAnimState.DANCE1]: 54,
  [ModuleCreatureAnimState.HORROR]: 74,
  [ModuleCreatureAnimState.USE_COMPUTER2]: 43,
  [ModuleCreatureAnimState.PERSUADE]: 68,
  [ModuleCreatureAnimState.ACTIVATE_ITEM]: 38,
  [ModuleCreatureAnimState.UNLOCK_DOOR]: 47,
  [ModuleCreatureAnimState.THROW_HIGH]: 57,
  [ModuleCreatureAnimState.THROW_LOW]: 58,
  [ModuleCreatureAnimState.UNLOCK_CONTAINER]: 48,
  [ModuleCreatureAnimState.DISABLE_MINE]: 51,
  [ModuleCreatureAnimState.UNLOCK_DOOR2]: 47,
  [ModuleCreatureAnimState.UNLOCK_CONTAINER2]: 48,
  [ModuleCreatureAnimState.ACTIVATE_ITEM2]: 38,
  [ModuleCreatureAnimState.SLEEP]: 76,
  [ModuleCreatureAnimState.PARALYZED]: 78,
  [ModuleCreatureAnimState.PRONE]: 79,
  [ModuleCreatureAnimState.SET_MINE]: 52,
  [ModuleCreatureAnimState.DISABLE_MINE2]: 51,
  [ModuleCreatureAnimState.DISABLE_MINE3]: 51,
  [ModuleCreatureAnimState.OPEN]: 310,
  [ModuleCreatureAnimState.CLOSED]: 333,
  [ModuleCreatureAnimState.CUSTOM01]: 346,
  [ModuleCreatureAnimState.FBLOCK]: 355,
  [ModuleCreatureAnimState.WELD]: 360,
  [ModuleCreatureAnimState.TREAT_INJURED]: 34,
  [ModuleCreatureAnimState.TREAT_INJURED_LP]: 35,
  [ModuleCreatureAnimState.CATCH_SABER]: 71,
  [ModuleCreatureAnimState.THROW_SABER_LP]: 70,
  [ModuleCreatureAnimState.THROW_SABER]: 69,
  [ModuleCreatureAnimState.KNEEL_TALK_ANGRY]: 384,
  [ModuleCreatureAnimState.KNEEL_TALK_SAD]: 385,
  [ModuleCreatureAnimState.KID_TALK_ANGRY]: 384,
  [ModuleCreatureAnimState.KID_TALK_SAD]: 385,
  [ModuleCreatureAnimState.KNOCKED_DOWN]: 85,
  [ModuleCreatureAnimState.KNOCKED_DOWN2]: 85,
  [ModuleCreatureAnimState.KNOCKED_DOWN_LP]: 84,
  [ModuleCreatureAnimState.KNOCKED_DOWN2_LP]: 84,
  [ModuleCreatureAnimState.POWER_ATTACK_SS]: 115,
  [ModuleCreatureAnimState.KNEEL]: 23,
  [ModuleCreatureAnimState.KNEEL1]: 23,
  [ModuleCreatureAnimState.KNEELING]: 383,
  // BEGIN TSL ANIMATIONS
  [ModuleCreatureAnimState.TOUCH_HEART]: 462,
  [ModuleCreatureAnimState.ROLL_EYES]: 463,
  [ModuleCreatureAnimState.USE_ITEM_ON_OTHER]: 464,
  [ModuleCreatureAnimState.STAND_ATTENTION]: 465,
  [ModuleCreatureAnimState.NOD_YES]: 466,
  [ModuleCreatureAnimState.NOD_NO]: 467,
  [ModuleCreatureAnimState.POINT]: 468,
  [ModuleCreatureAnimState.POINT_LP]: 469,
  [ModuleCreatureAnimState.POINT_DOWN]: 470,
  [ModuleCreatureAnimState.SCANNING]: 471,
  [ModuleCreatureAnimState.SHRUG]: 472,
  [ModuleCreatureAnimState.WRIST_LAUNCH]: 536,
  [ModuleCreatureAnimState.SIT_CHAIR]: 316,
  [ModuleCreatureAnimState.SIT_CHAIR_DRUNK]: 317,
  [ModuleCreatureAnimState.SIT_CHAIR_PAZAAK]: 318,
  [ModuleCreatureAnimState.SIT_CHAIR_COMP1]: 319,
  [ModuleCreatureAnimState.SIT_CHAIR_COMP2]: 320,
  [ModuleCreatureAnimState.MEDITATE_SIT]: 457,
  [ModuleCreatureAnimState.MEDITATE_STAND]: 458,
  [ModuleCreatureAnimState.CUT_HANDS]: 557,
  [ModuleCreatureAnimState.L_HAND_CHOP]: 558,
  [ModuleCreatureAnimState.COLLAPSE]: 559,
  [ModuleCreatureAnimState.COLLAPSE_LP]: 560,
  [ModuleCreatureAnimState.COLLAPSE_STAND]: 561,
  [ModuleCreatureAnimState.BAO_DUR_POWER_PUNCH]: 562,
  [ModuleCreatureAnimState.POINT_UP]: 563,
  [ModuleCreatureAnimState.POINT_UP_LOWER]: 564,
  [ModuleCreatureAnimState.HOOD_OFF]: 565,
  [ModuleCreatureAnimState.HOOD_ON]: 566,
  [ModuleCreatureAnimState.DIVE_ROLL]: 567,
  // END TSL ANIMATIONS
};

/** Creatures without the human moves (beasts, droids) have their own clips for these. */
const SIMPLE_ANIMATION_ROWS: Partial<Record<ModuleCreatureAnimState, number>> = {
  [ModuleCreatureAnimState.PAUSE]: 256,
  [ModuleCreatureAnimState.PAUSE_ALT]: 256,
  [ModuleCreatureAnimState.PAUSE_SCRATCH_HEAD]: 256,
  [ModuleCreatureAnimState.PAUSE_BORED]: 256,
  [ModuleCreatureAnimState.PAUSE_TIRED]: 256,
  [ModuleCreatureAnimState.PAUSE_DRUNK]: 256,
  [ModuleCreatureAnimState.PAUSE_INJ]: 256,
  [ModuleCreatureAnimState.PAUSE2]: 257,
  [ModuleCreatureAnimState.PAUSE4]: 358,
  [ModuleCreatureAnimState.RUN_INJ]: 255,
  [ModuleCreatureAnimState.LISTEN_INJURED]: 18,
  [ModuleCreatureAnimState.TALK_NORMAL]: 261,
  [ModuleCreatureAnimState.TALK_PLEADING]: 261,
  [ModuleCreatureAnimState.TALK_FORCEFUL]: 261,
  [ModuleCreatureAnimState.TALK_LAUGHING]: 261,
  [ModuleCreatureAnimState.TALK_SAD]: 261,
  [ModuleCreatureAnimState.TALK_INJURED]: 372,
  [ModuleCreatureAnimState.DAMAGE]: 280,
  [ModuleCreatureAnimState.DAMAGE2]: 280,
  [ModuleCreatureAnimState.CASTOUT1]: 379,
  [ModuleCreatureAnimState.CASTOUT2]: 379,
  [ModuleCreatureAnimState.CASTOUT3]: 380,
  [ModuleCreatureAnimState.WHIRLWIND]: 266,
  [ModuleCreatureAnimState.SLEEP]: 267,
  [ModuleCreatureAnimState.PARALYZED]: 269,
  [ModuleCreatureAnimState.WELD]: 369,
  [ModuleCreatureAnimState.KNOCKED_DOWN]: 272,
  [ModuleCreatureAnimState.KNOCKED_DOWN2]: 272,
  [ModuleCreatureAnimState.KNOCKED_DOWN_LP]: 271,
  [ModuleCreatureAnimState.KNOCKED_DOWN2_LP]: 271,
};

/**
 * Stealth walk (WALK_STEALTH). In stealth, forward walking and running both
 * use it; an injured creature keeps its injured walk and run.
 */
const STEALTH_WALK_ROW = 5;

/** Melee weapons only change the walk and run while they are drawn or lit. */
function locomotionWeapon(context: CreatureAnimationContext): number {
  const melee = context.weaponType >= 2 && context.weaponType <= 4;
  return melee && context.weaponLit === false ? 0 : context.weaponType;
}

function resolveWeaponWalkRow(weaponType: number): number {
  switch(weaponType){
    case 2: return 338;
    case 3: return 341;
    case 4: return 339;
    case 7:
    case 9: return 340;
    default: return 0;
  }
}

function resolveWeaponRunRow(weaponType: number): number {
  // ServerToClientAnimation 0x2714 — rifle/heavy (7/9) → runRF (0x156),
  // not walkRF (0x154). Stun baton (1) falls through to default run.
  switch(weaponType){
    case 2: return 345;
    case 3: return 343;
    case 4: return 3;
    case 7:
    case 9: return 342;
    default: return 2;
  }
}

/**
 * Resolve a creature animation constant to an animations.2da row.
 * Deterministic and side-effect free aside from an unhandled-constant warn.
 */
export function resolveCreatureAnimation(
  animationConstant: number,
  context: CreatureAnimationContext,
  animations: readonly SWAnimation[],
): SWAnimation | undefined {
  const state = animationConstant as ModuleCreatureAnimState;
  const directRow = (context.simple ? SIMPLE_ANIMATION_ROWS[state] : undefined) ?? DIRECT_ANIMATION_ROWS[state];
  if(directRow !== undefined){
    return animations[directRow];
  }

  switch(animationConstant){
    case ModuleCreatureAnimState.PAUSE:
    case ModuleCreatureAnimState.PAUSE_ALT:
      if(context.poisoned || context.diseased) return animations[15];
      return context.injured ? animations[8] : animations[6];

    case ModuleCreatureAnimState.PAUSE2:
      if(context.poisoned || context.diseased) return animations[15];
      return context.injured ? animations[8] : animations[7];

    case ModuleCreatureAnimState.PAUSE3:
      if(context.poisoned || context.diseased) return animations[15];
      return context.injured ? animations[8] : animations[359];

    case ModuleCreatureAnimState.PAUSE4:
      if(context.poisoned || context.diseased) return animations[15];
      return context.injured ? animations[8] : animations[357];

    case ModuleCreatureAnimState.PAUSE_SCRATCH_HEAD:
      if(context.poisoned) return animations[15];
      return context.injured ? animations[8] : animations[12];

    case ModuleCreatureAnimState.DEAD:
      return context.simple ? animations[275] : animations[81];

    case ModuleCreatureAnimState.DEAD1:
      return context.simple ? animations[275] : animations[83];

    case ModuleCreatureAnimState.DEAD_PRONE:
      return context.simple ? animations[275] : animations[375];

    case ModuleCreatureAnimState.DIE1:
      return context.simple ? animations[274] : animations[82];

    case ModuleCreatureAnimState.GET_UP_DEAD:
      return context.simple ? animations[273] : animations[381];

    case ModuleCreatureAnimState.GET_UP_DEAD1:
      return context.simple ? animations[273] : animations[382];

    case ModuleCreatureAnimState.DIE:
      return context.simple ? animations[274] : animations[80];

    case ModuleCreatureAnimState.WALK_INJ:
      return context.simple ? animations[254] : animations[1];

    case ModuleCreatureAnimState.WALKING:
      if(context.simple){
        return context.injured ? animations[254] : animations[253];
      }
      if(!context.injured && context.stealth){
        return animations[STEALTH_WALK_ROW];
      }
      if(!context.injured){
        return animations[resolveWeaponWalkRow(locomotionWeapon(context))];
      }
      return animations[1];

    // anim 0x2713 — walk-back uses same weapon walk set (reverse playback)
    case ModuleCreatureAnimState.WALKING_BACK:
      if(context.simple){
        return animations[253];
      }
      if(!context.injured){
        return animations[resolveWeaponWalkRow(locomotionWeapon(context))];
      }
      return animations[1];

    case ModuleCreatureAnimState.RUNNING:
      if(context.slowRunner){
        return resolveCreatureAnimation(ModuleCreatureAnimState.WALKING, context, animations);
      }
      if(context.simple){
        return animations[255];
      }
      if(!context.injured && context.stealth){
        return animations[STEALTH_WALK_ROW];
      }
      if(!context.injured){
        return animations[resolveWeaponRunRow(locomotionWeapon(context))];
      }
      return animations[4];

    case ModuleCreatureAnimState.WALK_STEALTH:
      return animations[context.simple ? 253 : STEALTH_WALK_ROW];

    // COMBAT READY
    case ModuleCreatureAnimState.READY:
    case ModuleCreatureAnimState.READY_ALT:
      if(context.simple){
        return animations[278];
      }
      return animations[readyAnimationRow(context.weaponType, context.trainedUnarmed)];

    case ModuleCreatureAnimState.SPASM:
      return context.simple ? animations[268] : animations[77];

    case ModuleCreatureAnimState.TAUNT:
      return context.simple ? animations[263] : animations[33];

    case ModuleCreatureAnimState.VICTORY:
      return context.simple ? animations[260] : animations[17];

    case ModuleCreatureAnimState.HEAD_TURN_LEFT:
      return context.simple ? animations[258] : animations[11];

    case ModuleCreatureAnimState.HEAD_TURN_RIGHT:
      return context.simple ? animations[259] : animations[10];

    case ModuleCreatureAnimState.TURN_LEFT:
      return context.simple ? animations[253] : animations[290];

    case ModuleCreatureAnimState.TURN_RIGHT:
      return context.simple ? animations[253] : animations[291];

    case ModuleCreatureAnimState.DAMAGED:
      return context.simple ? animations[280] : animations[damagedAnimationRow(context.weaponType, context.trainedUnarmed)];

    case ModuleCreatureAnimState.BLASTER_DEFLECTION_1H:
      return animations[context.gameKey == GameEngineType.TSL
        ? tslDeflectionAnimationRow(false, context.weaponType, context.onlyLightsabers, context.trainedUnarmed)
        : blasterDeflection1HAnimationRow(context.weaponType)];

    case ModuleCreatureAnimState.BLASTER_DEFLECTION_2H:
      return animations[context.gameKey == GameEngineType.TSL
        ? tslDeflectionAnimationRow(true, context.weaponType, context.onlyLightsabers, context.trainedUnarmed)
        : blasterDeflection2HAnimationRow(context.weaponType)];

    case ModuleCreatureAnimState.CHOKE:
      return context.simple ? animations[264] : animations[72];

    // MELEE_WIELD (10157 / 0x27ad) — SetOverlayAnimation while moving (PlayerFlourishWeapons).
    case ModuleCreatureAnimState.MELEE_WIELD:
      return animations[meleeWieldAnimationRow(context.weaponType, context.gameKey == GameEngineType.TSL)!];

    // MELEE_COMBAT_WIELD (10158 / 0x27ae) — standing InsertFireForgetAnimation path.
    case ModuleCreatureAnimState.MELEE_COMBAT_WIELD:
      return animations[meleeCombatWieldAnimationRow(context.weaponType, context.gameKey == GameEngineType.TSL)!];

    case ModuleCreatureAnimState.FLOURISH:
      return animations[flourishAnimationRow(context.weaponType, context.trainedUnarmed)];

    // TSL Force cast clips (fury / crush / monster fury).
    case ModuleCreatureAnimState.CAST_FURY:
      return context.gameKey == GameEngineType.TSL ? animations[461] : undefined;

    case ModuleCreatureAnimState.CAST_CRUSH:
      return context.gameKey == GameEngineType.TSL ? animations[459] : undefined;

    case ModuleCreatureAnimState.CAST_MONSTER_FURY:
      return context.gameKey == GameEngineType.TSL ? animations[279] : undefined;

    // Droid utility conjure/cast — K1 rows 392/393, TSL 537/538.
    case ModuleCreatureAnimState.DROID_UTILITY_USE:
      return animations[context.gameKey == GameEngineType.TSL ? 537 : 392];

    case ModuleCreatureAnimState.DROID_UTILITY_USE_LP:
      return animations[context.gameKey == GameEngineType.TSL ? 538 : 393];
  }

  // Anything below the engine constants is an animations.2da row number.
  if(animationConstant > 0 && animationConstant < 10000){
    return animations[animationConstant];
  }

  console.warn(`resolveCreatureAnimation: Unhandled animation constant ${animationConstant}`);
  return undefined;
}
