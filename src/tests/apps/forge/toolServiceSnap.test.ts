import { describe, expect, it } from "@jest/globals";
import { ToolService } from "@apps/forge/module-editor/kernel/ToolService";

describe("ToolService snap", () => {
  it("notifies only when a snap value changes", () => {
    const tools = new ToolService();
    const seen: number[] = [];
    tools.addEventListener("onSnapChanged", (snap: { positionStep: number }) => seen.push(snap.positionStep));

    tools.setSnap({ positionStep: tools.getSnap().positionStep });
    expect(seen).toEqual([]);

    tools.setSnap({ positionStep: 0.5 });
    tools.setSnap({ positionStep: 0.5 });
    expect(seen).toEqual([0.5]);
  });

  it("lets Ctrl invert move and rotate snap separately", () => {
    const tools = new ToolService();
    tools.setSnap({ positionEnabled: true, angleEnabled: false, ctrlInverts: true });
    expect(tools.isSnapActive(false)).toEqual({ position: true, angle: false });
    expect(tools.isSnapActive(true)).toEqual({ position: false, angle: true });
  });
});
