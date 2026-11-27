/**
 * @jest-environment node
 *
 * Areas describe fog / clear color / beaming alpha in AreaRenderSettings; the
 * three presentation turns that into scene fog, the renderer clear color and
 * beaming material alpha. Logic never builds a THREE.Fog itself.
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as THREE from "three";

const mockGameState: any = {
  scene: new THREE.Scene(),
  renderer: { setClearColor: jest.fn() },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/runtime/GameLoop", () => ({ GameLoop: { updateViewportFrustum: jest.fn() } }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: { update: jest.fn() } }));
jest.mock("@engine/render/three/odyssey/OdysseyModel3D", () => {
  class OdysseyModel3D { materials: any[] = []; }
  return { OdysseyModel3D };
});

import { AreaRenderSettings } from "@engine/module/area/AreaRenderSettings";
import { ThreeAreaPresentation } from "@engine/render/three/AreaPresentation";
import { OdysseyModel3D } from "@engine/render/three/odyssey/OdysseyModel3D";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameLoop } from "@engine/runtime/GameLoop";

function fakeArea(models: unknown[] = []){
  return {
    renderSettings: new AreaRenderSettings(),
    *collectBeamingModels(){ yield* models; },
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
  it("applies fog and clear color, and clears fog when off", () => {
    const presentation = new ThreeAreaPresentation();
    const area = fakeArea();
    area.renderSettings.fog.set(true, 0xff0000, 10, 80);
    area.renderSettings.clearColor.setHex(0x00ff00);
    presentation.applyRenderSettings(area);

    const fog = mockGameState.scene.fog as THREE.Fog;
    expect(fog).toBeInstanceOf(THREE.Fog);
    expect(fog.near).toBe(10);
    expect(fog.far).toBe(80);
    expect(fog.color.getHex()).toBe(new THREE.Color(0xff0000).getHex());
    const clear = mockGameState.renderer.setClearColor.mock.calls.at(-1)[0] as THREE.Color;
    expect(clear.getHex()).toBe(new THREE.Color(0x00ff00).getHex());

    // Updates reuse the same fog object.
    area.renderSettings.fog.set(true, 0x0000ff, 1, 2);
    presentation.applyRenderSettings(area);
    expect(mockGameState.scene.fog).toBe(fog);
    expect(fog.far).toBe(2);

    area.renderSettings.fog.set(false, 0, 0, 0);
    presentation.applyRenderSettings(area);
    expect(mockGameState.scene.fog).toBeNull();
  });

  it("sets beaming alpha on beaming materials only", () => {
    const model = new (OdysseyModel3D as any)();
    const beaming = new THREE.ShaderMaterial({ uniforms: { opacity: { value: 1 } } });
    beaming.userData.beaming = true;
    const plain = new THREE.MeshBasicMaterial();
    model.materials = [beaming, plain];
    const area = fakeArea([model]);
    area.renderSettings.beamingAlpha = 0;

    new ThreeAreaPresentation().applyRenderSettings(area);

    expect(beaming.uniforms.opacity.value).toBe(0);
    expect(beaming.visible).toBe(false);
    expect(plain.opacity).toBe(1);
    expect(plain.visible).toBe(true);
  });

  it("beginFrame moves the camera and rebuilds the frustum", () => {
    const area = fakeArea();
    new ThreeAreaPresentation().beginFrame(area, 0.016);
    expect(FollowerCamera.update).toHaveBeenCalledWith(0.016, area);
    expect(GameLoop.updateViewportFrustum).toHaveBeenCalled();
  });
});
