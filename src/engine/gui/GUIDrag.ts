import { Mouse } from "@engine/controls/Mouse";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import type { GUIControl } from "@engine/gui/GUIControl";
import type { GUIMaterial } from "@engine/gui/GUIMaterial";
import { GUIGroup, GUIMesh } from "@engine/gui/GUINode";

/** Makes a control's picture something the player can pick up with the mouse. */
export interface IGUIDragSource {
  /** Text carried along with the picture. */
  label?: GUIControl;
  canDrag(): boolean;
  /** The picture was let go; the cursor is where it was dropped. */
  onDrop(): void;
}

/** Pixels the mouse must move from the press, on either axis, before a drag starts. */
export const GUI_DRAG_START_DISTANCE = 12;
const DRAG_RENDER_ORDER = 5100;

/** The one drag in progress: a copy of the control's picture follows the cursor. */
export class GUIDrag {
  static control: GUIControl | undefined;
  private static ghost: GUIGroup | undefined;

  static get active(): boolean {
    return !!GUIDrag.control;
  }

  /** The mouse moved with `control` pressed. */
  static track(control: GUIControl, clientX: number, clientY: number){
    if(!GUIDrag.control){
      if(!control.drag || !Mouse.movedSincePress(clientX, clientY, GUI_DRAG_START_DISTANCE) || !control.drag.canDrag()) return;
      GUIDrag.start(control);
    }
    GUIDrag.follow();
  }

  /** The button was released: put the copy away and let the control react. */
  static drop(){
    const control = GUIDrag.control;
    GUIDrag.cancel();
    if(control?.drag?.canDrag()) control.drag.onDrop();
  }

  static cancel(){
    GUIDrag.control = undefined;
    GUIDrag.ghost?.removeFromParent();
    GUIDrag.ghost = undefined;
  }

  private static start(control: GUIControl){
    GUIDrag.control = control;
    const ghost = GUIDrag.ghost = new GUIGroup();
    ghost.add(GUIDrag.copyMesh(control.chrome.mesh, DRAG_RENDER_ORDER));
    const label = control.drag!.label;
    if(label?.isVisible()){
      const text = GUIDrag.copyMesh(label.text.mesh, DRAG_RENDER_ORDER + 1);
      text.position.x += label.widget.position.x - control.widget.position.x;
      text.position.y += label.widget.position.y - control.widget.position.y;
      ghost.add(text);
    }
    control.widget.parent?.add(ghost);
  }

  /** A second node drawing the same picture or text. */
  private static copyMesh(source: GUIMesh<GUIMaterial>, renderOrder: number): GUIMesh<GUIMaterial> {
    const copy = new GUIMesh(source.material);
    Object.assign(copy.userData, source.userData);
    copy.position.copy(source.position);
    copy.scale.copy(source.scale);
    copy.renderOrder = renderOrder;
    return copy;
  }

  private static follow(){
    const control = GUIDrag.control, ghost = GUIDrag.ghost;
    if(!control || !ghost) return;
    const mouse = control.getPanelSpaceUIMouseInt();
    const box = control.getPanelSpaceBox();
    ghost.position.set(
      control.widget.position.x + mouse.x - (box.min.x + box.max.x) / 2,
      control.widget.position.y + mouse.y - (box.min.y + box.max.y) / 2,
      control.widget.position.z
    );
    commitGuiTransform(ghost);
  }
}
