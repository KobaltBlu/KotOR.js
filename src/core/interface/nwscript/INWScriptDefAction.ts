import type { NWScriptDataType } from "@core/enums/nwscript/NWScriptDataType";

/**
 * INWScriptDefAction interface.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file INWScriptDefAction.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 * @interface
 */
export interface INWScriptDefAction {
  comment: string,
  name: string,
  type: NWScriptDataType,
  args: NWScriptDataType[],
  /**
   * Default value of each argument, or null where it has none: a number for int, float and
   * object (OBJECT_SELF = 0, OBJECT_INVALID = 1), a string, or [x, y, z] for a vector.
   */
  defaults?: (number | string | number[] | null)[],
  /**
   * How many of the last arguments a compiled call may leave out. The command
   * then takes only the arguments the call says it passed.
   */
  optionalArgs?: number,
  /** Runtime action body; `this` is an NWScriptInstance in the engine VM. */
  action?: (this: any, ...args: any[]) => any
};
