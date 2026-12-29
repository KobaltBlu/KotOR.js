import type { GameObject } from "@engine/module/game-object/GameObject";
import { FeedbackOption } from "@engine/enums/engine/FeedbackOption";
import { TextSprite3DType } from "@engine/enums/engine/TextSprite3DType";
import { isCreature } from "@engine/module/guards/isCreature";
import { Floats, sharedVisuals } from "@engine/multiplayer/multiplayerRole";
import { TextSprite3D } from "@engine/render/TextSprite3D";
import { GameState } from "@engine/runtime/GameState";
import { tlkText } from "@engine/world/tlkTokens";

const NUMBER_MS = 1500;
const LEVEL_MS = 3000;
const STRREF_LEVEL = 32154;

function floatingNumbersOn(): boolean {
  return !!GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled?.(FeedbackOption.FloatingNumbers);
}

/**
 * Numbers over a target show for what the controlled character did.
 * DEBUG_COMBAT_FLOATY_ALL_ATTACKERS shows them for everyone.
 */
export function showsNumbersFor(source: GameObject | undefined): boolean {
  if(!source || !floatingNumbersOn()) return false;
  if(GameState.DEBUG_COMBAT_FLOATY_ALL_ATTACKERS) return true;
  const player = GameState.PartyManager?.getCurrentPlayer?.();
  return !!player && source === player;
}

/**
 * Damage the controlled character did, before the difficulty setting. Doors
 * and placeables show a 0 too; a creature that takes nothing shows no number.
 */
export function floatDamageDone(target: GameObject | undefined, creator: GameObject | undefined, amount: number){
  if(!target) return;
  sharedVisuals()?.float(target, Floats.Done, creator, amount);
  if(!showsNumbersFor(creator)) return;
  if(amount <= 0 && isCreature(target)) return;
  TextSprite3D.CreateOnObject(target, String(amount), TextSprite3DType.HOSTILE, NUMBER_MS);
}

/** A word over the target in place of a number, such as a miss by the controlled character. */
export function floatWord(target: GameObject | undefined, attacker: GameObject | undefined, strRef: number, spare = ''){
  if(!target) return;
  sharedVisuals()?.float(target, Floats.Word, attacker, strRef);
  if(!showsNumbersFor(attacker)) return;
  const word = tlkText(strRef) || spare;
  if(word) TextSprite3D.CreateOnObject(target, word, TextSprite3DType.NEUTRAL, NUMBER_MS);
}

/** Damage the controlled character takes from anyone else, as it reaches their own vitality. */
export function floatDamageTaken(target: GameObject | undefined, creator: GameObject | undefined, amount: number){
  if(!target) return;
  sharedVisuals()?.float(target, Floats.Taken, creator, amount);
  if(!floatingNumbersOn()) return;
  if(creator === target || target !== GameState.PartyManager?.getCurrentPlayer?.()) return;
  TextSprite3D.CreateOnObject(target, String(amount), TextSprite3DType.HOSTILE, NUMBER_MS);
}

/** Healing of anyone in the party, or of the selected target. */
export function floatHealing(target: GameObject | undefined, amount: number){
  if(!target) return;
  sharedVisuals()?.float(target, Floats.Healed, undefined, amount);
  if(!floatingNumbersOn()) return;
  const inParty = GameState.PartyManager?.party?.some((member) => member === target);
  if(!inParty && GameState.CursorManager?.selectedObject !== target) return;
  TextSprite3D.CreateOnObject(target, String(amount), TextSprite3DType.FRIENDLY, NUMBER_MS);
}

export function floatLevel(target: GameObject | undefined, level: number){
  if(!target || !floatingNumbersOn()) return;
  TextSprite3D.CreateOnObject(target, `${tlkText(STRREF_LEVEL)} ${level}`, TextSprite3DType.LEVEL, LEVEL_MS);
}
