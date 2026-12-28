/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { EngineMode } from "@engine/enums/engine/EngineMode";

let mockCanTravel = true;
const mockGameState = {
  Mode: EngineMode.INGAME as EngineMode,
  ResolutionManager: { getViewportHeight: () => 1000 },
  GameKey: 'KOTOR',
  PartyManager: { CanPartyTravel: () => mockCanTravel },
  module: {
    area: {
      transPending: 0 as number,
    },
  },
};

jest.mock("@engine/runtime/GameState", () => ({
  GameState: mockGameState,
}));

jest.mock("@engine/gui", () => ({
  GameMenu: class {
    bVisible = false;
    isOverlayGUI = false;
    engineMode = 0;
    panelCoordFlags = 0;
    show() { this.bVisible = true; }
    hide() { this.bVisible = false; }
    isVisible() { return this.bVisible; }
  },
  GUIPanelCoordFlags: {
    UseExtentOffset: 0x1,
    DockDesignX: 0x20,
    DockDesignY: 0x40,
  },
  commitGuiTransform: () => {},
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: { InstanceOfObject: () => true, InstanceOf: () => true },
}));

import { InGameAreaTransition, transitionPromptText } from "@engine/games/kotor/menu/InGameAreaTransition";

describe("InGameAreaTransition hide/show (engine UpdateAreaTransitionGUI)", () => {
  let menu: InGameAreaTransition;

  beforeEach(() => {
    mockGameState.Mode = EngineMode.INGAME;
    mockGameState.module.area.transPending = 0;
    mockCanTravel = true;
    menu = new InGameAreaTransition();
    menu.bVisible = false;
    menu.LBL_ICON = { setBorderColor: jest.fn() } as any;
    menu.LBL_TEXTBG = { setBorderColor: jest.fn() } as any;
    menu.LBL_DESCRIPTION = { setTextColor: jest.fn() } as any;
    jest.spyOn(menu, "show");
    jest.spyOn(menu, "hide");
  });

  it("shows when a transition object is set and TransPending is clear", () => {
    menu.transitionObject = { id: 1 } as any;
    menu.updateAreaTransitionGUI();
    expect(menu.show).toHaveBeenCalledTimes(1);
    expect(menu.hide).not.toHaveBeenCalled();
    expect(menu.bVisible).toBe(true);
  });

  it("greys the prompt out while the party can't travel, and back again once it can", () => {
    menu.transitionObject = { id: 1 } as any;
    mockCanTravel = false;
    menu.updateAreaTransitionGUI();
    expect(menu.LBL_ICON.setBorderColor).toHaveBeenLastCalledWith(0.5, 0.5, 0.5);
    expect(menu.LBL_TEXTBG.setBorderColor).toHaveBeenLastCalledWith(0.5, 0.5, 0.5);
    expect(menu.LBL_DESCRIPTION.setTextColor).toHaveBeenLastCalledWith(0.5, 0.5, 0.5);
    mockCanTravel = true;
    menu.updateAreaTransitionGUI();
    expect(menu.LBL_ICON.setBorderColor).toHaveBeenLastCalledWith(1, 1, 1);
    expect(menu.LBL_DESCRIPTION.setTextColor).toHaveBeenLastCalledWith(0, 0.658824, 0.980392);
  });

  it("does not re-show when already visible", () => {
    menu.transitionObject = { id: 1 } as any;
    menu.bVisible = true;
    menu.updateAreaTransitionGUI();
    expect(menu.show).not.toHaveBeenCalled();
  });

  it("hides and clears when no transition object", () => {
    menu.transitionObject = undefined;
    menu.bVisible = true;
    menu.updateAreaTransitionGUI();
    expect(menu.hide).toHaveBeenCalledTimes(1);
    expect(menu.transitionObject).toBeUndefined();
    expect(menu.bVisible).toBe(false);
  });

  it("keeps the panel during TransPending (engine SendPanelToBack path)", () => {
    menu.transitionObject = { id: 1 } as any;
    menu.bVisible = true;
    mockGameState.module.area.transPending = 1;
    menu.updateAreaTransitionGUI();
    expect(menu.hide).not.toHaveBeenCalled();
    expect(menu.show).not.toHaveBeenCalled();
    expect(menu.transitionObject).toBeTruthy();
  });

  it("hideAreaTransition keeps panel while TransPending", () => {
    menu.transitionObject = { id: 1 } as any;
    menu.bVisible = true;
    mockGameState.module.area.transPending = 1;
    menu.hideAreaTransition();
    expect(menu.hide).not.toHaveBeenCalled();
    expect(menu.transitionObject).toBeTruthy();
  });

  it("hides when not in EngineMode.INGAME (sw_gui_status != 1)", () => {
    menu.transitionObject = { id: 1 } as any;
    menu.bVisible = true;
    mockGameState.Mode = EngineMode.DIALOG;
    menu.updateAreaTransitionGUI();
    expect(menu.hide).toHaveBeenCalledTimes(1);
    expect(menu.transitionObject).toBeUndefined();
  });
});

describe("transition prompt text", () => {
  it("drops everything up to the first dash and the character after it", () => {
    expect(transitionPromptText("Dantooine - Courtyard")).toBe("Courtyard");
    expect(transitionPromptText("Taris - Upper City - South")).toBe("Upper City - South");
    expect(transitionPromptText("Ebon Hawk")).toBe("Ebon Hawk");
    expect(transitionPromptText("")).toBe("");
  });

  it("is what the menu writes for a door", () => {
    const menu = new InGameAreaTransition();
    menu.SetDescription = jest.fn() as any;
    menu.setTransitionObject({ getTransitionDestin: () => "Dantooine - Courtyard" } as any);
    expect(menu.SetDescription).toHaveBeenCalledWith("Courtyard");
  });
});

describe("transition prompt under a bark", () => {
  it("sits right under the bark while there is one, then goes back to its own place", () => {
    mockGameState.Mode = EngineMode.INGAME;
    mockGameState.module.area.transPending = 0;
    let barkBottom: number | undefined = undefined;
    const menu = new InGameAreaTransition() as any;
    Object.assign(menu, {
      transitionObject: { id: 1 }, scale: 1, colourPrompt: jest.fn(),
      manager: { InGameBark: { getScreenBottom: () => barkBottom } },
      tGuiPanel: { extent: { height: 82 }, widget: { position: { y: 379 } }, updateScale: jest.fn() },
      recalculatePosition: jest.fn(() => { menu.tGuiPanel.widget.position.y = 379; }),
    });
    menu.updateAreaTransitionGUI();
    expect(menu.tGuiPanel.widget.position.y).toBe(379);
    barkBottom = 180;
    menu.updateAreaTransitionGUI();
    // The panel's middle is 41 below its top edge, measured up from the middle of the screen.
    expect(menu.tGuiPanel.widget.position.y).toBe(500 - 180 - 41);
    barkBottom = undefined;
    menu.updateAreaTransitionGUI();
    menu.updateAreaTransitionGUI();
    expect(menu.tGuiPanel.widget.position.y).toBe(379);
    expect(menu.recalculatePosition).toHaveBeenCalledTimes(1);
  });
});
