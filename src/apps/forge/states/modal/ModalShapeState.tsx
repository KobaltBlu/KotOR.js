import React from "react";
import { PictureDialog } from "@apps/forge/components/tabs/tab-spell-designer/PictureDialog";
import type { EditorFile } from "@apps/forge/EditorFile";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { loadShape, readShape, type OpenShape } from "@apps/forge/spell-designer/shapes";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ModalState } from "@apps/forge/states/modal/ModalState";

/** A shape opened from its file, to change its picture without a part that uses it. */
export class ModalShapeState extends ModalState {
  private constructor(shape: OpenShape, isCopy: boolean) {
    super();
    this.title = "Change a Picture";
    this.setView(<PictureDialog shape={shape} isCopy={isCopy} isShape={false} onSaved={() => this.close()} onHide={() => this.close()} />);
  }

  /** Open a shape's file. One from outside the project is saved into it under a name of its own. */
  static async Open(file: EditorFile): Promise<void> {
    const name = file.resref.toLowerCase();
    try {
      const text = new TextDecoder().decode((await file.readFile()).buffer);
      const own = await loadShape(name).catch((): undefined => undefined);
      const shape = readShape(text);
      const isOwn = !!own && JSON.stringify([own.recipe, own.look, own.drawn]) === JSON.stringify([shape.recipe, shape.look, shape.drawn]);
      new ModalShapeState(isOwn ? own : { ...shape, name, isOutdated: false }, !isOwn).attachToModalManager(ForgeState.modalManager);
    } catch (e) {
      console.error("ModalShapeState.Open", e);
      notifyError(`${file.getFilename()} could not be opened. ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
