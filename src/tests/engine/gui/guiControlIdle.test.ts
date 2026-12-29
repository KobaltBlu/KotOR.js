/**
 * What the HUD asks of every control each frame, whether or not anything
 * changed: the answer stays what it was, for less work.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/controls", () => ({ Mouse: { positionViewportInt: { x: 0, y: 0 } } }));
jest.mock("@engine/managers", () => ({ ResolutionManager: { getViewportWidth: () => 800, getViewportHeight: () => 600 } }));
jest.mock("@engine/loaders", () => ({
  TextureLoader: { assignMaterialTexture: jest.fn((material: any, texture: unknown, slot: string) => { material.uniforms[slot].value = texture; }) },
}));

import { TextureLoader } from "@engine/loaders";
import { GUIControl } from "@engine/gui/GUIControl";
import { selectTopmostHitChildIndex } from "@engine/gui/GUICoord";

const assign = TextureLoader.assignMaterialTexture as unknown as jest.Mock;

interface Fake { hit: boolean; hover: boolean; cleared: number }

function child(hit: boolean, hover: boolean): GUIControl & Fake {
  const c = Object.create(GUIControl.prototype);
  return Object.assign(c, {
    hit, hover, cleared: 0, children: [], widget: { visible: true },
    hitCheckMouse: () => c.hit,
    receivesGuiMouseHover: () => c.hover,
    clearHoverTree: () => { c.cleared++; },
  });
}

describe("GUIControl.getActiveControls", () => {
  it("picks the child the full test of every one picks, and unlights the others", () => {
    for (let bits = 0; bits < 256; bits++) {
      const kids = [0, 1, 2, 3].map((i) => child(!!(bits >> i & 1), !!(bits >> (i + 4) & 1)));
      const parent = Object.assign(Object.create(GUIControl.prototype), { children: kids, widget: { visible: true } }) as GUIControl;
      const active = parent.getActiveControls(0, 0);
      const top = selectTopmostHitChildIndex(kids.map((k) => k.hit), kids.map((k) => k.hover));
      expect(active).toEqual(top >= 0 && kids[top].hover ? [kids[top]] : []);
      kids.forEach((k, i) => expect(k.cleared).toBe(i === top ? 0 : 1));
    }
  });
});

describe("GUIControl.clearHoverTree", () => {
  it("asks the menu to unlight a control only while something in it is lit", () => {
    const setWidgetHoverActive = jest.fn();
    const menu = { activeControls: [] as unknown[], setWidgetHoverActive };
    const make = (children: GUIControl[]) => Object.assign(Object.create(GUIControl.prototype), { menu, children }) as GUIControl;
    const leaf = make([]), root = make([leaf]);
    root.clearHoverTree();
    expect(setWidgetHoverActive).not.toHaveBeenCalled();
    menu.activeControls.push(leaf);
    root.clearHoverTree();
    expect(setWidgetHoverActive.mock.calls).toEqual([[root, false], [leaf, false]]);
  });
});

describe("GUIControl.clearFillTexture", () => {
  beforeEach(() => assign.mockClear());

  const slot = (texture: string, map: unknown) => {
    const value = <T,>(v: T) => ({ value: v });
    const uniforms = { fillMap: value(map), highlightFillMap: value(map), hasFillMap: value(map ? 1 : 0), hasHighlightFillMap: value(map ? 1 : 0), enableFill: value(1), enableFrame: value(1), hovered: value(0) };
    return Object.assign(Object.create(GUIControl.prototype), {
      border: { fill: { texture } }, highlight: { fill: { texture } },
      borderFillEnabled: !!texture, highlightFillEnabled: !!texture, chrome: { material: { uniforms } },
    }) as GUIControl;
  };

  it("clears a filled slot once, then leaves the empty one alone", () => {
    const control = slot("ip_heal", { name: "ip_heal" });
    control.clearFillTexture();
    expect(assign).toHaveBeenCalledTimes(2);
    const uniforms = (control as any).chrome.material.uniforms;
    expect(uniforms.fillMap.value).toBeNull();
    expect(uniforms.highlightFillMap.value).toBeNull();
    expect(uniforms.hasFillMap.value).toBe(0);
    control.clearFillTexture();
    expect(assign).toHaveBeenCalledTimes(2);
  });

  it("clears again a texture that finished loading after the slot was emptied", () => {
    const control = slot("", null);
    (control as any).chrome.material.uniforms.fillMap.value = { name: "late" };
    control.clearFillTexture();
    expect((control as any).chrome.material.uniforms.fillMap.value).toBeNull();
  });
});
