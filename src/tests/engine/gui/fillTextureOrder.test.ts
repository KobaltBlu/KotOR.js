import { describe, expect, it, jest } from '@jest/globals';

const mockEnQueue = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/controls', () => ({}));
jest.mock('@engine/managers', () => ({}));
jest.mock('@engine/loaders', () => ({ TextureLoader: { enQueue: (...args: unknown[]) => mockEnQueue(...args) } }));

import { GUIControl } from '@engine/gui/GUIControl';

/** A control with only what loading a fill needs; `arrive` finishes the oldest load of a texture. */
function control(){
  const loads: [string, (texture: unknown) => void][] = [];
  mockEnQueue.mockImplementation(((name: string, _m: unknown, _t: unknown, done: (texture: unknown) => void) => { loads.push([name, done]); }) as any);
  const shown: string[] = [];
  const target = Object.assign(Object.create(GUIControl.prototype), {
    border: { fill: { texture: '' } }, highlight: { fill: { texture: '' } }, chrome: undefined,
    _beginTextureLoad(){}, _endTextureLoad(){}, syncChromeEnableFlags(){}, setHighlightFillTexture(){},
    setFillTexture(texture: { name: string }){ shown.push(texture.name); },
  });
  Object.defineProperty(target, 'chrome', { value: { material: undefined } });
  const arrive = (name: string) => { const at = loads.findIndex(([n]) => n === name); loads.splice(at, 1)[0][1]({ name }); };
  return { target, shown, loads, arrive };
}

describe('GUIControl.setFillTextureName', () => {
  it('shows the last texture asked for when an earlier one loads later', () => {
    const { target, shown, loads, arrive } = control();
    void target.setFillTextureName('po_ptrask');
    void target.setFillTextureName('po_pmhb5');
    arrive('po_pmhb5');
    arrive('po_ptrask');
    // The late load had already been put on the material, so the right one goes back on.
    expect(loads.map(([name]) => name)).toEqual(['po_pmhb5']);
    arrive('po_pmhb5');
    expect(shown).toEqual(['po_pmhb5', 'po_pmhb5']);
  });
});
