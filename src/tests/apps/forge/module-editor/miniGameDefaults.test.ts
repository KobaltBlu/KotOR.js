import { beforeAll, describe, expect, test } from "@jest/globals";
import { loadEditors } from "@/tests/apps/forge/editors/editorHarness";
import type { ForgeMiniGame as MiniGame } from "@apps/forge/module-editor/ForgeMiniGame";

const SETTINGS = ["Bump_Plane", "CameraViewAngle", "DOF", "DoBumping", "Far_Clip", "LateralAccel", "MovementPerSec", "Near_Clip", "Type", "UseInertia"];

let ForgeMiniGame: typeof MiniGame;
beforeAll(() => {
  loadEditors();
  ({ ForgeMiniGame } = require("@apps/forge/module-editor/ForgeMiniGame"));
}, 120000);

describe("a minigame with a setting left out", () => {
  test.each(SETTINGS)("%s keeps its default and the rest are read", (label) => {
    const from = new ForgeMiniGame();
    from.farClip = 321;
    from.movementPerSec = 45;
    const struct = from.exportToGFFStruct();
    struct.removeFieldByLabel(label);
    expect(struct.hasField(label)).toBe(false);
    const read = new ForgeMiniGame(struct);
    expect(read.farClip).toBe(label === "Far_Clip" ? new ForgeMiniGame().farClip : 321);
    expect(read.movementPerSec).toBe(label === "MovementPerSec" ? new ForgeMiniGame().movementPerSec : 45);
    expect(read.exportToGFFStruct().hasField(label)).toBe(true);
  });
});
