import { GameState } from "@engine/runtime/GameState";
import { GameMenu, LBL_MapView } from "@engine/gui";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUILabel, GUIButton } from "@engine/gui";
import { TextureLoader } from "@engine/loaders";
import { NWScript } from "@engine/nwscript/NWScript";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { MapMode } from "@core/enums/engine/MapMode";
import { Mouse } from "@engine/controls";
import type { Waypoint } from "@engine/module/Waypoint";
import { CExoLocString } from "@core/resource/CExoLocString";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { askHostToLeave } from "@engine/multiplayer/multiplayerRole";
import type { Creature } from "@engine/module/creature/Creature";

/** "Map Note", put before the selected note's text. */
const TLK_MAP_NOTE = 349;
/** Why the party can't leave: the area won't let it, it's split up, or enemies have seen it. */
const TLK_CANT_LEAVE_AREA = 38451;
const TLK_PARTY_APART = 38452;
const TLK_ENEMIES_NEAR = 38462;
/** The party counts as together within 30m of the character in control. */
const PARTY_TOGETHER_RANGE = 30;
/** Tutorials: the map, and the Return button. */
const TUTORIAL_MAP = 13;
const TUTORIAL_RETURN = 39;
/** A creature this hostile or worse (reputation 0-10) is an enemy. */
const HOSTILE_REPUTATION = 10;

const GREY = { r: 0.5, g: 0.5, b: 0.5 };
const WHITE = { r: 1, g: 1, b: 1 };

