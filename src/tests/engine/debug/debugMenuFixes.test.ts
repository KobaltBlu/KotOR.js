import { GUIMesh } from "@engine/gui/GUINode";
import { findLastLoadedSave, lastLoadedSaveKey } from "@engine/save/lastLoadedSave";

describe('object label text', () => {
  it('is not taken for a 3D mesh by passes that collect isMesh nodes', () => {
    const mesh = new GUIMesh({ uniforms: {}, visible: true } as any);
    expect((mesh as unknown as { isMesh?: boolean }).isMesh).toBeUndefined();
  });
});

describe('last loaded save', () => {
  const saves = (names: string[]) => names.map((folderName) => ({ folderName }));

  it('is found by folder name after an earlier save is deleted', () => {
    const list = saves(['000000 - QUICKSAVE', '000002 - Game1', '000003 - Game2']);
    const afterDelete = list.filter((save) => save.folderName !== '000002 - Game1');
    expect(findLastLoadedSave(afterDelete, '000003 - Game2')?.folderName).toBe('000003 - Game2');
  });

  it('is undefined when nothing was loaded or the save is gone', () => {
    const list = saves(['000000 - QUICKSAVE']);
    expect(findLastLoadedSave(list, null)).toBeUndefined();
    expect(findLastLoadedSave(list, '')).toBeUndefined();
    expect(findLastLoadedSave(list, '000009 - Game8')).toBeUndefined();
  });

  it('is kept per game', () => {
    expect(lastLoadedSaveKey('KOTOR')).toBe('KOTOR_last_save');
    expect(lastLoadedSaveKey('TSL')).toBe('TSL_last_save');
  });
});
