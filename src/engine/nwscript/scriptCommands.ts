import type { NWScriptInstruction } from "@core/nwscript/NWScriptInstruction";
import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";

/** `value` is what the command answered. `refused` means the caller would not take the order. */
export type ScriptCommandListener = (
  script: NWScriptInstance, instruction: NWScriptInstruction, args: any[], value: any, refused: boolean,
) => void;

/** Who is told of every engine command a script has just given. Nobody, unless something is recording. */
export const scriptCommands: { listener: ScriptCommandListener | null } = { listener: null };
