/**
 * The numbers scripts keep on an object come back with it, whatever kind it is.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine';
import { GFFObject } from '@core/resource/GFFObject';
import { Door } from '@engine/module/door/Door';
import { Encounter } from '@engine/module/encounter/Encounter';
import { Placeable } from '@engine/module/Placeable';
import { Trigger } from '@engine/module/Trigger';
import { doorSerializer } from '@engine/module/serialization/DoorSerializer';
import { encounterSerializer } from '@engine/module/serialization/EncounterSerializer';
import { placeableSerializer } from '@engine/module/serialization/PlaceableSerializer';
import { SwVarTableSerializer } from '@engine/module/serialization/SwVarTableSerializer';
import { triggerSerializer } from '@engine/module/serialization/TriggerSerializer';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;
const kept = state.GameKey;
beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { state.GameKey = kept; jest.restoreAllMocks(); });

const kinds: [string, new () => any, any][] = [
  ['door', Door, doorSerializer],
  ['placeable', Placeable, placeableSerializer],
  ['trigger', Trigger, triggerSerializer],
  ['encounter', Encounter, encounterSerializer],
];

describe.each([[GameEngineType.KOTOR, 7], [GameEngineType.TSL, 31]] as const)('%s', (key, last) => {
  it.each(kinds)('%s', (_name, Kind, serializer) => {
    state.GameKey = key;
    const before = new Kind();
    before.setLocalNumber(3, 2);
    before.setLocalNumber(last, 200);
    before.setLocalBoolean(65, true);

    const gff = new GFFObject();
    SwVarTableSerializer.writeField(gff.RootNode, before);
    const after = new Kind();
    serializer.deserialize(after, new GFFObject(gff.getExportBuffer()));

    expect([after.getLocalNumber(3), after.getLocalNumber(last), after.getLocalBoolean(65)]).toEqual([2, 200, true]);
  });
});
