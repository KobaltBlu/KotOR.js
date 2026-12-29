import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { choicesOf, makeHero } from '@engine/multiplayer/hero/makeHero';
import { OrderRefused } from '@engine/multiplayer/orders/OrderRefused';
import type { HeroChoices } from '@engine/multiplayer/wire/messages';
import { GameState } from '@engine/runtime/GameState';

jest.mock('@engine/multiplayer/hero/describeHero', () => ({ describeHero: (hero: unknown) => hero }));
jest.mock('@engine/talents', () => ({ TalentFeat: class { constructor(public id: number){} } }));

const SCOUT_WOMAN = 4;
const GRANTED = 5;
const NORMAL = 8;
const BONUS_ONLY = 9;
const NEEDS_STRENGTH = 10;
const OFF_THE_LIST = 11;
const LIST_STATUS: Record<number, number> = { [GRANTED]: 3, [NORMAL]: 0, [BONUS_ONLY]: 2, [NEEDS_STRENGTH]: 0, [OFF_THE_LIST]: 4 };

/** Two class skills, one for other classes, and one nobody here can learn. */
const skill = (isClassSkill?: boolean) => ({
  rank: 0, classData: new Map(isClassSkill === undefined ? [] : [['SCT', { isClassSkill }]]),
});

let destroyed = 0;
class FakeCreature {
  classes = [{
    id: 1, level: 1, skillstable: 'SCT', skillpointbase: 6, str: 18, dex: 18, con: 18, int: 8, wis: 8, cha: 8,
    featGainPoints: [1], featGainBonuses: [0], getFeatStatus: (feat: any) => LIST_STATUS[feat.id],
  }];
  str = 8; dex = 8; con = 8; int = 8; wis = 8; cha = 8;
  // Companions can't learn the first one, as with Persuade.
  skills = [{ ...skill(true), npcCanUse: false }, skill(true), skill(false), skill()];
  feats: { id: number }[] = [];
  portraitId = 0;
  skillPoints = 0;
  experience = 0;
  name = '';
  load(){}
  getName(){ return this.name; }
  getHasFeat(id: number){ return this.feats.some((f) => f.id === id); }
  addFeat(feat: { id: number }){ this.feats.push(feat); }
  destroy(){ destroyed++; }
}

beforeEach(() => {
  destroyed = 0;
  const G = GameState as any;
  G.GameKey = GameEngineType.KOTOR;
  G.Module = { Area: { Creature: FakeCreature } };
  G.SWRuleSet = {
    feats: Object.fromEntries(Object.keys(LIST_STATUS).map((id) => [id, { id: Number(id), minStr: Number(id) === NEEDS_STRENGTH ? 13 : 0 }])),
    portraits: [
      { forpc: 1, sex: 1, appearancenumber: 92, appearance_l: 93, appearance_s: 91 },
      { forpc: 1, sex: 0, appearancenumber: 137, appearance_l: 138, appearance_s: 136 },
      { forpc: 0, sex: 1, appearancenumber: 4, appearance_l: 4, appearance_s: 4 },
    ],
  };
  G.LevelUpManager = {
    featChooser: (hero: FakeCreature, _draft: null, picks: number[]) => ({
      level: 1, baseAttackBonus: 0, str: hero.str, dex: hero.dex, int: hero.int, wis: hero.wis,
      hasFeat: (id: number) => hero.getHasFeat(id) || picks.includes(id), canUseSkill: () => true,
    }),
  };
  G.PartyManager = { TemplateWithoutObjectIds: (file: unknown) => file };
  G.CharGenManager = {
    selectedClass: 2, selectedCreature: 'the host\'s own',
    GetPlayerTemplate: () => ({}),
    applyPortraitAppearance: (hero: any, appearance: number, portrait: number) => { hero.appearance = appearance; hero.portraitId = portrait; },
    nameCreature: (hero: any, name: string) => { hero.name = name; },
    applyClassSavingThrows: () => {},
    applyGrantedFeats: (hero: FakeCreature) => hero.addFeat({ id: GRANTED }),
    seedInitialLevelStat: () => {},
  };
});

/** 30 ability points spent, 6 ranks of the 12 skill points' worth, one feat. */
const fair: HeroChoices = {
  slot: SCOUT_WOMAN, portrait: 0, name: 'Anna', abilities: [14, 14, 14, 14, 12, 10],
  skills: [4, 2, 0, 0], feats: [GRANTED, NORMAL],
};
const make = (changes: Partial<HeroChoices> = {}, experience?: number): any => makeHero({ ...fair, ...changes }, experience);

describe('a character a guest made', () => {
  it('comes out as it was picked', () => {
    const hero = make({}, 3000);
    expect(hero).toMatchObject({ name: 'Anna', appearance: 92, portraitId: 0, str: 14, cha: 10, experience: 3000 });
    expect(choicesOf(SCOUT_WOMAN, hero)).toEqual(fair);
    expect(destroyed).toBe(1);
  });

  it('keeps the skill points that were not spent', () => {
    // An intelligence of 14 gives (2 + 3) * 4.
    expect(make().skillPoints).toBe(14);
  });

  it('leaves the character the host is making alone', () => {
    make();
    expect(GameState.CharGenManager).toMatchObject({ selectedClass: 2, selectedCreature: 'the host\'s own' });
  });

  it('may have the abilities the class recommends, whatever they cost', () => {
    expect(make({ abilities: [18, 18, 18, 8, 8, 8], skills: [] }).str).toBe(18);
  });

  it('has a name that cannot be read as a token', () => {
    expect(make({ name: ' <FullName> ' }).name).toBe('FullName');
  });

  it.each<[string, Partial<HeroChoices>]>([
    ['a class that does not exist', { slot: 6 }],
    ['a portrait of the other sex', { portrait: 1 }],
    ['a portrait that is not for players', { portrait: 2 }],
    ['no name', { name: ' <> ' }],
    ['too many ability points', { abilities: [18, 18, 18, 18, 8, 8] }],
    ['an ability above the highest', { abilities: [19, 8, 8, 8, 8, 8] }],
    ['an ability below the lowest', { abilities: [7, 8, 8, 8, 8, 8] }],
    ['a missing ability', { abilities: [8, 8, 8] }],
    ['too many ranks in a skill', { skills: [5] }],
    ['too many ranks in another class\'s skill', { skills: [0, 0, 3] }],
    ['a skill nobody can learn', { skills: [0, 0, 0, 1] }],
    ['a skill that does not exist', { skills: [0, 0, 0, 0, 1] }],
    ['more skill points than there are', { abilities: [8, 8, 8, 8, 8, 8], skills: [4, 4, 1] }],
    ['two feats', { feats: [NORMAL, NEEDS_STRENGTH] }],
    ['a feat for a bonus pick', { feats: [BONUS_ONLY] }],
    ['a feat it is too weak for', { abilities: [8, 8, 8, 14, 8, 8], feats: [NEEDS_STRENGTH] }],
    ['a feat off the class list', { feats: [OFF_THE_LIST] }],
    ['a feat that does not exist', { feats: [500] }],
  ])('is refused with %s', (_what, changes) => {
    expect(() => make(changes)).toThrow(OrderRefused);
  });
});
