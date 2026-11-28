/**
 * @jest-environment node
 *
 * Areas describe fog / clear color / beaming alpha in AreaRenderSettings,
 * which the renderer reads each frame.
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/runtime/GameLoop", () => ({ GameLoop: { updateViewportFrustum: jest.fn() } }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: { update: jest.fn() } }));

import { AreaRenderSettings } from "@engine/module/area/AreaRenderSettings";
import { AreaPresentation } from "@engine/render/AreaPresentation";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameLoop } from "@engine/runtime/GameLoop";

function fakeArea(){
  return {
    renderSettings: new AreaRenderSettings(),
  } as any;
}

describe("AreaRenderSettings", () => {
  it("fog far-plane test only applies while fog is on", () => {
    const settings = new AreaRenderSettings();
    settings.fog.set(false, 0x808080, 5, 50);
    expect(settings.fog.isBeyondFar(100)).toBe(false);
    settings.fog.set(true, 0x808080, 5, 50);
    expect(settings.fog.isBeyondFar(49)).toBe(false);
    expect(settings.fog.isBeyondFar(50)).toBe(true);
  });
});

describe("AreaPresentation", () => {
  it("beginFrame moves the camera and rebuilds the frustum", () => {
    const area = fakeArea();
    new AreaPresentation().beginFrame(area, 0.016);
    expect(FollowerCamera.update).toHaveBeenCalledWith(0.016, area);
    expect(GameLoop.updateViewportFrustum).toHaveBeenCalled();
  });
});
