/**
 * A check box row in a list (feedback options) lights up when the list
 * selects it, so pad and arrow-key navigation shows the current row and the
 * menu's hover handler updates the description.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui/GUIControl', () => ({ GUIControl: class {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GUICheckBox } from '@engine/gui/GUICheckBox';

function row(){
  const cb = Object.create(GUICheckBox.prototype) as GUICheckBox;
  cb.selected = false;
  cb.hover = false;
  cb.onHoverIn = jest.fn(() => { cb.hover = true; }) as any;
  cb.onHoverOut = jest.fn(() => { cb.hover = false; }) as any;
  return cb;
}

describe('GUICheckBox list selection', () => {
  it('lights the row when selected and unlights it when deselected', () => {
    const cb = row();
    cb.selected = true;
    cb.syncListSelection();
    expect(cb.onHoverIn).toHaveBeenCalledTimes(1);
    expect(cb.hover).toBe(true);

    cb.selected = false;
    cb.syncListSelection();
    expect(cb.onHoverOut).toHaveBeenCalledTimes(1);
    expect(cb.hover).toBe(false);
  });

  it('leaves a row the mouse already lights alone', () => {
    const cb = row();
    cb.hover = true;
    cb.selected = true;
    cb.syncListSelection();
    expect(cb.onHoverIn).not.toHaveBeenCalled();
    expect(cb.onHoverOut).not.toHaveBeenCalled();
  });
});
