import type { GUISolidQuad } from "@engine/gui/GUIDrawState";
import { GameState } from "@engine/runtime/GameState";
import { FadeOverlayState } from "@engine/enums/engine/FadeOverlayState";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { GUINode } from "@engine/gui/GUINode";
import { Color } from "@math";

/**
 * FadeOverlayManager — / StartGlobalFade.
 *
 * Timing mirrors SetFade and Draw:
 * wait then linear alpha; hitch clamp 5s; elapsed seed 0.1.
 * Draw accumulates inter-tick snapshot dt (not absolute time since SetFade).
 * First Update after SetFade only arms the clock (same-tick Draw ≈ dt 0) so an
 * async gap before the first gameplay frame cannot skip the post-load fade-in.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file FadeOverlayManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class FadeOverlayManager {

  /**
   * The fade colour and alpha. No depth write / test: the plane sits at z=499
   * and draws before modal panels, so it must not hide depth-tested GUI quads
   * drawn after it (e.g. list box contents inside the death message box).
   */
  static material = { color: new Color(0, 0, 0), opacity: 0, visible: false, transparent: true, depthWrite: false, depthTest: false };
  /** A unit quad scaled to the viewport, drawn as a solid. */
  static plane: GUINode & { material: typeof FadeOverlayManager.material } = Object.assign(new GUINode(), { material: FadeOverlayManager.material });

  /** Fade length (seconds) — SetFade. */
  static duration = 0;
  /** Total elapsed since SetFade (seconds), includes wait —. */
  static elapsed = 0;
  /** Pre-fade wait (seconds) —. */
  static wait = 0;
  static state: FadeOverlayState = FadeOverlayState.NONE;

  /**
   * Last fade Draw tick (ms). 0 = not armed; first Update after SetFade arms
   * without accumulating the pre-Draw gap.
   */
  static lastFadeTickMs = 0;

  /**
   * Test hook: when set, nowMs() returns this value instead of the wall clock.
   * @internal
   */
  static _testNowMs: number | undefined = undefined;

  /**
   * K2 SetFadeUntilScript (GUI): StartGlobalFade / StopGlobalFade
   * no-op until SetGlobalFadeIn clears this and starts a fade-in.
   */
  static holdForScript: boolean = false;

  /**
   * The fade on screen came from a dialog node. Those fades belong to the
   * conversation's letterbox and go away when the conversation ends; any
   * other fade takes the overlay back.
   */
  static dialogFade: boolean = false;

  /** Goes up whenever the overlay starts something else. */
  static changes = 0;

  /**
   * renderOrder for the fade plane: above every non-modal menu layer
   * (MenuManager stacks them at i * GUI_LAYER_STRIDE) but just below
   * MenuManager.GUI_MODAL_BASE. Like the retail fade panel, which is a normal
   * panel, modal panels such as the death message box draw over the fade.
   * Kept a few steps under the base so modal backgrounds (bias - 6) and the
   * root panel chrome (bias - 1) also clear it. The cursor (9999999) stays on top.
   */
  static readonly FADE_RENDER_ORDER = 99990;

  /**
   * renderOrder for a dialog node's fade: under every menu, so it covers only
   * the 3D picture and the bars, the line and the replies stay readable.
   */
  static readonly DIALOG_FADE_RENDER_ORDER = -100;

  /**
   * post-LevelLoad world fade-in (MainLoop → StartGlobalFade
   * direction=1, wait=0.5, length=1.0).
   */
  static readonly WORLD_FADE_IN_WAIT = 0.5;
  static readonly WORLD_FADE_IN_LENGTH = 1.0;

  /**
   * HoldWorldFadeInForDialog release (HandleDialogEntry / SetGlobalDialogState(0)):
   * StartGlobalFade(1, wait=0, length=1.0, black).
   */
  static readonly HOLD_WORLD_FADE_IN_LENGTH = 1.0;
  static readonly HOLD_WORLD_FADE_IN_WAIT = 0;

  /** RunDeathSequence StartGlobalFade(0, wait=12, length=1). */
  static readonly DEATH_FADE_WAIT = 12.0;
  static readonly DEATH_FADE_LENGTH = 1.0;

  /** HurryDeathSequence StartGlobalFade(0, wait=0, length=0.5). */
  static readonly DEATH_HURRY_FADE_LENGTH = 0.5;

  /** Door/trigger area transition StartGlobalFade(0, wait=0, length=0.5). */
  static readonly AREA_TRANSITION_FADE_LENGTH = 0.5;

  /**
   * Party-leader→PC swap before StartDialog (K1 / K2):
   * StartGlobalFade(0, wait=0, length=0.75).
   * Fade-in uses holdWorldFadeInForDialog → HOLD_WORLD_FADE_IN_* on first entry.
   */
  static readonly PARTY_DIALOG_SWITCH_FADE_OUT_LENGTH = 0.75;

  /** SetFade seeds elapsed to 0.1 (0x3dcccccd). */
  static readonly ELAPSED_SEED = 0.1;

  /** Draw hitch clamp: only advance when frame dt < 5s. */
  static readonly HITCH_CLAMP_SEC = 5.0;

  /** IsGlobalFadeObscuring threshold (alpha > 0.001). */
  static readonly OBSCURING_ALPHA = 0.001;

  static nowMs(): number {
    if(FadeOverlayManager._testNowMs !== undefined){
      return FadeOverlayManager._testNowMs;
    }
    if(typeof performance !== 'undefined' && typeof performance.now === 'function'){
      return performance.now();
    }
    return Date.now();
  }

  static Initialize(){
    FadeOverlayManager.plane.position.z = 499;
    FadeOverlayManager.plane.renderOrder = FadeOverlayManager.FADE_RENDER_ORDER;
    commitGuiTransform(FadeOverlayManager.plane);
    FadeOverlayManager.material.visible = false;
    // Renderer-neutral: the fade as a solid quad (hidden with the material).
    const material = FadeOverlayManager.material;
    FadeOverlayManager.plane.userData.guiSolid = {
      get color() { return material.color; },
      get opacity() { return material.opacity; },
      minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5,
    } satisfies GUISolidQuad;
    GameState.scene_gui.add( FadeOverlayManager.plane );
  }

  /**
   * Clear fade state and hide the overlay (StopGlobalFade / unload).
   * Also clears holdForScript.
   */
  static Reset(){
    FadeOverlayManager.changes++;
    FadeOverlayManager.setDialogFade(false);
    FadeOverlayManager.holdForScript = false;
    FadeOverlayManager.duration = 0;
    FadeOverlayManager.elapsed = 0;
    FadeOverlayManager.wait = 0;
    FadeOverlayManager.lastFadeTickMs = 0;
    FadeOverlayManager.state = FadeOverlayState.NONE;
    FadeOverlayManager.material.opacity = 0;
    FadeOverlayManager.material.visible = false;
  }

  /** Hide overlay without clearing holdForScript (death UI drain). */
  static Stop(){
    FadeOverlayManager.changes++;
    FadeOverlayManager.setDialogFade(false);
    FadeOverlayManager.duration = 0;
    FadeOverlayManager.elapsed = 0;
    FadeOverlayManager.wait = 0;
    FadeOverlayManager.lastFadeTickMs = 0;
    FadeOverlayManager.state = FadeOverlayState.NONE;
    FadeOverlayManager.material.opacity = 0;
    FadeOverlayManager.material.visible = false;
  }

  static isFading(): boolean {
    return FadeOverlayManager.state === FadeOverlayState.FADING_IN ||
           FadeOverlayManager.state === FadeOverlayState.FADING_OUT;
  }

  /** IsGlobalFadeObscuring — panel alpha > 0.001. */
  static isObscuring(): boolean {
    return FadeOverlayManager.material.visible &&
           FadeOverlayManager.material.opacity > FadeOverlayManager.OBSCURING_ALPHA;
  }

  /** IsFadeDone: inactive (elapsed==0 / terminal state) or elapsed > wait + length. */
  static isFadeDone(): boolean {
    if(FadeOverlayManager.state === FadeOverlayState.NONE ||
       FadeOverlayManager.state === FadeOverlayState.FADED_IN ||
       FadeOverlayManager.state === FadeOverlayState.FADED_OUT){
      return true;
    }
    return FadeOverlayManager.elapsed > FadeOverlayManager.wait + FadeOverlayManager.duration;
  }

  /**
   * Fade out (StartGlobalFade dir=0). No-op while holdForScript is set.
   * Instant length 0 → snap to opaque (FADED_OUT).
   */
  static FadeOut(duration = 0, r = 0, g = 0, b = 0, nWait = 0){
    if(FadeOverlayManager.holdForScript){
      return;
    }
    FadeOverlayManager.beginFade(FadeOverlayState.FADING_OUT, duration, r, g, b, nWait);
  }

  /**
   * Fade in (StartGlobalFade dir=1). No-op while holdForScript is set.
   * Callers that must lift the hold (SetGlobalFadeIn) clear holdForScript first.
   * Instant length 0 → snap to clear (FADED_IN).
   */
  static FadeIn(duration = 0, r = 0, g = 0, b = 0, nWait = 0){
    if(FadeOverlayManager.holdForScript){
      return;
    }
    FadeOverlayManager.beginFade(FadeOverlayState.FADING_IN, duration, r, g, b, nWait);
  }

  /**
   * Dialog node fade (HandleDialogEntry → letterbox SetFade). Lasts until the
   * next fade or the end of the conversation (EndDialogFade).
   */
  static DialogFade(fadeOut: boolean, duration = 0, r = 0, g = 0, b = 0, nWait = 0){
    if(FadeOverlayManager.holdForScript){
      return;
    }
    if(fadeOut){
      FadeOverlayManager.FadeOut(duration, r, g, b, nWait);
    }else{
      FadeOverlayManager.FadeIn(duration, r, g, b, nWait);
    }
    FadeOverlayManager.setDialogFade(true);
  }

  private static setDialogFade(dialogFade: boolean){
    FadeOverlayManager.dialogFade = dialogFade;
    FadeOverlayManager.plane.renderOrder = dialogFade
      ? FadeOverlayManager.DIALOG_FADE_RENDER_ORDER
      : FadeOverlayManager.FADE_RENDER_ORDER;
  }

  /** The conversation ended: its letterbox, and any fade on it, goes away. */
  static EndDialogFade(){
    if(!FadeOverlayManager.dialogFade){
      return;
    }
    FadeOverlayManager.setDialogFade(false);
    // SetFadeUntilScript: only SetGlobalFadeIn lifts it.
    if(FadeOverlayManager.holdForScript){
      return;
    }
    FadeOverlayManager.Stop();
  }

  static FadeInFromCutscene(){
    if(FadeOverlayManager.holdForScript){
      return;
    }
    if(FadeOverlayManager.state == FadeOverlayState.FADED_OUT || FadeOverlayManager.state == FadeOverlayState.FADING_OUT){
      FadeOverlayManager.FadeIn(
        FadeOverlayManager.HOLD_WORLD_FADE_IN_LENGTH,
        0, 0, 0,
        FadeOverlayManager.HOLD_WORLD_FADE_IN_WAIT
      );
    }
  }

  private static beginFade(
    state: FadeOverlayState.FADING_IN | FadeOverlayState.FADING_OUT,
    duration: number,
    r: number,
    g: number,
    b: number,
    nWait: number
  ){
    const length = Math.max(0, duration);
    const wait = Math.max(0, nWait);
    FadeOverlayManager.changes++;
    FadeOverlayManager.setDialogFade(false);
    FadeOverlayManager.material.visible = true;
    FadeOverlayManager.material.color.setRGB(r, g, b);
    FadeOverlayManager.duration = length;
    FadeOverlayManager.wait = wait;
    FadeOverlayManager.elapsed = FadeOverlayManager.ELAPSED_SEED;
    // Unarmed until first Update — ignores async gap before first gameplay Draw.
    FadeOverlayManager.lastFadeTickMs = 0;
    FadeOverlayManager.state = state;

    // SetFade: out starts α=0, in starts α=1.
    // Length 0: instant cut to final alpha (out→1, in→0) then terminal state.
    if(length === 0 && wait === 0){
      if(state === FadeOverlayState.FADING_OUT){
        FadeOverlayManager.material.opacity = 1;
        FadeOverlayManager.state = FadeOverlayState.FADED_OUT;
      }else{
        FadeOverlayManager.material.opacity = 0;
        FadeOverlayManager.material.visible = false;
        FadeOverlayManager.state = FadeOverlayState.FADED_IN;
      }
      return;
    }

    FadeOverlayManager.material.opacity = state === FadeOverlayState.FADING_OUT ? 0 : 1;
  }

  private static applyFadeAlpha(): void {
    const wait = FadeOverlayManager.wait;
    const length = FadeOverlayManager.duration;
    const elapsed = FadeOverlayManager.elapsed;

    // Hold start alpha during wait
    if(elapsed <= wait){
      FadeOverlayManager.material.opacity =
        FadeOverlayManager.state === FadeOverlayState.FADING_OUT ? 0 : 1;
      FadeOverlayManager.material.visible = true;
      return;
    }

    const t = length > 0 ? Math.min((elapsed - wait) / length, 1) : 1;
    let targetOpacity: number;
    switch(FadeOverlayManager.state){
      case FadeOverlayState.FADING_IN:
        targetOpacity = 1 - t;
        break;
      case FadeOverlayState.FADING_OUT:
        targetOpacity = t;
        break;
      default:
        return;
    }

    FadeOverlayManager.material.opacity = Math.max(0, Math.min(1, targetOpacity));
    FadeOverlayManager.material.visible = true;

    if(elapsed > wait + length){
      switch(FadeOverlayManager.state){
        case FadeOverlayState.FADING_IN:
          FadeOverlayManager.material.visible = false;
          FadeOverlayManager.material.opacity = 0;
          FadeOverlayManager.state = FadeOverlayState.FADED_IN;
          break;
        case FadeOverlayState.FADING_OUT:
          FadeOverlayManager.material.opacity = 1;
          FadeOverlayManager.state = FadeOverlayState.FADED_OUT;
          break;
      }
    }
  }

  private static screenOverFade = false;

  /**
   * The galaxy map, party selection, a shop, the in-game screens and pazaak
   * are never covered by a fade: it isn't drawn and stands still meanwhile.
   */
  private static syncScreenOverFade(): boolean {
    const menus = GameState.MenuManager;
    const open = !!menus && [
      menus.MenuGalaxyMap, menus.MenuPartySelection, menus.MenuStore, menus.MenuTop,
      menus.MenuPazaakWager, menus.MenuPazaakSetup, menus.MenuPazaakGame,
    ].some((menu) => menu?.isVisible?.());
    if(open !== FadeOverlayManager.screenOverFade){
      FadeOverlayManager.screenOverFade = open;
      FadeOverlayManager.plane.visible = !open;
    }
    return open;
  }

  /**
   * Draw — wait then linear ramp.
   * Accumulates inter-tick snapshot dt when dt < 5s. First Update after SetFade
   * only arms the clock (no advance). Delta arg unused (call-site compatibility).
   */
  static Update(_delta = 0){
    if(FadeOverlayManager.syncScreenOverFade()){
      FadeOverlayManager.lastFadeTickMs = FadeOverlayManager.nowMs();
      return;
    }
    if(FadeOverlayManager.state === FadeOverlayState.NONE ||
       FadeOverlayManager.state === FadeOverlayState.FADED_IN ||
       FadeOverlayManager.state === FadeOverlayState.FADED_OUT){
      return;
    }

    const now = FadeOverlayManager.nowMs();

    // First Draw after SetFade: arm clock only (same-tick Draw ≈ dt 0).
    if(FadeOverlayManager.lastFadeTickMs === 0){
      FadeOverlayManager.lastFadeTickMs = now;
      FadeOverlayManager.applyFadeAlpha();
      return;
    }

    const dt = Math.max(0, (now - FadeOverlayManager.lastFadeTickMs) / 1000);
    FadeOverlayManager.lastFadeTickMs = now;
    if(dt < FadeOverlayManager.HITCH_CLAMP_SEC){
      FadeOverlayManager.elapsed += dt;
    }

    FadeOverlayManager.applyFadeAlpha();
  }

}
