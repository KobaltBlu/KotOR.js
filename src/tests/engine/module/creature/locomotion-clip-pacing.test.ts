/**
 * A walk or run clip is paced to the ground the creature covers: one clip
 * cycle per appearance stride (walkdist / rundist) at full speed, slower
 * through the start and arrival ramps. That holds in conversations too: the
 * end_m01aa intro walk-in plays inside the opening dialog, and an unpaced run
 * clip there spun at full rate while Trask was still getting up to speed.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { driveAnimPlaybackRate } from "@engine/controls/player-cam-relative-control";

describe("locomotion clip pacing", () => {
  it("plays one clip cycle per stride at full speed", () => {
    // 5.4 m/s run over a 5.4 m stride in a 1 s clip.
    expect(driveAnimPlaybackRate(5.4, 5.4, 1)).toBeCloseTo(1);
  });

  it("slows the clip with the body while accelerating", () => {
    expect(driveAnimPlaybackRate(0.54, 5.4, 1)).toBeCloseTo(0.1);
    expect(driveAnimPlaybackRate(2.7, 5.4, 1)).toBeCloseTo(0.5);
  });

  it("paces walk and run clips in a conversation, not only in play", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "../../../../engine/module/creature/CreatureAnimationService.ts"),
      "utf8",
    );
    expect(source).toMatch(/if\(locomoting \|\| runtime\.getMode\(\) != EngineMode\.DIALOG\)\{/);
  });
});
