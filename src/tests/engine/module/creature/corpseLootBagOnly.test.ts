/**
 * The dead are looted only through their body bag, which takes just the
 * droppable items and gold. A Sith trooper on the Endar Spire dies holding a
 * non-droppable one-damage blaster and spawns no bag: its corpse must not open
 * as a container showing that blaster. Nor is the corpse selectable: a
 * creature spawned from a template is not selectable when dead unless a
 * script says so (SetIsDestroyable's bSelectableWhenDead).
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/render/sceneNode', () => ({ isSceneNode: () => false }));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/rules/SWBodyBag', () => ({ SWBodyBag: class {} }));
jest.mock('@engine/module/Placeable', () => ({ Placeable: class {} }));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class {} }));
jest.mock('@engine/module/guards/isEncounter', () => ({ isEncounter: () => false }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: () => false }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({}) }));

import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';

const blaster = { tag: 'end_1damblast', isDropable: () => false };

function makeCorpse(opts: { dead?: boolean; retained?: boolean; bag?: any } = {}){
  return {
    isDead: () => opts.dead ?? true,
    isRetainedCorpse: !!opts.retained,
    isHostile: () => true,
    isDeadSelectable: true,
    getBodyBagPlaceable: () => opts.bag,
    inventory: [blaster],
    equipment: { RIGHTHAND: blaster },
    gold: 0,
  } as any;
}

describe('corpse looting', () => {
  it('a dead hostile with no body bag has nothing to loot', () => {
    const corpse = makeCorpse();
    expect(new CreatureDeathCorpseService(corpse).canLootAsCorpse({} as any)).toBe(false);
  });

  it('a retained corpse with no body bag has nothing to loot', () => {
    const corpse = makeCorpse({ dead: false, retained: true });
    expect(new CreatureDeathCorpseService(corpse).canLootAsCorpse({} as any)).toBe(false);
  });

  it('a corpse with a body bag is looted through it', () => {
    const corpse = makeCorpse({ bag: { destroyed: false } });
    expect(new CreatureDeathCorpseService(corpse).canLootAsCorpse({} as any)).toBe(true);
  });

  it('a destroyed (emptied) body bag leaves nothing to loot', () => {
    const corpse = makeCorpse({ bag: { destroyed: true } });
    expect(new CreatureDeathCorpseService(corpse).canLootAsCorpse({} as any)).toBe(false);
  });

  it('a new object is not selectable when dead (templates never set it)', () => {
    const src = fs.readFileSync(srcPath('engine', 'module', 'game-object', 'GameObject.ts'), 'utf8');
    expect(src).toMatch(/isDeadSelectable: boolean = false;/);
  });

  it('the living are never looted as corpses', () => {
    const living = makeCorpse({ dead: false, bag: { destroyed: false } });
    expect(new CreatureDeathCorpseService(living).canLootAsCorpse({} as any)).toBe(false);
  });
});
