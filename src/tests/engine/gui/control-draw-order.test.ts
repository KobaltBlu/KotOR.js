import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/controls", () => ({}));
jest.mock("@engine/managers", () => ({}));
jest.mock("@engine/loaders", () => ({ TextureLoader: {} }));

import { GUIControl, GUI_CONTROL_RENDER_ORDER } from "@engine/gui/GUIControl";

/**
 * Panels draw their controls in layout order, each control its fill and
 * border and then its text. A control's layout ID must not lift its fill
 * above other controls' text (name_p's frame label has ID 130 and covered
 * every button caption).
 */
function control(id: number, bias: number, children: GUIControl[] = []): GUIControl {
  const c = Object.create(GUIControl.prototype) as GUIControl;
  c.id = id;
  (c as any).menu = { renderOrderBias: bias };
  (c as any).chrome = { mesh: { renderOrder: 0 } };
  (c as any).text = { mesh: { renderOrder: 0 } };
  c.children = children;
  return c;
}

describe("GUI control draw order", () => {
  it("puts fill and text of every control on the menu's control layer, whatever the ID", () => {
    const button = control(134, 30000);
    const frame = control(130, 30000, [button]);
    frame.refreshRenderOrder();
    for (const c of [frame, button]) {
      expect(c.chrome.mesh.renderOrder).toBe(30000 + GUI_CONTROL_RENDER_ORDER);
      expect(c.text.mesh.renderOrder).toBe(30000 + GUI_CONTROL_RENDER_ORDER);
    }
  });

  it("keeps a frame's fill from sorting above a later control's text", () => {
    const frame = control(130, 0);
    const button = control(134, 0);
    frame.refreshRenderOrder();
    button.refreshRenderOrder();
    expect(frame.chrome.mesh.renderOrder).toBeLessThanOrEqual(button.text.mesh.renderOrder);
  });
});
