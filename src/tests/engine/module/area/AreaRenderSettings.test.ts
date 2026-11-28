/**
 * @jest-environment node
 *
 * Areas describe fog / clear color / beaming alpha in AreaRenderSettings; the
 * three presentation turns that into scene fog. Logic never builds a
 * THREE.Fog itself.
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as THREE from "three";

const mockGameState: any = {
  scene: new THREE.Scene(),
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/runtime/GameLoop", () => ({ GameLoop: { updateViewportFrustum: jest.fn() } }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: { update: jest.fn() } }));

import { AreaRenderSettings } from "@engine/module/area/AreaRenderSettings";
import { ThreeAreaPresentation } from "@engine/render/three/AreaPresentation";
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

describe("ThreeAreaPresentation", () => {
  it("applies fog, and clears fog when off", () => {
    const presentation = new ThreeAreaPresentation();
    const area = fakeArea();
    area.renderSettings.fog.set(true, 0xff0000, 10, 80);
    presentation.applyRenderSettings(area);

    const fog = mockGameState.scene.fog as THREE.Fog;
    expect(fog).toBeInstanceOf(THREE.Fog);
    expect(fog.near).toBe(10);
    expect(fog.far).toBe(80);
    expect(fog.color.getHex()).toBe(new THREE.Color(0xff0000).getHex());

    // Updates reuse the same fog object.
    area.renderSettings.fog.set(true, 0x0000ff, 1, 2);
    presentation.applyRenderSettings(area);
    expect(mockGameState.scene.fog).toBe(fog);
    expect(fog.far).toBe(2);

    area.renderSettings.fog.set(false, 0, 0, 0);
    presentation.applyRenderSettings(area);
    expect(mockGameState.scene.fog).toBeNull();
  });


  it("beginFrame moves the camera and rebuilds the frustum", () => {
    const area = fakeArea();
    new ThreeAreaPresentation().beginFrame(area, 0.016);
    expect(FollowerCamera.update).toHaveBeenCalledWith(0.016, area);
    expect(GameLoop.updateViewportFrustum).toHaveBeenCalled();
  });
});
