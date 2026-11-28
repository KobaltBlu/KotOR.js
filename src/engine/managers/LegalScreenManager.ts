import { GameState } from "@engine/runtime/GameState";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TPCObject } from "@core/resource/TPCObject";
import type { GuiSolidQuad, GuiSprite } from "@engine/gui/GuiDrawState";

/**
 * LegalScreenManager — TSL legal screen.
 *
 * After intro movies (leclogo, obsidianent), BeginIntro shows the "legal" texture GUI:
 * fade-in 250ms → hold 2000ms → fade-out 250ms (empty resref second Show call), then main menu.
 * K1 plays legal as a BIK in the movie queue instead; this manager is TSL-only.
 */
const FADE_MS = 250;
const HOLD_MS = 2000;
const FADE_SEC = FADE_MS / 1000;
const HOLD_SEC = HOLD_MS / 1000;

enum LegalPhase {
  FADE_IN = 0,
  HOLD = 1,
  FADE_OUT = 2,
  DONE = 3,
}

/** A screen-space GUI draw node: a quad scaled by its world matrix. */
export interface LegalScreenNode {
  visible: boolean;
  renderOrder: number;
  matrixWorld: { elements: number[] };
  userData: { guiSolid?: GuiSolidQuad; guiSprite?: GuiSprite };
}

function scaleMatrix(sx: number, sy: number, z: number): number[] {
  return [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, 0, 0, z, 1];
}

/** Pixel size of a texture resref (TGA first, then TPC), without decoding it. */
async function textureSize(name: string): Promise<{ width: number; height: number } | null> {
  const tga = await ResourceLoader.loadResource(ResourceTypes.tga, name).catch((): Uint8Array | undefined => undefined);
  if (tga && tga.length >= 18) return { width: tga[12] | (tga[13] << 8), height: tga[14] | (tga[15] << 8) };
  const found = await TextureLoader.tpcLoader.findTPC(name).catch((): null => null);
  if (!found?.buffer) return null;
  const header = new TPCObject({ filename: name, file: found.buffer, pack: found.pack }).header;
  return { width: header.width, height: header.height };
}

export class LegalScreenManager {

  /** The GUI scene drawn while the legal screen shows: black backdrop, then the fading texture. */
  static readonly scene: { visible: boolean; children: LegalScreenNode[] } = { visible: true, children: [] };
  static readonly backPlane: LegalScreenNode = {
    visible: false, renderOrder: 0, matrixWorld: { elements: scaleMatrix(1, 1, -1) },
    userData: { guiSolid: { color: { r: 0, g: 0, b: 0 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 } },
  };
  static readonly plane: LegalScreenNode = {
    visible: false, renderOrder: 1, matrixWorld: { elements: scaleMatrix(1, 1, 0) },
    userData: { guiSprite: { texture: 'legal', color: { r: 1, g: 1, b: 1 }, opacity: 0, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 } },
  };

  static timer: number = 0;
  static phase: LegalPhase = LegalPhase.FADE_IN;
  static width: number = 800;
  static height: number = 600;
  static aspectRatio: number = 4 / 3;
  static active: boolean = false;

  static get opacity(): number {
    return this.plane.userData.guiSprite!.opacity;
  }

  static set opacity(value: number) {
    this.plane.userData.guiSprite!.opacity = value;
  }

  static async Initialize(){
    this.scene.children = [this.backPlane, this.plane];
    const size = await textureSize('legal');
    if (size?.width && size.height) {
      this.width = size.width;
      this.height = size.height;
    }
    this.aspectRatio = this.width / this.height;
  }

  /**
   * Enter LEGAL mode after intro movies (post-PlayMovieQueue path).
   */
  static Start(){
    this.timer = 0;
    this.phase = LegalPhase.FADE_IN;
    this.active = true;
    this.opacity = 0;
    this.plane.visible = true;
    this.backPlane.visible = true;
    EngineModeController.SetEngineMode(EngineMode.LEGAL);
    GameState.State = EngineState.RUNNING;
  }

  static Update(delta: number = 0){
    if(!this.active){
      return;
    }

    const width = GameState.ResolutionManager.getViewportWidth();
    const height = GameState.ResolutionManager.getViewportHeight();
    this.backPlane.matrixWorld.elements = scaleMatrix(width, height, -1);
    const scale = Math.min(width / this.width, height / this.height);
    this.plane.matrixWorld.elements = scaleMatrix(this.width * scale, this.height * scale, 0);

    this.timer += delta;

    switch(this.phase){
      case LegalPhase.FADE_IN:
        this.opacity = Math.min(1, this.timer / FADE_SEC);
        if(this.timer >= FADE_SEC){
          this.opacity = 1;
          this.timer = 0;
          this.phase = LegalPhase.HOLD;
        }
        break;
      case LegalPhase.HOLD:
        this.opacity = 1;
        if(this.timer >= HOLD_SEC){
          this.timer = 0;
          this.phase = LegalPhase.FADE_OUT;
        }
        break;
      case LegalPhase.FADE_OUT:
        this.opacity = Math.max(0, 1 - this.timer / FADE_SEC);
        if(this.timer >= FADE_SEC){
          this.opacity = 0;
          this.finish();
        }
        break;
    }
  }

  private static finish(){
    this.active = false;
    this.phase = LegalPhase.DONE;
    this.plane.visible = false;
    this.backPlane.visible = false;
    window.dispatchEvent(new Event('resize'));
    GameState.MenuManager.MainMenu.Start();
    EngineModeController.SetEngineMode(EngineMode.GUI);
    GameState.State = EngineState.RUNNING;
    AudioEngine.Unmute(AudioEngineChannel.ALL);
    AudioEngine.Mute(AudioEngineChannel.MOVIE);
  }

  static Dispose(){
    this.scene.children = [];
  }
}
