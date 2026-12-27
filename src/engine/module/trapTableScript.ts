import type { ScriptHook } from "@core/enums/module/ScriptHook";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { getDefaultRuntimeContext } from "@engine/runtime/context";

/** A mined object that names no trap script of its own runs the one in its traps.2da row. */
export function applyTrapTableScript(target: GameObject, hook: ScriptHook): void {
  if(!target.trapFlag) return;
  const own = target.scriptResRefs[hook];
  if(own && own.toLowerCase() !== 'default') return;
  const script = getDefaultRuntimeContext().getTrapRow?.(target.trapType)?.trapscript;
  if(script && script !== '****') target.scriptResRefs[hook] = script;
}
