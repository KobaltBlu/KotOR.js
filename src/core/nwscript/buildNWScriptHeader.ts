import { NWScriptDataType } from '@core/enums/nwscript/NWScriptDataType';
import type { INWScriptDefAction } from '@core/interface/nwscript/INWScriptDefAction';
import type { NWScriptHeaderDeclaration } from '@core/nwscript/NWScriptHeaderDeclarations';

/**
 * The engine structures both games declare, in order. A structure's position is its type number in
 * compiled code (effect 0x10, event 0x11, location 0x12, talent 0x13), so the order is fixed.
 */
export const NWSCRIPT_ENGINE_STRUCTURES = ['effect', 'event', 'location', 'talent'] as const;

const TYPE_NAMES: Partial<Record<NWScriptDataType, string>> = {
  [NWScriptDataType.VOID]: 'void',
  [NWScriptDataType.INTEGER]: 'int',
  [NWScriptDataType.FLOAT]: 'float',
  [NWScriptDataType.STRING]: 'string',
  [NWScriptDataType.OBJECT]: 'object',
  [NWScriptDataType.EFFECT]: 'effect',
  [NWScriptDataType.EVENT]: 'event',
  [NWScriptDataType.LOCATION]: 'location',
  [NWScriptDataType.TALENT]: 'talent',
  [NWScriptDataType.VECTOR]: 'vector',
  [NWScriptDataType.ACTION]: 'action',
};

function typeName(type: NWScriptDataType, where: string): string {
  const name = TYPE_NAMES[type];
  if (!name) throw new Error(`${where}: no script type for data type ${type}`);
  return name;
}

function floatLiteral(value: number): string {
  const text = String(value);
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

function defaultLiteral(type: NWScriptDataType, value: number | string | number[], where: string): string {
  switch (type) {
    case NWScriptDataType.INTEGER:
      if (typeof value !== 'number' || !Number.isInteger(value)) break;
      return String(value);
    case NWScriptDataType.FLOAT:
      if (typeof value !== 'number') break;
      return floatLiteral(value);
    case NWScriptDataType.STRING:
      if (typeof value !== 'string') break;
      return JSON.stringify(value);
    case NWScriptDataType.OBJECT:
      // The definitions record OBJECT_SELF as 0 and OBJECT_INVALID as 1.
      if (value === 0) return 'OBJECT_SELF';
      if (value === 1) return 'OBJECT_INVALID';
      // Both games' SpeakOneLinerConversation defaults its object to OBJECT_TYPE_INVALID, an int.
      if (typeof value === 'number' && Number.isInteger(value)) return String(value);
      break;
    case NWScriptDataType.VECTOR:
      if (!Array.isArray(value) || value.length !== 3) break;
      return `[${value.map(floatLiteral).join(',')}]`;
  }
  throw new Error(`${where}: cannot write default ${JSON.stringify(value)} for data type ${type}`);
}

export interface NWScriptHeaderOptions {
  /** Declaration lines put before the actions, e.g. `int TRUE = 1;`. */
  constants?: readonly string[];
  /** Actions the game's header declares differently from their definition, by action number. */
  declarations?: Record<number, NWScriptHeaderDeclaration>;
}

/**
 * Writes an nwscript.nss-style header from the engine's action definitions, so a script can be
 * compiled without the game's own nwscript.nss. Each action is declared at its number (the number
 * a compiled call carries), with its argument types and defaults.
 */
export function buildNWScriptHeader(
  actions: Record<number, INWScriptDefAction>,
  { constants = [], declarations = {} }: NWScriptHeaderOptions = {},
): string {
  const lines: string[] = [];
  lines.push(`#define ENGINE_NUM_STRUCTURES ${NWSCRIPT_ENGINE_STRUCTURES.length}`);
  NWSCRIPT_ENGINE_STRUCTURES.forEach((name, index) => lines.push(`#define ENGINE_STRUCTURE_${index} ${name}`));
  lines.push(...constants);

  const count = Object.keys(actions).length;
  for (let id = 0; id < count; id++) {
    const where = `action ${id}`;
    if (!actions[id]) throw new Error(`${where} is missing: actions must be numbered 0 to ${count - 1} with no gaps`);
    const action = { ...actions[id], ...declarations[id] };
    const args = action.args.map((type, index) => {
      const declaration = `${typeName(type, where)} p${index}`;
      const value = action.defaults?.[index];
      return value === undefined || value === null
        ? declaration
        : `${declaration}=${defaultLiteral(type, value, `${where} (${action.name}) argument ${index}`)}`;
    });
    lines.push(`${typeName(action.type, where)} ${action.name}(${args.join(', ')});`);
  }
  return `${lines.join('\n')}\n`;
}
