import { Camera } from "@gpu/scene/Camera";
import { Group, Node, Scene } from "@gpu/scene/Node";
import type { Area } from "@engine/module/area/Area";
import { AudioEngine } from "@engine/audio";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { GameState } from "@engine/runtime/GameState";

/**
 * Scene graph groups used while realizing area room/object models.
 */
export interface AreaSceneGroups {
  rooms: Group;
  room_walkmeshes: Group;
  creatures: Group;
  party: Group;
  doors: Group;
  placeables: Group;
  waypoints: Group;
  effects: Group;
  grass?: Node;
}

/**
 * Narrow services used while area ARE/GIT/resource data is attached
 * and while scene assets are realized.
 */
export interface AreaLoadContext {
  setAlphaTest(value: number): void;
  /** Push the area's fog / clear color to the renderer. */
  applyAreaRenderSettings(area: Area): void;
  setDesiredEnvironment(environmentAudio: number): void;
  applyDesiredEnvironment(): void;
  setAreaAudioProperties(audio: any): void;
  setCameraStyle(style: any): void;
  setCameraFOV(fov: number): void;
  /** Drop the drawn distance a minigame left behind. */
  resetCameraClip(): void;
  getDefaultCameraFOV(): number;
  getAudioEngine(): AudioEngine;
  loadNWScript(resRef: string): any | undefined;

  /** Load-screen progress while scene assets realize. */
  setLoadProgress(progress: number): void;
  getSceneGroups(): AreaSceneGroups;
  getCollisionList(): any[];
  getStaticCameras(): Camera[];

  getPartyManager(): typeof GameState.PartyManager;
  isLoadingSave(): boolean;
  getPendingJumpSpawn(): {
    x: number;
    y: number;
    z: number;
    ox: number;
    oy: number;
  } | undefined;
  clearPendingJumpSpawn(): void;

  /** Bind in-game overlay / pause-map minimap textures for the loaded area. */
  bindAreaMapUI(areaMap: any, areaName: string): void;
  getAIScheduler(): {
    increaseAILevelPriority(objects: any[]): void;
    setAILevel(object: any, level: any): void;
  };
  isGrassEnabled(): boolean;
  getObjectById(id: number): any;
  /** Row of appearance.2da. */
  getCreatureAppearance(id: number): { normalhead: number } | undefined;
}

/**
 * Adapts the shared runtime services used while area data is attached
 * and scene assets are realized.
 */
export function getDefaultAreaLoadContext(): AreaLoadContext {
  return {
    setAlphaTest(value: number): void {
      GameState.AlphaTest = value;
    },
    applyAreaRenderSettings(area: Area): void {
      area.applyRenderSettings();
    },
    setDesiredEnvironment(environmentAudio: number): void {
      AudioEngine.GetAudioEngine().setDesiredEnvironment(environmentAudio);
    },
    applyDesiredEnvironment(): void {
      AudioEngine.GetAudioEngine().applyDesiredEnvironment();
    },
    setAreaAudioProperties(audio: any): void {
      AudioEngine.GetAudioEngine().setAreaAudioProperties(audio);
    },
    setCameraStyle(style: any): void {
      FollowerCamera.setCameraStyle(style);
    },
    setCameraFOV(fov: number): void {
      FollowerCamera.setCameraFOV(fov);
    },
    resetCameraClip(): void {
      FollowerCamera.resetClipDistances();
    },
    getDefaultCameraFOV(): number {
      return FollowerCamera.DEFAULT_FOV;
    },
    getAudioEngine(): AudioEngine {
      return AudioEngine.GetAudioEngine();
    },
    loadNWScript(resRef: string): any | undefined {
      return GameState.NWScript?.Load?.(resRef);
    },

    setLoadProgress(progress: number): void {
      GameState.MenuManager.LoadScreen.setProgress(progress);
    },
    getSceneGroups(): AreaSceneGroups {
      return GameState.group as AreaSceneGroups;
    },
    getCollisionList(): any[] {
      return GameState.collisionList;
    },
    getStaticCameras(): Camera[] {
      return GameState.staticCameras;
    },

    getCreatureAppearance(id: number) {
      return GameState.AppearanceManager.GetCreatureAppearanceById(id);
    },
    getPartyManager(): typeof GameState.PartyManager {
      return GameState.PartyManager;
    },
    isLoadingSave(): boolean {
      return !!GameState.isLoadingSave;
    },
    getPendingJumpSpawn() {
      return GameState.pendingJumpSpawn;
    },
    clearPendingJumpSpawn(): void {
      GameState.pendingJumpSpawn = undefined;
    },

    bindAreaMapUI(areaMap: any, areaName: string): void {
      GameState.MenuManager.InGameOverlay.miniMap.setAreaMap(areaMap);
      GameState.MenuManager.InGameOverlay.xboxHud?.miniMap?.setAreaMap(areaMap);
      GameState.MenuManager.InGameOverlay.SetMapTexture('lbl_map'+areaName);
      GameState.MenuManager.MenuMap.miniMap.setAreaMap(areaMap);
      GameState.MenuManager.MenuMap.SetMapTexture('lbl_map'+areaName);
    },
    getAIScheduler() {
      return GameState.module.aiScheduler;
    },
    isGrassEnabled(): boolean {
      return !!GameState.iniConfig.getProperty('Graphics Options.Grass');
    },
    getObjectById(id: number): any {
      return GameState.GameObjectManager.GetObjectById(id);
    },
  };
}
