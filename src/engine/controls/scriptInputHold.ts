import { GameEngineType } from "@core/enums/engine/GameEngineType";

/** TSL: the script that brings in the hostile HK-47 aboard the Ebon Hawk takes the controls away for a moment. */
const HOLDING_SCRIPT = 'a_createhk47';
const HOLD_SECONDS = 1;

let left = 0;

/** Called for every script about to run. */
export function noteScriptRun(name: string | undefined, game: GameEngineType){
  if(game === GameEngineType.TSL && name?.toLowerCase().includes(HOLDING_SCRIPT)) left = HOLD_SECONDS;
}

/** Whether the controls are off now. */
export function isScriptInputHeld(): boolean {
  return left > 0;
}

/** Whether the controls are off this frame; counts the hold down. */
export function tickScriptInputHold(delta: number): boolean {
  if(left <= 0) return false;
  left -= delta;
  return true;
}
