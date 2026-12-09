/**
 * Pick a room from any of the game's modules to add to an area.
 *
 * @file ModalRoomBrowserState.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { ModalState } from "@apps/forge/states/modal/ModalState";
import { ModalRoomBrowser } from "@apps/forge/components/modal/ModalRoomBrowser";
import type { CatalogRoom } from "@apps/forge/module-editor/room/roomCatalog";

export interface ModalRoomBrowserOptions {
  /** Rooms already in the area (lower case): shown, but can't be added again. */
  inArea: Set<string>;
  /** The module to open on. */
  module?: string;
  onSelect: (room: CatalogRoom) => void;
  /** Add a room by its model name instead. */
  onByName?: () => void;
}

export class ModalRoomBrowserState extends ModalState {
  options: ModalRoomBrowserOptions;

  constructor(options: ModalRoomBrowserOptions) {
    super();
    this.title = "Add Room";
    this.options = options;
    this.setView(<ModalRoomBrowser modal={this} />);
  }

  select(room: CatalogRoom): void {
    this.options.onSelect(room);
    this.close();
  }
}
