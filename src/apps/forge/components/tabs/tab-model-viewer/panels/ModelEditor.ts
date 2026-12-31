import type { TabModelViewerState } from "@apps/forge/states/tabs";

/** The tab whose model the panels edit. One that draws the model itself also has what it is drawn with. */
export type ModelEditor =
  & Pick<TabModelViewerState, 'odysseyModel' | 'editModel' | 'renameNode' | 'isOwnNode' | 'currentAnimation'>
  & Partial<Pick<TabModelViewerState, 'ui3DRenderer' | 'model'>>;
