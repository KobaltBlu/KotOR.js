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

/**
 * The object whose local booleans / numbers a Get/SetLocal* call reads or writes.
 * In a module event script OBJECT_SELF is the module, whose locals are its own
 * and separate from the area's; here the area stands in as the caller, so map it
 * back to the module. Area OnEnter scripts that use the same local index as the
 * module's OnModLoad (manm26aa: both gate on local boolean 9) depend on this.
 */
export function moduleLocalTarget<T>(
  instance: Pick<NWScriptInstance, 'moduleSelf' | 'caller'>,
  target: T,
  module: unknown,
): T {
  if(module && instance?.moduleSelf && target !== undefined && target === instance.caller){
    return module as T;
  }
  return target;
}
