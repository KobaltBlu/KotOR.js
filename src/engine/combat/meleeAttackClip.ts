import { CombatFeatType } from "@core/enums/combat/CombatFeatType";

/** Weapon digit of an empty-handed fighter in the clip names. */
const UNARMED = 8;
/** The same for a trained unarmed fighter (TSL). */
const TRAINED_UNARMED = 10;

const FEAT_CLIP = new Map<number, number>([
  [CombatFeatType.CRITICAL_STRIKE, 1],
  [CombatFeatType.IMPROVED_CRITICAL_STRIKE, 1],
  [CombatFeatType.MASTER_CRITICAL_STRIKE, 1],
  [CombatFeatType.FLURRY, 2],
  [CombatFeatType.IMPROVED_FLURRY, 2],
  [CombatFeatType.MASTER_FLURRY, 2],
  [CombatFeatType.POWER_ATTACK, 3],
  [CombatFeatType.IMPROVED_POWER_ATTACK, 3],
  [CombatFeatType.MASTER_POWER_ATTACK, 3],
  [CombatFeatType.FORCE_JUMP, 4],
  [CombatFeatType.FORCE_JUMP_ADVANCED, 4],
  [CombatFeatType.FORCE_JUMP_MASTERY, 4],
]);

export interface MeleeAttackClipOptions {
  tsl: boolean;
  /** 1 stun baton, 2 one-handed, 3 two-handed, 4 dual, 8 unarmed. */
  weaponDigit: number;
  featId: number;
  /** Both fighters trade duel blows. */
  dueling: boolean;
  /** TSL: the unarmed specialist feat. */
  trainedUnarmed?: boolean;
  level?: number;
  /** Swing used for the last duel blow (0-4), which is not used twice in a row. */
  lastSwing?: number;
  random?: () => number;
}

export interface MeleeAttackClip {
  name: string;
  swing: number;
}

/** How many of the five duel blows a trained unarmed fighter knows. */
function trainedDuelClips(level: number): number {
  if(level >= 10) return 5;
  if(level >= 7) return 4;
  return level > 3 ? 3 : 2;
}

/**
 * Clip for a melee swing at anyone but a beast. Undefined when neither game
 * has one for this weapon.
 */
export function pickMeleeAttackClip(options: MeleeAttackClipOptions): MeleeAttackClip | undefined {
  const { tsl, weaponDigit, featId, dueling } = options;
  const random = options.random ?? Math.random;
  const roll = (count: number) => Math.min(count - 1, Math.floor(random() * count));
  const armed = weaponDigit >= 2 && weaponDigit <= 4;
  if(!armed && weaponDigit !== 1 && weaponDigit !== UNARMED) return undefined;

  if(tsl && featId === CombatFeatType.SHIELD_BREAKER) return { name: 'powerpunch', swing: 0 };

  const featClip = FEAT_CLIP.get(featId);
  if(featClip === 4){
    if(armed) return { name: `f${weaponDigit}a4`, swing: 0 };
  }else if(featClip){
    if(weaponDigit === 1) return { name: featClip === 2 ? 'g1a2' : 'g1a1', swing: 0 };
    if(!tsl){
      if(armed) return { name: `f${weaponDigit}a${featClip}`, swing: 0 };
    }else{
      const digit = armed ? weaponDigit : TRAINED_UNARMED;
      return { name: `f${digit}a${featClip}${'abc'[roll(3)]}`, swing: 0 };
    }
  }

  const trained = tsl && weaponDigit === UNARMED && !!options.trainedUnarmed;
  if(!dueling){
    if(tsl && (armed || trained)){
      return { name: `g${trained ? TRAINED_UNARMED : weaponDigit}a${roll(5) + 1}`, swing: roll(2) };
    }
    const swing = roll(2);
    return { name: `g${weaponDigit}a${swing + 1}`, swing };
  }

  let swing = roll(5);
  if(swing === options.lastSwing) swing = (swing + 1 + roll(4)) % 5;
  if(armed) return { name: `c${weaponDigit}a${swing + 1}`, swing };
  if(trained) return { name: `c${TRAINED_UNARMED}a${swing % trainedDuelClips(options.level ?? 1) + 1}`, swing };
  return { name: `g${weaponDigit}a${swing % 2 + 1}`, swing };
}
