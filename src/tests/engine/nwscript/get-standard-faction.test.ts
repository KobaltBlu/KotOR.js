/**
 * @jest-environment node
 *
 * GetStandardFaction returns the faction id of creatures, doors, encounters,
 * placeables and triggers. Taris' North Apartments torture trigger
 * (k_ptar_sithat_en) only restarts the interrogation while the troopers are
 * not hostile (faction 1); reading -1 for everyone replayed it mid-fight.
 */
import { describe, expect, it } from "@jest/globals";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { getStandardFaction, INVALID_STANDARD_FACTION } from "@engine/nwscript/get-standard-faction";

function obj(objectType: number, props: any = {}): any {
  return { objectType, factionId: 0, faction: undefined, ...props };
}

describe('getStandardFaction', () => {
  it.each([
    ['creature', GameObjectType.Creature],
    ['door', GameObjectType.Door],
    ['encounter', GameObjectType.Encounter],
    ['placeable', GameObjectType.Placeable],
    ['trigger', GameObjectType.Trigger],
  ])('returns the faction id of a %s', (_name, type) => {
    expect(getStandardFaction(obj(type, { factionId: 1, faction: { id: 1 } }))).toBe(1);
  });

  it('prefers the live faction over a stale factionId', () => {
    // ChangeFaction swaps the faction object only.
    expect(getStandardFaction(obj(GameObjectType.Creature, { factionId: 5, faction: { id: 1 } }))).toBe(1);
  });

  it('falls back to factionId when no faction object is bound', () => {
    expect(getStandardFaction(obj(GameObjectType.Placeable, { factionId: 2 }))).toBe(2);
  });

  it('returns ids outside the standard range unchanged', () => {
    expect(getStandardFaction(obj(GameObjectType.Creature, { faction: { id: 12 } }))).toBe(12);
    expect(getStandardFaction(obj(GameObjectType.Creature, { faction: { id: 0 } }))).toBe(0);
  });

  it('returns INVALID_STANDARD_FACTION for OBJECT_INVALID', () => {
    expect(getStandardFaction(undefined)).toBe(INVALID_STANDARD_FACTION);
  });

  it.each([
    ['item', GameObjectType.Item],
    ['waypoint', GameObjectType.Waypoint],
    ['sound', GameObjectType.Sound],
  ])('returns INVALID_STANDARD_FACTION for a %s', (_name, type) => {
    expect(getStandardFaction(obj(type, { factionId: 1, faction: { id: 1 } }))).toBe(INVALID_STANDARD_FACTION);
  });
});
