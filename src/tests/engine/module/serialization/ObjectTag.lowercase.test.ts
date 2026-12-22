/**
 * Object tags are lowercased on load, as the game does. Scripts compare
 * GetTag() with lowercase literals: the Taris Sith base trigger checks
 * GetTag(oEntering) == "t3m4" while T3-M4's template tag is "T3M4".
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: { RegisterObject: jest.fn() },
    FactionManager: { factions: new Map() },
    AppearanceManager: { GetDoorAppearanceById: (): undefined => undefined },
    SWRuleSet: { portraits: [] as any[] },
  },
}));

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { Door } from '@engine/module/door/Door';
import { Waypoint } from '@engine/module/Waypoint';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFField } from '@core/resource/GFFField';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { doorSerializer } from '@engine/module/serialization/DoorSerializer';
import { waypointSerializer } from '@engine/module/serialization/WaypointSerializer';
import { itemSerializer } from '@engine/module/serialization/ItemSerializer';
import { readTag } from '@engine/module/serialization/gffHelpers';

function gffWithTag(tag: string, objectId: number): GFFObject {
  const gff = new GFFObject();
  gff.RootNode.addField(new GFFField(GFFDataType.DWORD, 'ObjectId')).setValue(objectId);
  gff.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'Tag')).setValue(tag);
  return gff;
}

describe('object tags on load', () => {
  it('readTag lowercases and defaults to empty', () => {
    expect(readTag(gffWithTag('T3M4', 1).RootNode)).toBe('t3m4');
    expect(readTag(new GFFObject().RootNode)).toBe('');
  });

  it('a door tag is lowercased', () => {
    const door = new Door(gffWithTag('Tar02_SithDoor', 0x3003));
    doorSerializer.deserialize(door, door.template);
    expect(door.tag).toBe('tar02_sithdoor');
  });

  it('a waypoint tag is lowercased', () => {
    const wp = new Waypoint(gffWithTag('WP_Entry', 0x1001));
    waypointSerializer.deserialize(wp, wp.template);
    expect(wp.tag).toBe('wp_entry');
  });

  it('an item tag is lowercased and keeps the null-byte trim', () => {
    const gff = gffWithTag('G_W_BlstrPstl001\0junk', 0x5005);
    gff.RootNode.addField(new GFFField(GFFDataType.INT, 'BaseItem')).setValue(1);
    const item: any = { template: gff };
    itemSerializer.deserialize(item, gff);
    expect(item.tag).toBe('g_w_blstrpstl001');
  });
});
