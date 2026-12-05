import type { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";

/**
 * Whether a SignalEvent target means the module. Scripts get the module from
 * GetModule(); module event scripts also reach it through OBJECT_SELF, which
 * the area stands in for while they run.
 */
export function isModuleSignalTarget(
  instance: Pick<NWScriptInstance, 'moduleSelf' | 'caller'>,
  target: unknown,
  module: unknown,
): boolean {
  if(!module){ return false; }
  if(target === module){ return true; }
  return !!instance?.moduleSelf && target !== undefined && target === instance.caller;
}
