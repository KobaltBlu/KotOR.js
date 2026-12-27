import { isCreature } from "@engine/module/guards/isCreature";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameState } from "@engine/runtime/GameState";

/**
 * ExcitedDuration.2da row indices (SetExcitedState).
 * DURATION column is remaining timer in milliseconds; only applied when greater than current.
 */
export enum ExcitedDurationRow {
  None = 0,
  Damage = 1,
  SpellCast = 2,
}

/** SetCombatState(true) always refreshes the combat timer to 8000ms. */
export const COMBAT_STATE_DURATION_MS = 8000;

/** TSL: combat time between two runs of the end-of-round script. */
export const END_ROUND_SCRIPT_INTERVAL_MS = 3000;

/** Fallback ExcitedDuration.2da DURATION values when 2DA missing. */
const EXCITED_DURATION_FALLBACK_MS: Record<number, number> = {
  [ExcitedDurationRow.None]: 0,
  [ExcitedDurationRow.Damage]: 10000,
  [ExcitedDurationRow.SpellCast]: 10000,
};

/**
 * Look up ExcitedDuration.2da DURATION for a row (ms).
 */
export function getExcitedDurationMs(row: number): number {
  const table = GameState.TwoDAManager?.datatables?.get('excitedduration');
  if(table){
    const entry = typeof table.getByID === 'function' ? table.getByID(row) : table.rows?.[row];
    if(entry){
      const raw = entry.duration ?? entry.DURATION;
      const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
      if(Number.isFinite(n) && n >= 0) return n;
    }
  }
  return EXCITED_DURATION_FALLBACK_MS[row] ?? 0;
}

/** Minimal shape for client combat-mode helpers (avoids Creature import cycle). */
export type ClientCombatModeCreature = {
  clientCombatMode?: boolean;
  combatData?: {
    lastAttackTarget?: { isDead?: () => boolean } | null;
    lastAttemptedAttackTarget?: { isDead?: () => boolean } | null;
    lastSpellTarget?: { isDead?: () => boolean } | null;
    lastAttemptedSpellTarget?: { isDead?: () => boolean } | null;
    orderedAttacker?: { isDead?: () => boolean } | null;
  };
  combatRound?: {
    attackTarget?: { isDead?: () => boolean } | null;
    newAttackTarget?: { isDead?: () => boolean } | null;
  };
};

function isLivingCombatOid(
  target: { isDead?: () => boolean; destroyed?: boolean; serverDestroyed?: boolean } | null | undefined
): boolean {
  if(!target){
    return false;
  }
  // Both games look the target up by object id: one that has left the game
  // (destroyed, or walked out of the module) no longer counts.
  if(target.destroyed || target.serverDestroyed){
    return false;
  }
  if(typeof target.isDead === 'function' && target.isDead()){
    return false;
  }
  return true;
}

/**
 * UpdateCombatMode living-target checks (attack / spell / sticky oid).
 * Corpses fail GetDead and do not keep client combat mode active.
 */
export function hasLivingCombatTarget(
  creature: ClientCombatModeCreature | undefined | null,
  { ignoreSelfSpellTarget = false }: { ignoreSelfSpellTarget?: boolean } = {}
): boolean {
  if(!creature?.combatData){
    return false;
  }
  const data = creature.combatData;
  // Both games: a spell aimed at yourself (a medpac, a self buff) never turns
  // combat mode on; it only keeps it on once something else did.
  const spellTarget = (target: unknown) => !(ignoreSelfSpellTarget && target === creature) && isLivingCombatOid(target as any);
  if(isLivingCombatOid(data.lastAttackTarget)) return true;
  if(isLivingCombatOid(data.lastAttemptedAttackTarget)) return true;
  if(spellTarget(data.lastSpellTarget)) return true;
  if(spellTarget(data.lastAttemptedSpellTarget)) return true;
  if(isLivingCombatOid(creature.combatRound?.attackTarget)) return true;
  if(isLivingCombatOid(creature.combatRound?.newAttackTarget)) return true;
  return false;
}

type HeldTarget = {
  isDead?: () => boolean;
  isHostile?: (target?: any) => boolean;
  isLocked?: () => boolean;
  objectType?: number;
  destroyed?: boolean;
  serverDestroyed?: boolean;
};

/** What each party member was attacking when it stopped leading. */
const formerLeaderTargets = new WeakMap<object, HeldTarget>();

/** Called when the party changes leader: the one stepping back keeps the target it was attacking. */
export function rememberFormerLeaderTarget(creature: ClientCombatModeCreature | undefined | null): void {
  if(!creature) return;
  const target = creature.combatData?.lastAttackTarget as HeldTarget | null | undefined;
  if(target){
    formerLeaderTargets.set(creature, target);
  }else{
    formerLeaderTargets.delete(creature);
  }
}

/** What a party member was attacking when it last stopped leading, if that is still there. */
export function getFormerLeaderTarget(creature: object): HeldTarget | undefined {
  const target = formerLeaderTargets.get(creature);
  return target?.destroyed || target?.serverDestroyed ? undefined : target;
}

/**
 * Both games: once on, combat mode stays on while the member still has a
 * hostile creature or a locked door or container picked out. For the leader
 * that is the selected object, and the moment after a kill in which the next
 * target is being chosen counts too. Someone who has turned on the member also
 * holds it, unless they have since made peace.
 */
export function targetHoldsCombatMode(creature: ClientCombatModeCreature): boolean {
  const leader = creature === GameState.PartyManager.getCurrentPlayer?.();
  if(leader && GameState.GameObjectManager?.isTargetChanging?.()){
    return true;
  }
  const held = (leader
    ? GameState.CursorManager?.selectedObject
    : formerLeaderTargets.get(creature)) as HeldTarget | undefined;
  if(isLivingCombatOid(held)){
    if(held.isLocked?.()) return true;
    if(isCreature(held as any) && held.isHostile?.(creature)) return true;
  }
  const attacker = creature.combatData?.orderedAttacker as HeldTarget | null | undefined;
  return isLivingCombatOid(attacker) && !!attacker.isHostile?.(creature);
}

/**
 * (0/1).
 * Per-creature bit; when the creature is the controlled PC, also sets
 * client app combat_mode (camera + overlay ShowActionQueue).
 */
export function setClientCombatMode(
  creature: ClientCombatModeCreature | undefined | null,
  on: boolean
): void {
  if(!creature){
    return;
  }
  const next = !!on;
  creature.clientCombatMode = next;
  // : only the controlled PC updates + camera.
  if(creature === GameState.PartyManager.getCurrentPlayer?.()){
    FollowerCamera.setCombatCameraActive(next);
  }
}

/**
 * UpdateCombatMode (creature living-target path).
 * On while living attack/spell targets exist; off when none remain and
 * nothing else holds it.
 */
export function updateClientCombatMode(
  creature: ClientCombatModeCreature | undefined | null
): void {
  if(!creature){
    return;
  }
  if(creature.clientCombatMode
    ? hasLivingCombatTarget(creature)
    : hasLivingCombatTarget(creature, { ignoreSelfSpellTarget: true })){
    setClientCombatMode(creature, true);
    return;
  }
  if(creature.clientCombatMode && !targetHoldsCombatMode(creature)){
    setClientCombatMode(creature, false);
  }
}

/**
 * — controlled PC client combat-mode bit.
 */
export function getClientCombatMode(): boolean {
  const pc = GameState.PartyManager.getCurrentPlayer?.();
  return !!(pc as ClientCombatModeCreature | undefined)?.clientCombatMode;
}