/**
 * MenuMap class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuMap.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMap extends GameMenu {

  LBL_Map: GUILabel;
  LBL_MapNote: GUILabel;
  LBL_Area: GUILabel;
  LBL_COMPASS: GUILabel;
  BTN_UP: GUIButton;
  BTN_DOWN: GUIButton;
  BTN_PRTYSLCT: GUIButton;
  BTN_RETURN: GUIButton;
  BTN_EXIT: GUIButton;

  onOpenScript: NWScriptInstance;
  openScript: string;

  onTransitScript: NWScriptInstance;
  transitScript: string;
  miniMap: LBL_MapView;
  /** The party can leave from here: party selection and Return work. */
  canLeave = true;
  /** Return to the Ebon Hawk is on offer. */
  canReturn = false;
  /** What to tell the player when they can't leave. */
  cantLeaveStrRef = 0;

  constructor(){
    super();
    this.gui_resref = 'map';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.childMenu = this.manager.MenuTop;
    return new Promise<void>( async (resolve, reject) => {
      this.LBL_MapNote.setText('');
      this.LBL_Map.addEventListener('click', (e) => {
        e.stopPropagation();
        const mapNote: Waypoint = this.miniMap.onClick();
        if(mapNote && mapNote.mapNote instanceof CExoLocString){
          this.setMapNote(mapNote.mapNote.getValue());
        }
      });

      this.BTN_PRTYSLCT.addEventListener('click', (e) => {
        e.stopPropagation();
        if(!this.canLeave){
          this.showCantLeave();
          return;
        }
        this.manager.MenuPartySelection.open();
      });

      this.BTN_RETURN.addEventListener('click', (e) => {
        e.stopPropagation();
        if(GameState.TutorialManager?.showWindow?.(TUTORIAL_RETURN)) return;
        this.askReturnToEbonHawk();
      });

      // Up and down step to the previous and next map note.
      this.BTN_UP?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleMapNote(-1);
      });
      this.BTN_DOWN?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleMapNote(1);
      });

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      // Pad: A opens party selection, X returns to the Ebon Hawk, B leaves.
      this._button_a = this.BTN_PRTYSLCT;
      this._button_x = this.BTN_RETURN;
      this._button_b = this.BTN_EXIT;

      this.openScript = 'k_sup_guiopen';
      this.transitScript = 'k_sup_gohawk';

      this.onOpenScript = NWScript.Load('k_sup_guiopen');
      this.onTransitScript = NWScript.Load('k_sup_gohawk');
      NWScript.SetGlobalScript('k_sup_guiopen', true);
      NWScript.SetGlobalScript('k_sup_gohawk', true);

      this.miniMap = new LBL_MapView(this.LBL_Map);
      this.miniMap.setControl(this.LBL_Map);
      this.miniMap.setSize(this.LBL_Map.extent.width, this.LBL_Map.extent.height);
      this.miniMap.setMode(MapMode.FULLMAP);

      resolve();
    });
  }

  /** "Map Note: " and the note, or nothing. */
  setMapNote(note: string = ''){
    if(!note){
      this.LBL_MapNote.setText('');
      return;
    }
    const prefix = GameState.TLKManager.GetStringById(TLK_MAP_NOTE)?.Value ?? '';
    this.LBL_MapNote.setText(`${prefix}: ${note}`);
  }

  protected showCantLeave(){
    GameState.MenuManager.InGameConfirm.fromStringRef(this.cantLeaveStrRef || TLK_CANT_LEAVE_AREA);
  }

  /** Ask before returning to the Ebon Hawk; on yes, leave the menus and run the return script. */
  protected askReturnToEbonHawk(){
    if(!this.canReturn){
      this.showCantLeave();
      return;
    }
    GameState.MenuManager.InGameConfirm.showConfirmDialog(GameState.PartyManager.ReturnQueryStrRef, () => {
      this.close();
      if(!askHostToLeave()) this.returnToEbonHawk();
    });
  }

  returnToEbonHawk(){
    if(this.onTransitScript instanceof NWScriptInstance) this.onTransitScript.run();
  }

  /** The text that says why the party can't return from here now; 0 when it can. */
  whyNoReturn(): number {
    this.updateLeaveState();
    return this.canReturn ? 0 : this.cantLeaveStrRef || TLK_CANT_LEAVE_AREA;
  }

  /**
   * Whether the party can leave from here. It can't in an area that forbids it,
   * when anyone is more than 30m from the character in control, or while an
   * enemy has eyes on a party member.
   */
  protected updateLeaveState(){
    const party = GameState.PartyManager.party.filter((c) => !!c);
    const leader = GameState.PartyManager.getCurrentPlayer?.() ?? party[0];
    this.cantLeaveStrRef = 0;
    if(GameState.module?.area?.unescapable){
      this.cantLeaveStrRef = TLK_CANT_LEAVE_AREA;
    }else if(leader && party.some((c) => c.position.distanceTo(leader.position) > PARTY_TOGETHER_RANGE)){
      this.cantLeaveStrRef = TLK_PARTY_APART;
    }else if(this.enemyHasSeenParty(party)){
      this.cantLeaveStrRef = TLK_ENEMIES_NEAR;
    }
    this.canLeave = this.cantLeaveStrRef === 0;
    this.canReturn = this.canLeave && GameState.PartyManager.ShowReturnToEbonHawk;
  }

  protected enemyHasSeenParty(party: Creature[]): boolean {
    const creatures = (GameState.module?.area?.creatures ?? []) as Creature[];
    return creatures.some((other) => {
      if(!other || party.includes(other) || other.isDead?.()) return false;
      return party.some((member) =>
        GameState.FactionManager.GetReputation(member, other) <= HOSTILE_REPUTATION &&
        other.hasSeenObject?.(member)
      );
    });
  }

  /** Party selection and Return in their usable or greyed-out colours. */
  protected colourLeaveButtons(){
    const standard = guiTextPalette().standard;
    const paint = (btn: GUIButton, on: boolean) => {
      if(!btn) return;
      const text = on ? standard : GREY;
      const border = on ? WHITE : GREY;
      btn.setTextColor(text.r, text.g, text.b);
      btn.setBorderColor(border.r, border.g, border.b);
    };
    paint(this.BTN_PRTYSLCT, this.canLeave);
    paint(this.BTN_RETURN, this.canReturn);
  }

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;

    if (!GameState.module.area.miniGame) {
      const oPC = GameState.PartyManager.getCurrentPlayer();

      // Centre the map on the character in control, turned to the way the camera faces.
      this.miniMap.setPosition(oPC.position.x, oPC.position.y);
      this.miniMap.setRotation(GameState.FollowerCamera.facing - Math.PI / 2);
      this.miniMap.updateMousePosition(
        Mouse.positionUI.x + (this.LBL_Map.extent.width/2)  + (this.LBL_Map.widget.position.x * -1),
        Mouse.positionUI.y + (this.LBL_Map.extent.height/2) + (this.LBL_Map.widget.position.y * -1),
      )
      this.miniMap.render(delta);
    }
  }

  SetMapTexture(sTexture = '') {
    try {
      TextureLoader.Load(sTexture).then((texture: OdysseyTexture) => {
        this.miniMap.setTexture(texture);
      });
    } catch (e: any) {
      console.error(e);
    }
  }

  show() {
    super.show();
    this.manager.MenuTop.LBLH_MAP.onHoverIn();
    if (this.onOpenScript instanceof NWScriptInstance)
      this.onOpenScript.run();

    this.LBL_Area?.setText(GameState.module?.area?.areaName?.getValue?.() ?? '');
    this.miniMap.mapNoteSelected = this.miniMap.areaMap.getRevealedMapNotes()[0];
    this.setMapNote(this.miniMap.mapNoteSelected?.mapNote?.getValue?.() ?? '');

    this.updateLeaveState();
    this.BTN_RETURN?.setText(GameState.TLKManager.GetStringById(GameState.PartyManager.ReturnStrRef)?.Value ?? '');
    this.colourLeaveButtons();
    GameState.TutorialManager?.showWindow?.(TUTORIAL_MAP);
  }

  /** A always opens party selection here; the map has no other control to press. */
  triggerControllerAPress() {
    if(this.padTarget() !== this){ super.triggerControllerAPress(); return; }
    this._button_a?.click();
  }

  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    this.addPadGlyph(glyphs, 'a', this._button_a);
    return glyphs;
  }

  triggerControllerBumperLPress() {
    this.manager.MenuTop.BTN_JOU.click();
  }

  triggerControllerBumperRPress() {
    this.manager.MenuTop.BTN_OPT.click();
  }
  

  /** Select the previous (-1) or next (+1) revealed map note. */
  cycleMapNote(step: number) {
    const notes = this.miniMap?.areaMap?.getRevealedMapNotes?.() || [];
    if(!notes.length) return;
    const at = notes.indexOf(this.miniMap.mapNoteSelected);
    const index = at < 0
      ? (step > 0 ? 0 : notes.length - 1)
      : (at + step + notes.length) % notes.length;
    const note = notes[index];
    this.miniMap.mapNoteSelected = note;
    this.setMapNote(note?.mapNote?.getValue?.() ?? '');
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
  }

  /** Left / right step through map notes. */
  triggerControllerDLeftPress() {
    this.cycleMapNote(-1);
  }

  triggerControllerDRightPress() {
    this.cycleMapNote(1);
  }

}
