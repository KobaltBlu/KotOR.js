import { GameState } from "@engine/runtime/GameState";
import { GameMenu, LBL_MapView } from "@engine/gui";
import type { GUILabel, GUIButton } from "@engine/gui";
import { TextureLoader } from "@engine/loaders";
import { NWScript } from "@engine/nwscript/NWScript";
import { NWScriptInstance } from "@engine/nwscript/NWScriptInstance";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { MapMode } from "@core/enums/engine/MapMode";
import { Mouse } from "@engine/controls";
import type { Waypoint } from "@engine/module/Waypoint";
import { CExoLocString } from "@core/resource/CExoLocString";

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
          this.LBL_MapNote.setText(mapNote.mapNote.getValue())
        }
      });

      this.BTN_PRTYSLCT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manager.MenuPartySelection.open();
      });

      this.BTN_RETURN.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
        if(!GameState.module.area.unescapable){
          if(this.onTransitScript instanceof NWScriptInstance)
            this.onTransitScript.run();
        }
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

  update(delta = 0) {
    super.update(delta);
    if (!this.bVisible)
      return;

    if (!GameState.module.area.miniGame) {
      const oPC = GameState.PartyManager.getCurrentPlayer();

      // update minimap — full map uses creature yaw (SetPartyMemberWorldOrientation)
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

    this.LBL_MapNote.setText('');
    this.miniMap.mapNoteSelected = this.miniMap.areaMap.getRevealedMapNotes()[0];
    if(this.miniMap.mapNoteSelected){
      this.LBL_MapNote.setText(this.miniMap.mapNoteSelected.mapNote.getValue());
    }

    if(this.BTN_PRTYSLCT) this.BTN_PRTYSLCT.disableSelection = (GameState.module.area.unescapable);
    if(this.BTN_RETURN) this.BTN_RETURN.disableSelection = (GameState.module.area.unescapable);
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
    this.LBL_MapNote.setText(note?.mapNote?.getValue?.() ?? '');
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
