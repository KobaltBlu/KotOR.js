/**
 * The level-up overview shows the level being taken, and the feat screen says
 * why it will not close while feats can still be picked.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { CreatureClass } from '@engine/combat/CreatureClass';
import { CharGenFeats } from '@engine/games/kotor/menu/CharGenFeats';
import { CharGenMain } from '@engine/games/kotor/menu/CharGenMain';
import { GameMenu } from '@engine/gui';
import { LevelUpManager } from '@engine/managers/LevelUpManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { Creature } from '@engine/module/creature/Creature';
import { GameState } from '@engine/runtime/GameState';
import { createEmptyDraft, createEmptyLevelStatRecord, LevelUpAbilityIndex } from '@engine/rules/levelUp';

const G = GameState as any;
beforeEach(() => {
  G.GameKey = GameEngineType.KOTOR;
  G.PartyManager = PartyManager;
  PartyManager.SwitchedPlayerNPC = -1;
  G.SWRuleSet = { feats: [], spells: [], creatureSizes: [], creatureAppearances: [] };
  LevelUpManager.clear();
});

describe('level-up overview', () => {
  /** A level 3 Soldier (10 vitality a level) with 13 Constitution, about to reach level 4. */
  function levelling(){
    const cls = new CreatureClass(-1);
    Object.assign(cls, {
      id: 0, hitdie: 10, forcedie: 0, level: 3,
      savingThrows: [2, 3, 3, 4].map((fortsave, i) => ({ level: i + 1, fortsave, refsave: i >> 1, willsave: i >> 1 })),
      acbonuses: [0, 0, 0, 0, 2],
    });
    const creature = new Creature();
    Object.assign(creature, {
      str: 14, dex: 13, con: 13, int: 10, wis: 10, cha: 10, hitPoints: 30, isPC: 1, classes: [cls], feats: [],
      levelStats: [1, 2, 3].map(() => ({ ...createEmptyLevelStatRecord(), hpChange: 10 })),
    });
    const draft = createEmptyDraft();
    Object.assign(draft, { classId: 0, newClassLevel: 4, newTotalLevel: 4, hpChange: 10, hasAbilityStep: true, attributeIndex: LevelUpAbilityIndex.CON });
    Object.assign(LevelUpManager, { creature, draft, active: true, abilityStepDone: false });
    const menu: any = Object.create(CharGenMain.prototype);
    menu.levelUpMode = true;
    for(const name of ['CON_AB_LBL', 'LBL_VIT', 'LBL_DEF', 'NEW_FORT_LBL']) menu[name] = { text: '', setText(text: string){ this.text = text; } };
    const shown = () => { menu.updateAttributes(); return ['CON_AB_LBL', 'LBL_VIT', 'LBL_DEF', 'NEW_FORT_LBL'].map((name) => +menu[name].text); };
    return { creature, cls, shown };
  }

  it('shows the new level, and the ability point once it is spent', () => {
    const { creature, cls, shown } = levelling();
    const before = [creature.con, creature.getMaxHP(), creature.getAC(), creature.getFortitudeSave()];
    expect(before).toEqual([13, 33, 11, 4]);

    // Level 4: one more hit die and Constitution bonus, a better defense and save.
    expect(shown()).toEqual([13, 44, 13, 5]);
    LevelUpManager.abilityStepDone = true;
    // Constitution 14 counts for all four levels.
    expect(shown()).toEqual([14, 48, 13, 6]);

    expect([creature.con, creature.getMaxHP(), creature.getAC(), creature.getFortitudeSave()]).toEqual(before);
    expect([cls.level, creature.levelStats.length, creature.hitPoints]).toEqual([3, 3, 30]);
  });
});

describe('Accept on the feat screen', () => {
  async function screen(choosable: boolean){
    jest.spyOn(GameMenu.prototype, 'menuControlInitializer').mockResolvedValue(undefined as any);
    const menu: any = Object.create(CharGenFeats.prototype);
    let accept: any;
    menu.BTN_ACCEPT = { addEventListener: (_: string, handler: any) => { accept = handler; } };
    menu.manager = { InGameConfirm: { fromStringRef: jest.fn() } };
    Object.assign(menu, { selectionsRemaining: 1, levelUpMode: true, levelUpAcceptCallback: jest.fn(), close: jest.fn(), canChooseFeat: () => choosable });
    G.SWRuleSet.feats = [{ constant: 'FEAT_DUELING' }];
    await menu.menuControlInitializer();
    const accepted = menu.levelUpAcceptCallback;
    accept({ stopPropagation(){} });
    return { message: menu.manager.InGameConfirm.fromStringRef, accepted, close: menu.close };
  }

  it('asks for the feats left to pick', async () => {
    const k1 = await screen(true);
    expect(k1.message).toHaveBeenCalledWith(48215);
    expect(k1.accepted).not.toHaveBeenCalled();
    G.GameKey = GameEngineType.TSL;
    expect((await screen(true)).message).toHaveBeenCalledWith(48730);
  });

  it('closes with picks left over when no feat can be taken', async () => {
    const { message, accepted, close } = await screen(false);
    expect(message).not.toHaveBeenCalled();
    expect(accepted).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
});
