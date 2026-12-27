/**
 * Whether a trigger goes by the tag of its template or of the area's entry.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { ResourceLoader } from '@engine/loaders';
import { Trigger } from '@engine/module/Trigger';
import { GameState } from '@engine/runtime/GameState';

const before = GameState.GameKey;
afterEach(() => { GameState.GameKey = before; jest.restoreAllMocks(); });

function gff(tag: string, template?: string): GFFObject {
  const out = new GFFObject();
  out.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(tag);
  if(template) out.RootNode.addField(new GFFField(GFFDataType.RESREF, 'TemplateResRef')).setValue(template);
  return out;
}

describe('the tag of a trigger', () => {
  it.each([[GameEngineType.KOTOR, 'areatransition'], [GameEngineType.TSL, 'to_402']])('%s: %s', (game, tag) => {
    GameState.GameKey = game;
    Object.assign(GameState as any, { FactionManager: { factions: new Map() }, SWRuleSet: { portraits: [], traps: [] } });
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockReturnValue(gff('AreaTransition').getExportBuffer() as any);
    const trigger = new Trigger(gff('To_402', 'newtransition001'));
    for(const step of ['loadScripts', 'buildGeometry', 'initObjectsInside', 'loadTrap'] as const) jest.spyOn(trigger, step).mockImplementation((() => {}) as any);
    trigger.load();
    expect(trigger.getTag().toLowerCase()).toBe(tag);
  });
});
