import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GameMenu, commitGuiTransform } from "@engine/gui";
import type { GUILabel } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { DLGNodeType } from "@core/enums";
import { DLGNode } from "@engine/dialog/DLGNode";
import { AudioEmitter } from "@engine/audio/AudioEmitter";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { computeHeightAtPoint } from "@engine/pathfinding/openWalkLocation";
import type { GameObject } from "@engine/module/game-object/GameObject";

/** Kept clear of the bubble at each side of the screen. */
const SAFE_MARGIN = 48;
/** From the bubble's edge to its text. */
const TEXT_INSET = 5;

/**
 * InGameBark class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameBark.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameBark extends GameMenu {

  engineMode: EngineMode = EngineMode.INGAME;
  LBL_BARKTEXT: GUILabel;
  isOverlayGUI = true;
  acceptsPadInput = false;

  /** A bark ends once the party leader is this many metres from its speaker. */
  static readonly BARK_RANGE = 6;
  /** Seconds left to read the text; it runs while the voice plays too. */
  barkTimer: number = 0;
  bHasAudio: boolean = false;
  bAudioPlayed: boolean = false;

  audioNode: AudioBufferSourceNode;
  audioEmitter: AudioEmitter;
  currentEntry: DLGNode;
  /** Who barks. Without one the bark has no position and no range. */
  speaker: GameObject;
  ignoreRange: boolean = false;
  /** Where the bubble goes, and how wide it is beside the minimap. */
  private layoutLeft = 0;
  private layoutTop = 0;
  private layoutWidth = 0;
  /** The corner a script asked for (TSL); -1 keeps the layout's. */
  private screenX = -1;
  private screenY = -1;
  /** Held back while a menu is open. */
  private paused = false;
  /** Cancels in-flight playStreamWave callbacks when a newer bark replaces them. */
  private barkAudioGeneration: number = 0;

  constructor(){
    super();
    // Laid out against the screen edges, not a centred 800x600 panel.
    this.scaleToViewport = false;
    this.scaleWithText = true;
    this.gui_resref = 'barkbubble';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.rememberLayout();
  }

  protected rememberLayout(){
    const extent = this.tGuiPanel.extent;
    this.layoutLeft = extent.left;
    this.layoutTop = extent.top;
    this.layoutWidth = extent.width;
  }

  /**
   * Put the bubble at its corner. It runs the width of the screen while the
   * minimap is off, and is as tall as its text.
   */
  private placeBark(textChanged = false){
    const viewportWidth = GameState.ResolutionManager.getViewportWidth();
    const viewportHeight = GameState.ResolutionManager.getViewportHeight();
    const room = Math.trunc(viewportWidth / this.scale) - SAFE_MARGIN * 2;
    const left = this.screenX != -1 ? this.screenX / this.scale : this.layoutLeft;
    const top = this.screenY != -1 ? this.screenY / this.scale : this.layoutTop;
    let width = GameState.MenuManager.InGameOverlay?.LBL_MAPBORDER?.isVisible() ? this.layoutWidth : room;
    if(GameState.GameKey == GameEngineType.TSL){
      width = Math.min(width, room - left);
    }

    const panel = this.tGuiPanel;
    const label = this.LBL_BARKTEXT;
    if(textChanged || panel.extent.width != width){
      label.extent.width = width - TEXT_INSET * 2;
      label.updateTextGeometry(label.getText());
      label.extent.height = Math.ceil(label.textSize.y);
      label.placeText();
      label.widget.position.set(0, 0, label.widget.position.z);
      commitGuiTransform(label.widget);
      panel.extent.width = width;
      panel.extent.height = label.extent.height + TEXT_INSET * 2;
      panel.resizeControl();
    }
    const x = -viewportWidth / 2 + (left + width / 2) * this.scale;
    const y = viewportHeight / 2 - (top + panel.extent.height / 2) * this.scale;
    if(panel.widget.position.x != x || panel.widget.position.y != y){
      panel.widget.position.x = x;
      panel.widget.position.y = y;
      commitGuiTransform(panel.widget);
    }
  }
  
  /** How far down the screen the bark reaches, in pixels, or undefined when there is none. */
  getScreenBottom(): number | undefined {
    if(!this.isVisible()) return undefined;
    const height = this.tGuiPanel.extent.height * this.scale;
    return GameState.ResolutionManager.getViewportHeight() / 2 - this.tGuiPanel.widget.position.y + height / 2;
  }

  bark(
    entry: DLGNode,
    screenX: number = -1,
    screenY: number = -1,
    options: { speaker?: GameObject; ignoreRange?: boolean } = {},
  ) {

    const outText = this.gameStringParse(entry.text);
    console.log('bark', entry, outText);

    if (!entry || !outText?.length) {
      return;
    }

    const audioGeneration = ++this.barkAudioGeneration;
    this.resetCurrentEntryLIP();
    this.stopBarkAudio();

    if(entry.dialog){
      entry.initProperties();
    }
    // The barking object moves its lips, whoever the line names.
    if(options.speaker){
      entry.speaker = options.speaker;
    }
    this.paused = false;
    this.currentEntry = entry;
    this.speaker = options.speaker;
    this.ignoreRange = !!options.ignoreRange;

    this.bHasAudio = false;
    this.bAudioPlayed = false;
    this.barkTimer = outText.length * 0.11 + 1;
    this.show();
    this.LBL_BARKTEXT.setText(entry.getOwnText());
    this.screenX = screenX;
    this.screenY = screenY;
    this.placeBark(true);

    const voResRef = entry.getBarkSoundResRef();
    if (voResRef) {
      this.bHasAudio = true;
      this.bAudioPlayed = false;
      console.log('lip', voResRef);
      void entry.loadLIP(voResRef);
      this.audioEmitter = this.createAudioEmitter();
      this.audioEmitter.playStreamWave(voResRef).then((audioNode) => {
        if(audioGeneration !== this.barkAudioGeneration){
          try { audioNode?.stop?.(0); } catch { /* superseded */ }
          return;
        }
        if(!audioNode){
          // Without the voice the lips stay still.
          this.resetCurrentEntryLIP();
          this.bHasAudio = false;
          this.bAudioPlayed = true;
          return;
        }
        this.audioNode = audioNode;
        this.bHasAudio = true;
        audioNode.onended = () => {
          if(audioGeneration === this.barkAudioGeneration){
            this.bAudioPlayed = true;
          }
        };
        if(this.paused){ this.audioEmitter.pauseCurrentSound(); }
      }).catch(() => {
        if(audioGeneration !== this.barkAudioGeneration){ return; }
        this.resetCurrentEntryLIP();
        this.bHasAudio = false;
        this.bAudioPlayed = true;
      });
    } else {
      this.bAudioPlayed = true;
      this.bHasAudio = false;
    }
  }

  barkFromString(text: string){
    const entry = new DLGNode();
    entry.nodeType = DLGNodeType.ENTRY;
    entry.text = text;
    this.bark(entry);
  }

  /** The voice comes from where the speaker stands as the bark starts. */
  private createAudioEmitter(): AudioEmitter {
    const emitter = new AudioEmitter(AudioEngine.GetAudioEngine(), AudioEngineChannel.VO);
    const speaker = this.speaker;
    emitter.type = speaker ? AudioEmitterType.POSITIONAL : AudioEmitterType.GLOBAL;
    emitter.setPriorityGroupId(AudioPriorityGroup.BARK_BUBBLES);
    emitter.setVolume(127);
    if(speaker){
      const { x, y } = speaker.position;
      let z = speaker.position.z;
      if(GameState.GameKey == GameEngineType.TSL){
        z = Math.max(z, computeHeightAtPoint(speaker.area, speaker.position) + 0.5);
      }
      emitter.setPosition(x, y, z);
    }
    emitter.load();
    return emitter;
  }

  /** The speaker is gone, or the party leader has walked away from it. */
  private isOutOfRange(): boolean {
    const leader = GameState.PartyManager.party[0];
    if(!this.speaker || !leader){ return false; }
    if(this.speaker.destroyed){ return true; }
    return !this.ignoreRange
      && leader.position.distanceToSquared(this.speaker.position) >= InGameBark.BARK_RANGE * InGameBark.BARK_RANGE;
  }

  barkFromStringRef(strRef: number, screenX: number = -1, screenY: number = -1, speaker?: GameObject){
    const tlkString = GameState.TLKManager.GetStringById(strRef);
    if(!tlkString){ return; }
    const entry = new DLGNode();
    entry.nodeType = DLGNodeType.ENTRY;
    entry.text = tlkString.Value;
    entry.textStrRef = strRef;
    this.bark(entry, screenX, screenY, { speaker });
  }

  update(delta = 0){
    super.update(delta);
    if(this.currentEntry && this.isOutOfRange()){
      this.close();
      return;
    }
    if(this.currentEntry){ this.placeBark(); }
    this.barkTimer = Math.max(0, this.barkTimer - delta);
    // The voice was cut off for being out of earshot: the text stays to be read.
    if(this.audioNode && this.audioEmitter?.currentSound !== this.audioNode){
      this.bHasAudio = this.bAudioPlayed;
    }
    if(this.bHasAudio){
      if(this.bAudioPlayed){
        this.close();
      }
    }else{
      if(!this.barkTimer){
        this.close();
      }else{
        this.show();
      }
    }
  }

  /** Hide the bubble and hold its voice while a menu is open. */
  pause(){
    if(!this.currentEntry || this.paused){ return; }
    this.paused = true;
    this.hide();
    this.audioEmitter?.pauseCurrentSound();
  }

  /** The menu closed: the bubble comes back and its voice plays on. */
  resume(){
    if(!this.paused){ return; }
    this.paused = false;
    if(this.audioNode && this.audioEmitter){
      this.audioNode = this.audioEmitter.resumeCurrentSound();
    }
    this.show();
  }

  close(){
    super.close();
    this.paused = false;
    this.barkAudioGeneration++;
    this.stopBarkAudio();
    this.resetCurrentEntryLIP();
    this.currentEntry = undefined;
    this.speaker = undefined;
    this.ignoreRange = false;
    this.bHasAudio = false;
    this.bAudioPlayed = false;
    this.barkTimer = 0;
  }

  stopBarkAudio(){
    this.audioEmitter?.destroy();
    this.audioEmitter = undefined;
    if(!this.audioNode){ return; }
    this.audioNode.onended = undefined;
    try {
      this.audioNode.stop(0);
    } catch {
      // Source may already be stopped.
    }
    this.audioNode = undefined;
  }

  resetCurrentEntryLIP(){
    if(typeof this.currentEntry?.resetLIP === 'function'){
      this.currentEntry.resetLIP();
    }
  }
  
}
