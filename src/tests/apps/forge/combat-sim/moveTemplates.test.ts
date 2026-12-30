/**
 * What the workshop writes has to compile, for both games.
 * @jest-environment node
 */
import { beforeAll, describe, expect, test } from '@jest/globals';
import type { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import { NWScriptCompiler } from '@core/nwscript/compiler/NWScriptCompiler';
import { moveFromTemplate, namesFor, MOVE_SHAPES, type MoveKind, type MoveShape } from '@apps/forge/combat-sim/moveTemplates';
import { insertStep, placeForStep } from '@apps/forge/combat-sim/scriptParts';
import { STEP_FORMS, stepProblem, writeStep, type ScriptStep, type StepKind } from '@apps/forge/combat-sim/scriptSteps';
import { nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';

const SHAPES = Object.keys(MOVE_SHAPES) as MoveShape[];
const names = namesFor('Shock Test');

/** The header made for tests lacks most of the game's constants, so those a script uses are given to it here. */
function withConstants(source: string): string {
  const used = new Set(source.match(/\b(?:ANIMATION|BODY|CREATURE|DAMAGE|DURATION|REPUTATION|SHAPE|VFX)_\w+/g));
  return `${[...used].map((name) => `int ${name} = 1;`).join('\n')}\n${source}`;
}

function errorsIn(parser: NWScriptParser, source: string): string[] {
  parser.parseScript(withConstants(source));
  if (parser.errors.length) return parser.errors.map((error: any) => String(error.message ?? error));
  const compiler = new NWScriptCompiler(parser.program as any, { target: 'retail' });
  compiler.compile();
  return compiler.errors.map((error: any) => String(error.message ?? error));
}

describe.each(['k1', 'k2'] as const)('in %s', (game) => {
  let parser: NWScriptParser;
  beforeAll(() => { parser = nwscriptHeaderParser(game); });

  test.each(SHAPES.flatMap((shape) => (['attack', 'power'] as MoveKind[]).map((kind) => [kind, shape] as const)))('a new %s, %s, compiles', (kind, shape) => {
    expect(errorsIn(parser, moveFromTemplate(kind, shape, names))).toEqual([]);
  });

  test.each(Object.keys(STEP_FORMS) as StepKind[])('a %s step compiles, now or later, on one or on all near', (kind) => {
    const source = moveFromTemplate('attack', 'single', names);
    const place = placeForStep(source, { function: names.start })!;
    const { what = '', amount = 0, seconds = 0 } = STEP_FORMS[kind];
    for (const near of [0, 4]) {
      for (const after of [0, 1.25]) {
        const { line, helper } = writeStep({ kind, on: place.objects[0], near, after, what, amount, seconds });
        expect(errorsIn(parser, insertStep(source, place, [line], helper))).toEqual([]);
      }
    }
  });
});

test('names suit the game’s file names and the script', () => {
  expect(names).toEqual({ title: 'Shock Test', script: 'shock_test', start: 'StartShockTest', prefix: 'SHOCK_TEST' });
  expect(namesFor('The Very Long Storm of Malak').script).toBe('theverylongstorm');
  expect(namesFor('2 Fast!').start).toBe('StartMove2Fast');
  expect(namesFor('!!').script).toBe('');
});

describe('a step', () => {
  const step: ScriptStep = { kind: 'damage', on: 'oTarget', near: 0, after: 0, what: 'DAMAGE_TYPE_UNIVERSAL', amount: 10, seconds: 0 };

  test('is written as plain script', () => {
    expect(writeStep(step).line).toBe('ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(10), oTarget);');
    expect(writeStep({ ...step, after: 2 }).line).toBe('DelayCommand(2.0, ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectDamage(10), oTarget));');
  });

  test('says what is wrong with it', () => {
    expect(stepProblem(step)).toBeUndefined();
    expect(stepProblem({ ...step, amount: 0 })).toContain('amount');
    expect(stepProblem({ ...step, kind: 'stun', seconds: 0 })).toContain('longer than 0');
    expect(stepProblem({ ...step, kind: 'sound', what: 'a"); Bad(' })).toContain('name of a file');
  });
});
