/**
 * A creature fresh from its blueprint gets its maximum vitality from base
 * vitality + level x (Constitution modifier + toughness feats); the
 * blueprint's stored maximum is not used: a level 16 creature with base 250
 * and Con 16 spawns with 298 whatever maximum its blueprint stores.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { blueprintMaxHitPoints } from '@engine/rules/hit-point-bonus';
import { applyBlueprintMaxHitPoints } from '@engine/module/serialization/CreatureSerializer';

const feats = (...ids: number[]) => (id: number) => ids.includes(id);

describe('blueprintMaxHitPoints', () => {
  it('is base + level x Constitution modifier', () => {
    expect(blueprintMaxHitPoints(250, 16, 16, feats(), GameEngineType.KOTOR)).toBe(298);
  });

  it('adds the toughness feats for every level', () => {
    expect(blueprintMaxHitPoints(100, 10, 12, feats(84), GameEngineType.KOTOR)).toBe(120);
    expect(blueprintMaxHitPoints(100, 10, 10, feats(206), GameEngineType.TSL)).toBe(350);
  });

  it('never drops below one point per level plus the feat bonus', () => {
    expect(blueprintMaxHitPoints(2, 5, 6, feats(), GameEngineType.KOTOR)).toBe(5);
    expect(blueprintMaxHitPoints(2, 5, 6, feats(84), GameEngineType.KOTOR)).toBe(10);
  });
});

function blueprint(fields: Record<string, number>): GFFObject {
  const gff = new GFFObject();
  for(const [label, value] of Object.entries(fields)){
    gff.RootNode.addField(new GFFField(GFFDataType.SHORT, label)).setValue(value);
  }
  return gff;
}

function creature(): any {
  return { isPC: 0, hitPoints: 250, con: 16, maxHitPoints: 398, classes: [{ level: 16 }], feats: [] };
}

describe('applyBlueprintMaxHitPoints', () => {
  it('works the maximum out for a creature fresh from its blueprint', () => {
    const target = creature();
    applyBlueprintMaxHitPoints(target, blueprint({ HitPoints: 250, MaxHitPoints: 398 }).RootNode, { gameKey: 'k1' });
    expect(target.maxHitPoints).toBe(298);
  });

  it('keeps the saved maximum of a creature from a saved game', () => {
    const target = creature();
    applyBlueprintMaxHitPoints(target, blueprint({ HitPoints: 250, MaxHitPoints: 398, ObjectId: 7 }).RootNode, { gameKey: 'k1' });
    expect(target.maxHitPoints).toBe(398);
  });

  it('leaves the player alone', () => {
    const target = { ...creature(), isPC: 1 };
    applyBlueprintMaxHitPoints(target, blueprint({ HitPoints: 250, MaxHitPoints: 398 }).RootNode, { gameKey: 'k1' });
    expect(target.maxHitPoints).toBe(398);
  });
});
