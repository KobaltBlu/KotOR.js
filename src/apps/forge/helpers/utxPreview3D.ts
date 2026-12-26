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
  model?: KotOR.GpuOdysseyModel;
}

interface PreviewSlot {
  /** The object asked for last. */
  wanted?: UTXPreviewObject;
  shown?: UTXPreviewObject;
}

const slots = new WeakMap<UI3DRenderer, PreviewSlot>();

function takeDown(renderer: UI3DRenderer, object: UTXPreviewObject): void {
  renderer.detachObject(object.container);
  try {
    object.model?.dispose();
  } catch (e) {
    console.warn("attachUtxModelPreview: old model not released", e);
  }
}

/** Show `object` in the preview, in place of the one shown before it. */
export async function attachUtxModelPreview(
  renderer: UI3DRenderer,
  object: UTXPreviewObject
): Promise<void> {
  object.setContext(renderer);
  const slot = slots.get(renderer) ?? {};
  slots.set(renderer, slot);
  slot.wanted = object;
  if (!utxShouldShow3DPreview()) {
    return;
  }
  let loaded = false;
  try {
    await object.load();
    loaded = true;
  } catch (e) {
    // The blueprint can be edited without its model.
    console.warn("attachUtxModelPreview: no preview", e);
  }
  if (slot.wanted !== object) {
    if (slot.shown !== object) takeDown(renderer, object);
    return;
  }
  // The old model stays up until its replacement is ready, so the preview doesn't blink.
  if (slot.shown && slot.shown !== object) {
    takeDown(renderer, slot.shown);
    slot.shown = undefined;
  }
  if (loaded) {
    renderer.attachObject(object.container, false);
    slot.shown = object;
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
