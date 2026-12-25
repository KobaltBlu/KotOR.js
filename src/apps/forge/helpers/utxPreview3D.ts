/**
 * Whether UTx template tabs should show a 3D model pane.
 *
 * @file utxPreview3D.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { forgeBlueprintsSettings } from "@apps/forge/settings/forgeEditorsSettings";
import type * as KotOR from "@apps/forge/KotOR";

export function utxShouldShow3DPreview(): boolean {
  return ForgeState.hasGameData && forgeBlueprintsSettings.get().show3DPreview;
}

export interface UTXPreviewObject {
  setContext: (context: UI3DRenderer) => void;
  load: () => Promise<void> | void;
  container: KotOR.Gpu.Node;
}

export async function attachUtxModelPreview(
  renderer: UI3DRenderer,
  object: UTXPreviewObject
): Promise<void> {
  object.setContext(renderer);
  if (!utxShouldShow3DPreview()) {
    return;
  }
  try {
    await object.load();
    renderer.attachObject(object.container, false);
  } catch (e) {
    // The blueprint can be edited without its model.
    console.warn("attachUtxModelPreview: no preview", e);
  }
}

export function bindUtxPreviewOnGameData(tab: TabState & { attachPreview: () => Promise<void> }): void {
  const onGameDataChanged = () => {
    void tab.attachPreview();
  };
  ForgeState.addEventListener("onGameDataChanged", onGameDataChanged);
  tab.addEventListener("onTabRemoved", () => {
    ForgeState.removeEventListener("onGameDataChanged", onGameDataChanged);
  });
}
