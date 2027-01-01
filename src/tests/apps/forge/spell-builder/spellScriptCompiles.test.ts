/**
 * What the Spell Builder writes has to compile, for both games.
 * @jest-environment node
 */
import { beforeAll, describe, expect, test } from '@jest/globals';
import type { NWScriptParser } from '@core/nwscript/compiler/NWScriptParser';
import type { EffectPlace } from '@apps/forge/spell-builder/effectLine';
import { canBeSaved, deedsOf, movedTo, type LayerKind, type SpellLayer } from '@apps/forge/spell-builder/spell';
import { writeOwnScript, writeSpellScript } from '@apps/forge/spell-builder/writeSpellScript';
import { errorsIn, nwscriptHeaderParser } from '@/tests/helpers/nwscriptHeader';

const WHAT: Partial<Record<LayerKind, string>> = {
  effect: 'VFX_IMP_STUN', beam: 'VFX_BEAM_COLD_RAY', sound: 'v_imp_ltng', animation: 'ANIMATION_LOOPING_SPASM', damage: 'DAMAGE_TYPE_FIRE', code: 'MyCode',
};
const placesFor = (kind: LayerKind): EffectPlace[] => (kind === 'effect' ? ['target', 'caster', 'ground', 'near']
  : kind === 'beam' ? ['target', 'near'] : kind === 'sound' || kind === 'animation' ? ['target', 'caster'] : ['target', 'caster', 'near']);

/** A layer in every way it can be: now or later, once or often, with a save or none, at once or as a ripple. */
function everyWay(kind: LayerKind): SpellLayer[] {
  const lasts = !['sound', 'damage', 'heal', 'code'].includes(kind);
  const layers: SpellLayer[] = [];
  for (const on of placesFor(kind)) for (const at of [0, 0.5]) for (const isRepeated of [false, true]) for (const speed of [undefined, 8]) for (const save of [undefined, 'reflex'] as const) {
    const layer = movedTo<SpellLayer>({
      id: layers.length, kind, what: WHAT[kind] ?? kind, on, at,
      ...(lasts ? { seconds: 2 } : {}),
      ...(kind === 'damage' || kind === 'heal' ? { amount: 7 } : {}),
      ...(isRepeated ? { repeats: { times: 3, every: 0.5 } } : {}),
    }, on);
    if (save && !canBeSaved(layer)) continue;
    if (layer.near) Object.assign(layer.near, { speed, spares: isRepeated });
    layers.push({ ...layer, save });
    if (on === 'ground') layers.push({ ...layer, id: layers.length, under: 'caster' });
    if (layer.near) layers.push({ ...layer, id: layers.length, near: { ...layer.near, who: 'everyone' } });
  }
  return layers;
}

describe.each(['k1', 'k2'] as const)('in %s', (game) => {
  const KINDS: LayerKind[] = ['effect', 'beam', 'sound', 'animation', ...deedsOf(game)];
  let parser: NWScriptParser;
  beforeAll(() => { parser = nwscriptHeaderParser(game); });
  const compile = (layers: SpellLayer[]) => {
    const spell = { name: '2nd Test', layers };
    const own = writeOwnScript(spell);
    return errorsIn(parser, writeSpellScript(spell).replace(/#include "\w+"/, own));
  };

  test.each(KINDS)('%s compiles in every way it can be', (kind) => {
    const layers = everyWay(kind);
    for (const layer of layers) expect([layer, compile([layer])]).toEqual([layer, []]);
    expect(compile(layers)).toEqual([]);
  });

  test('a spell of everything compiles', () => {
    expect(compile(KINDS.flatMap(everyWay))).toEqual([]);
  });
});
