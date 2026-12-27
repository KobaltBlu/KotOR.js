import { GameState } from "@engine/runtime/GameState";
import { GUIInventoryItem } from "@engine/gui/proto-item/GUIInventoryItem";
import type { UpgradeItemSource } from "@engine/games/itemUpgrade";

const TLK_EQUIPPED = 32346;

/**
 * GUIWorkbenchItem - a row of the workbench's item list. An item someone is
 * wearing says so after its name.
 *
 * @file GUIWorkbenchItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIWorkbenchItem extends GUIInventoryItem {

  protected getRowText(): string {
    const name = super.getRowText();
    const sources = (this.menu as unknown as { sources?: UpgradeItemSource[] }).sources;
    if(!sources?.some((source) => source.item === this.node && source.equipped)) return name;
    return `${name} (${GameState.TLKManager.GetStringById(TLK_EQUIPPED).Value})`;
  }

}
