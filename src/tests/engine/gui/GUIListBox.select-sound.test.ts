/**
 * Moving a list's selection with the pad or arrow keys plays the row sound,
 * as both games do in SetSelectedControl when asked to.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const play = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: { guiAudioEmitter: { playSoundFireAndForget: (...a: unknown[]) => play(...a) } } }));
jest.mock('@engine/gui/GUIControl', () => ({ GUIControl: class {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GUIListBox } from '@engine/gui/GUIListBox';

function list(rows: number){
  const lb = Object.create(GUIListBox.prototype) as GUIListBox;
  (lb as any).children = Array.from({ length: rows }, () => ({ selected: false }));
  lb.selectionIndex = -1;
  (lb as any).bitFlags = {};
  (lb as any).organizeControls = () => {};
  (lb as any).markListRttDirty = () => {};
  return lb;
}

describe('GUIListBox selection sound', () => {
  it('plays when a move asks for it', () => {
    play.mockClear();
    const lb = list(3);
    lb.setSelectedControl(1, true);
    expect(play).toHaveBeenCalledWith('gui_scroll');
  });

  it('stays quiet when not asked or the row is unchanged', () => {
    play.mockClear();
    const lb = list(3);
    lb.setSelectedControl(1, false);
    lb.setSelectedControl(1, true);
    expect(play).not.toHaveBeenCalled();
  });
});
