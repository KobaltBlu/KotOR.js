import type { GUIProgressBar, GUILabel } from "@engine/gui";
import { LoadScreen as K1_LoadScreen } from "@engine/games/kotor/menu/LoadScreen";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";

/**
 * LoadScreen class.
 *
 * (loadscreen_p).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file LoadScreen.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class LoadScreen extends K1_LoadScreen {

  engineMode: EngineMode = EngineMode.LOADING;
  declare PB_PROGRESS: GUIProgressBar;
  declare LBL_HINT: GUILabel;
  declare LBL_LOGO: GUILabel;
  declare LBL_LOADING: GUILabel;

  protected hintUntilProgress = 95;

  constructor(){
    super();
    this.gui_resref = 'loadscreen_p';
    this.background = 'blackfill';
    this.voidFill = true;
    this.panelEdgeFade = 0.12;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve) => {
      this.LBL_HINT.hide();
      this.defaultTex = this.tGuiPanel.getFillTexture();
      resolve();
    });
  }

  protected nextLongLoadHint(moduleName: string): number {
    return moduleName ? this.nextStoryHint(moduleName) : this.nextGameplayHint();
  }

  /**
   * TSL's story hints belong to an area: the first digit of the module's name.
   * Each area has its own place in the table, which is searched on from there.
   */
  protected nextStoryHint(moduleName: string): number {
    const area = moduleName.charCodeAt(0) - 48;
    if(!(area >= 0 && area <= 9)) return 0;
    const places = GameState.PartyManager.StoryHints;
    const tries = (GameState.TwoDAManager.datatables.get('loadstoryhints')?.RowCount || 0) + 1;
    for(let i = 0; i <= tries; i++){
      const row = places[area] | 0;
      const rowArea = this.hintCell('loadstoryhints', row, 'areanumber');
      if(rowArea === undefined){
        places[area] = 0;
        continue;
      }
      places[area] = (row + 1) & 0xFF;
      if(rowArea === area) return this.hintCell('loadstoryhints', row, 'storyhint') ?? 0;
    }
    return 0;
  }

}
