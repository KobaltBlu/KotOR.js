import type { SaveGame } from "@engine/save/SaveGame";
import { GameState } from "@engine/runtime/GameState";
import { GUIProtoItem } from "@engine/gui";
import type { GameMenu, GUIControl } from "@engine/gui";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { rgbArgs, TSL_TEXT_PALETTE } from "@engine/gui/guiTextPalette";
import { isDialogGameModded } from "@engine/managers/cutscene/dialogCamera";
import { formatTlkWithCustoms, tlkText } from "@engine/world/tlkTokens";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { GFFStruct } from "@core/resource/GFFStruct";

const TLK_AUTO_SAVE = 1593;
const TLK_QUICK_SAVE = 48752;
/** "<CUSTOM0> : <CUSTOM1>", number and name, then the time on its own line. */
const TLK_SAVE_ROW = 48753;
/** "<CUSTOM0> <CUSTOM1>, <CUSTOM2> - <CUSTOM3>:<CUSTOM4>:<CUSTOM5>": month, day, year, hour, minute, second. */
const TLK_SAVE_TIME = 49126;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const twoDigits = (num: number) => String(num).padStart(2, '0');

/**
 * GUISaveGameItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUISaveGameItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUISaveGameItem extends GUIProtoItem {

  declare node: SaveGame;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    // Fixed-pitch row: do not grow the extent to wrapped text.
    this.listRowAlignExtentToWrappedText = false;
  }

  /**
   * base row extent — TSL GUI ctor builds
   * {left 0, top 0, width 0, height 0x24} then scales height by GetResolutionTextScalar
   * (1.0 below 2048px) before Initialize. Row height
   * is 36 at base resolution; the PROTOITEM GFF height is never used for the row.
   */
  getProtoBaseExtent(_list: GUIListBox): ProtoRowExtent {
    return { left: 0, top: 0, width: 0, height: 36 };
  }

  getNodeName(){
    if(this.node.isNewSave) return this.node.getFullName();
    const at = this.node.getShownTime();
    const time = !at ? '' : formatTlkWithCustoms(TLK_SAVE_TIME, [
      MONTHS[at.getUTCMonth()], twoDigits(at.getUTCDate()), String(at.getUTCFullYear()),
      twoDigits(at.getUTCHours()), twoDigits(at.getUTCMinutes()), twoDigits(at.getUTCSeconds()),
    ]);
    if(this.node.getIsAutoSave()) return tlkText(TLK_AUTO_SAVE) + "\n" + time;
    if(this.node.getIsQuickSave()) return tlkText(TLK_QUICK_SAVE) + "\n" + time;
    return formatTlkWithCustoms(TLK_SAVE_ROW, [String(this.node.SAVENUMBER), this.node.getSaveName(), time]);
  }

  /** Made with override files in use when the game now has none, or the other way round. */
  isModdedMismatch(): boolean {
    if(this.node.isNewSave) return false;
    return this.node.MODDED !== isDialogGameModded(GameState.Flags?.EnableOverride, !!ConfigClient.get('look_in_override'));
  }

  createControl(){
    try{
      if(this.isModdedMismatch()) this.defaultColor.setRGB(...rgbArgs(TSL_TEXT_PALETTE.disabled));
      super.createControl();
      const modded = !this.node.isNewSave && this.node.MODDED;
      this.setText((modded ? '[Modded] ' : '') + this.getNodeName());
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

}
