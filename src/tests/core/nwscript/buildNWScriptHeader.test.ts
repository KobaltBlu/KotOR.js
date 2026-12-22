/**
 * The header written from action definitions: what each action is declared as, at which number.
 * @jest-environment node
 */
import { describe, expect, test } from '@jest/globals';
import { NWScriptDataType as T } from '@core/enums/nwscript/NWScriptDataType';
import type { INWScriptDefAction } from '@core/interface/nwscript/INWScriptDefAction';
import { buildNWScriptHeader } from '@core/nwscript/buildNWScriptHeader';
import { NWSCRIPT_HEADER_DECLARATIONS } from '@core/nwscript/NWScriptHeaderDeclarations';
import { compileWith, nwscriptActions, quietParser } from '@/tests/helpers/nwscriptHeader';

function def(name: string, type: T, args: T[] = [], defaults?: INWScriptDefAction['defaults']): INWScriptDefAction {
  return { comment: '', name, type, args, defaults };
}

/** The header's lines after the engine structure defines and constants. */
function actionLines(header: string): string[] {
  return header.trim().split('\n').filter((line) => !line.startsWith('#') && line.includes('('));
}

describe('buildNWScriptHeader', () => {
  test('declares the four engine structures in the order that gives their type numbers', () => {
    const header = buildNWScriptHeader({ 0: def('A', T.VOID) });
    expect(header).toContain('#define ENGINE_NUM_STRUCTURES 4\n');
    expect(header).toContain('#define ENGINE_STRUCTURE_0 effect\n#define ENGINE_STRUCTURE_1 event\n'
      + '#define ENGINE_STRUCTURE_2 location\n#define ENGINE_STRUCTURE_3 talent\n');
  });

  test('declares each action at its number, so a call carries that number', () => {
    const header = buildNWScriptHeader({ 0: def('Zero', T.VOID), 1: def('One', T.VOID), 2: def('Two', T.VOID, [T.INTEGER]) });
    const parser = quietParser(header);
    expect(parser.engine_actions.map((a: any) => [a.index, a.name])).toEqual([[0, 'Zero'], [1, 'One'], [2, 'Two']]);
    // ACTION (0x05), type 0x00, action number 2 (two bytes), one argument.
    const { ncs, errors } = compileWith(parser.clone(), 'void main() {\n  Two(7);\n}\n');
    expect(errors).toEqual([]);
    expect(Buffer.from(ncs).toString('hex')).toContain('0500000201');
  });

  test('refuses actions with a gap in their numbers', () => {
    expect(() => buildNWScriptHeader({ 0: def('A', T.VOID), 2: def('C', T.VOID) })).toThrow('action 1 is missing');
  });

  test('writes defaults the way the parser reads them back', () => {
    const header = buildNWScriptHeader({
      0: def('Defaults', T.VOID,
        [T.INTEGER, T.FLOAT, T.FLOAT, T.STRING, T.OBJECT, T.OBJECT, T.OBJECT, T.VECTOR, T.INTEGER],
        [-1, 18, 0.5, 'say "hi"', 0, 1, 32767, [0, 1.5, -2], null]),
    }, { constants: ['int TRUE = 1;'] });
    expect(actionLines(header)).toEqual([
      'void Defaults(int p0=-1, float p1=18.0, float p2=0.5, string p3="say \\"hi\\"", object p4=OBJECT_SELF, '
        + 'object p5=OBJECT_INVALID, object p6=32767, vector p7=[0.0,1.5,-2.0], int p8);',
    ]);
    expect(header).toContain('int TRUE = 1;\n');
    const action = quietParser(header).engine_actions[0];
    expect(action.arguments).toHaveLength(9);
    expect(action.arguments[8].value).toBeUndefined();
  });

  test('refuses a default it cannot write for its type', () => {
    expect(() => buildNWScriptHeader({ 0: def('Bad', T.VOID, [T.INTEGER], [0.5]) })).toThrow('action 0 (Bad) argument 0');
  });

  test('a declaration replaces the type, arguments or defaults of its action only', () => {
    const header = buildNWScriptHeader(
      { 0: def('Keep', T.INTEGER, [T.OBJECT]), 1: def('Change', T.STRING, [T.OBJECT]) },
      { declarations: { 1: { type: T.INTEGER, args: [] } } },
    );
    expect(actionLines(header)).toEqual(['int Keep(object p0);', 'int Change();']);
  });
});

describe('NWSCRIPT_HEADER_DECLARATIONS', () => {
  test.each(['k1', 'k2'] as const)(
    'every %s entry differs from the action definition it replaces',
    (game) => {
      const actions = nwscriptActions(game);
      const stale = Object.entries(NWSCRIPT_HEADER_DECLARATIONS[game]).filter(([id, declaration]) => {
        const action = actions[Number(id)];
        return Object.entries(declaration).every(([key, value]) =>
          JSON.stringify((action as any)[key] ?? (key === 'defaults' ? [] : undefined)) === JSON.stringify(value));
      });
      // An entry equal to its definition is left over from a fixed definition: remove it.
      expect(stale.map(([id]) => Number(id))).toEqual([]);
    },
  );
});
