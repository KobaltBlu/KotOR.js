import { beforeEach, describe, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { setField } from '@engine/multiplayer/guest-saves/multiplayerFile';
import { isStartingLocker, startingGear } from '@engine/multiplayer/hero/startingGear';
import { GameState } from '@engine/runtime/GameState';

const hero = (classId: number, stealth = 0): GFFObject => {
  const file = new GFFObject();
  const list = (label: string, field: string, values: number[]) => {
    const owner = file.RootNode.addField(new GFFField(GFFDataType.LIST, label));
    for(const value of values){
      const entry = new GFFStruct();
      setField(entry, GFFDataType.INT, field, value);
      owner.addChildStruct(entry);
    }
  };
  list('ClassList', 'Class', [classId]);
  list('SkillList', 'Rank', [0, 0, stealth, 0, 0, 0, 0, 0]);
  return file;
};
const gearOf = (file: GFFObject) => startingGear(file).map((item: any) => `${item.name}x${item.stack}`);
const common = ['g_i_medeqpmnt01x2', 'g_a_clothes01x1', 'g_w_shortswrd01x1'];

beforeEach(() => {
  const FromResRef = (name: string) => ({ name, stack: 1, load(){}, setStackSize(count: number){ this.stack = count; } });
  (GameState as any).Module = { Area: { Item: { FromResRef } } };
  (GameState as any).GameKey = GameEngineType.KOTOR;
  (GameState as any).module = { filename: 'END_M01AA' };
});

describe('what a new character starts with', () => {
  it.each([
    ['soldier', 0, ['g_w_blstrrfl001x1', 'g_i_adrnaline003x1']],
    ['scout', 1, ['g_w_blstrpstl001x1', 'g_i_adrnaline002x1', 'g_i_implant101x1']],
    ['scoundrel', 2, ['g_w_blstrpstl001x1', 'g_i_secspike01x1', 'g_i_progspike01x1']],
  ])('suits a %s', (_name, id, own) => {
    expect(gearOf(hero(id))).toEqual([...common, ...own]);
  });

  it('includes a belt for those who know how to hide', () => {
    expect(gearOf(hero(2, 4))).toContain('g_i_belt010x1');
  });

  it('leaves out the clothes of someone who has them on', () => {
    const file = hero(1);
    file.RootNode.addField(new GFFField(GFFDataType.LIST, 'Equip_ItemList')).addChildStruct(new GFFStruct());
    expect(gearOf(file)).not.toContain('g_a_clothes01x1');
    expect(gearOf(file)).toContain('g_w_shortswrd01x1');
  });

  it('is nothing in the second game, which hands out nothing by class', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    expect(gearOf(hero(3))).toEqual([]);
  });
});

describe('the footlocker that holds it', () => {
  const box = (tag: string): any => ({ getTag: () => tag });

  it('is only the one in the first room', () => {
    expect(isStartingLocker(box('End_Locker01'))).toBe(true);
    expect(isStartingLocker(box('end_locker02'))).toBe(false);
    (GameState as any).module.filename = 'tar_m02aa';
    expect(isStartingLocker(box('end_locker01'))).toBe(false);
  });
});
