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

import { AreaRenderSettings, areWordFromRgb, setColorFromAreWord } from "@engine/module/area/AreaRenderSettings";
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

describe("ARE fog colour", () => {
  it("reads the word as 0x00BBGGRR, like ambient and diffuse", () => {
    const settings = new AreaRenderSettings();
    settings.fog.set(true, 0x000000ff, 5, 50);
    expect([settings.fog.color.r, settings.fog.color.g, settings.fog.color.b]).toEqual([1, 0, 0]);
    settings.fog.set(true, 0x00ff0000, 5, 50);
    expect([settings.fog.color.r, settings.fog.color.g, settings.fog.color.b]).toEqual([0, 0, 1]);
    const c = setColorFromAreWord(settings.clearColor, 0x00204080);
    expect(c.r).toBeCloseTo(0x80 / 255);
    expect(c.g).toBeCloseTo(0x40 / 255);
    expect(c.b).toBeCloseTo(0x20 / 255);
  });

  it("packs a script colour back into a word, truncated (K1) or rounded (TSL)", () => {
    expect(areWordFromRgb(1, 0, 0, false)).toBe(0x000000ff);
    expect(areWordFromRgb(0, 0, 1, false)).toBe(0x00ff0000);
    expect(areWordFromRgb(0.5, 0.5, 0.5, false)).toBe(0x007f7f7f);
    expect(areWordFromRgb(0.5, 0.5, 0.5, true)).toBe(0x00808080);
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
