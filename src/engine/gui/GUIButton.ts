import type { GameMenu } from "@engine/gui/GameMenu";
import { GUIControl } from "@engine/gui/GUIControl";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlType } from "@core/enums/gui/GUIControlType";

/**
 * GUIButton class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GUIButton.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIButton extends GUIControl {
  
  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.objectType |= GUIControlTypeMask.GUIButton;
    this.setControlType(GUIControlType.Button);
    //this.widget.position.z = -2; 
  }

  onEnabledChanged(enabled: boolean){
    if(!enabled){
      this.activePulseText = false;
      this.hover = false;
      this.applyChromeHoverState(false);
    }
    this.applyEnabledTextColor(enabled);
  }

  onHoverIn(silent: boolean = false){
    // A list lights its selected row; pointing at one in a click-to-select list does nothing.
    if(this.list){
      this.mouseOver = true;
      if(this.list.shouldHoverSelect()) super.onHoverIn(silent);
      return;
    }
    super.onHoverIn(silent);
    if(this.disableSelection) return;
    if(!this.disableHover){
      this.activePulseText = true;
      this.setTextColor(this.defaultHighlightColor.r, this.defaultHighlightColor.g, this.defaultHighlightColor.b);
      this.text.material.needsUpdate = true;
    }else{
      this.hover = false;
      this.setTextColor(this.defaultColor.r, this.defaultColor.g, this.defaultColor.b);
      this.text.material.needsUpdate = true;
    }
  }

  onHoverOut(){
    this.activePulseText = false;
    super.onHoverOut();
    if(this.list || this.disableSelection) return;
    this.setTextColor(this.defaultColor.r, this.defaultColor.g, this.defaultColor.b);
    this.text.material.needsUpdate = true;
  }

}
