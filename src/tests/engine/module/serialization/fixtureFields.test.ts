/**
 * Lock, light, mine and tint values of doors and containers, and map notes, over a save.
 * @jest-environment node
 */
import '@engine/module';
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { Door } from '@engine/module/door/Door';
import { Placeable } from '@engine/module/Placeable';
import { Sound } from '@engine/module/Sound';
import { Waypoint } from '@engine/module/Waypoint';
import { ScriptHook } from '@core/enums/module/ScriptHook';
import { doorSerializer } from '@engine/module/serialization/DoorSerializer';
import { placeableSerializer } from '@engine/module/serialization/PlaceableSerializer';
import { waypointSerializer } from '@engine/module/serialization/WaypointSerializer';

const cases: [string, new (gff: GFFObject) => any, any][] = [
  ['door', Door, doorSerializer],
  ['placeable', Placeable, placeableSerializer],
];

describe.each(cases)('a %s', (_name, Kind, serializer) => {
  const reload = (object: any, gameKey: 'k1' | 'k2') => {
    const gff = serializer.serialize(object, { gameKey });
    const loaded = new Kind(gff);
    serializer.deserialize(loaded, gff);
    return { gff, loaded };
  };

  it('keeps its lock, mine and tint values in TSL', () => {
    const object = new Kind(new GFFObject());
    Object.assign(object, { lockable: true, trapDisarmDC: 31, disarmDC: 15, notBlastable: true, ownerDemolitions: 7, useTweakColor: true, tweakColor: 0x80ff10 });
    const { loaded } = reload(object, 'k2');
    expect(loaded).toMatchObject({ lockable: true, disarmDC: 31, notBlastable: true, ownerDemolitions: 7, useTweakColor: true, tweakColor: 0x80ff10 });
  });

  it('keeps its lock and mine values in KotOR, which has no such tint', () => {
    const object = new Kind(new GFFObject());
    Object.assign(object, { lockable: true, disarmDC: 15 });
    const { gff, loaded } = reload(object, 'k1');
    expect(loaded).toMatchObject({ lockable: true, disarmDC: 15 });
    expect(gff.RootNode.hasField('TweakColor')).toBe(false);
  });

  it('runs no heartbeat script once destroyed', () => {
    const object = new Kind(new GFFObject());
    const run = jest.fn();
    object.scripts[ScriptHook.DoorOnHeartbeat] = object.scripts[ScriptHook.PlaceableOnHeartbeat] = { run };
    object.canProcessHeartbeat = () => true;
    object.pcLevelAtSpawn = 1;
    object.currentHP = 5;
    object.triggerHeartbeat();
    object.currentHP = 0;
    object.triggerHeartbeat();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

it('a waypoint without a note text is no map note', () => {
  const load = (withText: boolean) => {
    const gff = new GFFObject();
    gff.RootNode.addField(new GFFField(GFFDataType.BYTE, 'HasMapNote')).setValue(1);
    if(withText) gff.RootNode.addField(new GFFField(GFFDataType.CEXOLOCSTRING, 'MapNote'));
    const waypoint = new Waypoint(gff);
    waypointSerializer.deserialize(waypoint, gff);
    return !!waypoint.hasMapNote;
  };
  expect([load(true), load(false)]).toEqual([true, false]);
});

it('a sound with no settings of its own is heard from where it stands', () => {
  const { positional, volume, minDistance, maxDistance } = new Sound(new GFFObject());
  expect([positional, volume, minDistance, maxDistance]).toEqual([true, 127, 10, 20]);
});
