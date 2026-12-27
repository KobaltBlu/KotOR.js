import { MapMode } from "@core/enums/engine/MapMode";
import { LBL_MapView } from "@engine/gui";
import type { GUILabel, GUIButton } from "@engine/gui";
import type { Waypoint } from "@engine/module/Waypoint";
import { CExoLocString } from "@core/resource/CExoLocString";
import { MenuMap as K1_MenuMap } from "@engine/games/kotor/menu/MenuMap";

/**
 * MenuMap class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuMap.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMap extends K1_MenuMap {

  declare LBL_Map: GUILabel;
  declare LBL_MapNote: GUILabel;
  declare BTN_RETURN: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_Area: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare LBL_BAR4: GUILabel;
  declare LBL_BAR5: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare BTN_EXIT: GUIButton;
  declare BTN_UP: GUIButton;
  declare BTN_DOWN: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'map_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.LBL_MapNote.setText('');
      this.LBL_Map.addEventListener('click', (e) => {
        e.stopPropagation();
        const mapNote: Waypoint = this.miniMap.onClick();
        if(mapNote && mapNote.mapNote instanceof CExoLocString){
          this.setMapNote(mapNote.mapNote.getValue());
        }
      });

      // TSL's map has no way back to the Ebon Hawk.
      this.BTN_RETURN.hide();

      // Up and down step to the previous and next map note.
      this.BTN_UP?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleMapNote(-1);
      });
      this.BTN_DOWN?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cycleMapNote(1);
      });
      this.BTN_UP?.setPulsingAlpha(true, false, true);
      this.BTN_DOWN?.setPulsingAlpha(true, false, true);

      this.BTN_EXIT.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
      this._button_b = this.BTN_EXIT;

      this.miniMap = new LBL_MapView(this.LBL_Map);
      this.miniMap.setControl(this.LBL_Map);
      this.miniMap.setSize(this.LBL_Map.extent.width, this.LBL_Map.extent.height);
      this.miniMap.setMode(MapMode.FULLMAP);

      resolve();
    });
  }
  
}
