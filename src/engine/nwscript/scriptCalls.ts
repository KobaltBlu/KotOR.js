import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";

export const GET_NEXT_PC = 549;
export const TAKE_GOLD_FROM_CREATURE = 444;

/** Whether the compiled script has a call to this script command anywhere in it. */
export function callsCommand(script: { instructions?: Map<number, NWScriptInstruction> } | undefined, command: number): boolean {
  for(const { action } of script?.instructions?.values() ?? []) if(action === command) return true;
  return false;
}
