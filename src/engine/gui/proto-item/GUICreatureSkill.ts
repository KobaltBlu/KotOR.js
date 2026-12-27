import { GameMenu, GUIButton, GUIControl, GUIProtoItem, commitGuiTransform } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { GFFStruct } from "@core/resource/GFFStruct";
import type { TalentSkill } from "@engine/talents/TalentSkill";
import type { TalentFeat } from "@engine/talents/TalentFeat";
import {
  applyProtoItemHexMap,
  applyProtoSelectVisuals,
  enqueueProtoIconLoad,
} from "@engine/gui/proto-item/protoItemVisuals";
import { getPlainRowChrome } from "@engine/gui/proto-item/itemRowChrome";
import { createGuiSpriteNode, type GUISpriteNode } from "@engine/gui/guiSpriteNode";
import { GUIGroup } from "@engine/gui/GUINode";

/** Duck type for SetSkill payloads (skill / feat / power). */
export type SkillEntryNode = {
  getName: () => string;
  getIcon: () => string;
};

/**
 * GUICreatureSkill class.
 *
 * — icon + name row used by abilities skills list
 * and GUI (granted feats popup).
 *
 * @file GUICreatureSkill.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUICreatureSkill extends GUIProtoItem {

  declare node: TalentSkill | TalentFeat | SkillEntryNode;

  buttonLabel: GUIButton;
  buttonIcon: GUIButton;
  hexSprite: GUISpriteNode;
  iconSprite: GUISpriteNode;

  private _iconLoadStarted = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.listRowAlignExtentToWrappedText = false;
  }

  /**
   * Initialize — SetExtent width = viewport - 2*padding,
   * height 0x2a (42). K1; TSL ftol(scalar * 42.0).
   */
  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    const vw = typeof list.getViewportWidth === 'function'
      ? list.getViewportWidth()
      : list.extent.width - (list.scrollbar ? list.scrollbar.extent.width : 0);
    const width = Math.max(1, asExtentInt(vw - list.padding * 2));
    return { left: 0, top: 0, width, height: 42 };
  }

  buildChrome(){}
  buildText(){}

  private resolveName(): string {
    const node = this.node as SkillEntryNode;
    if(typeof node?.getName === 'function'){
      return node.getName() || '';
    }
    return '';
  }

  private resolveIcon(): string {
    const node = this.node as SkillEntryNode;
    if(typeof node?.getIcon === 'function'){
      return node.getIcon() || 'inone';
    }
    return 'inone';
  }

  createControl(){
    try{
      super.createControl();

      const spacing = 2;
      const protoWidth = asExtentInt(this.extent.width);
      const protoHeight = asExtentInt(this.extent.height) - spacing;
      const iconWidth = protoHeight;
      const iconHeight = protoHeight;
      const labelWidth = asExtentInt(protoWidth - iconWidth - asExtentInt(this.parent.border.inneroffset));

      this.buttonLabel = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonLabel.setExtentLeft(0);
      this.buttonLabel.setExtentWidth(labelWidth);
      this.buttonLabel.setExtentHeight(protoHeight);
      this.buttonLabel.setText(this.resolveName());
      this.buttonLabel.autoCalculatePosition = false;
      this.children.push(this.buttonLabel);

      const _buttonWidget = this.buttonLabel.createControl();
      _buttonWidget.position.x = truncDiv(protoWidth - asExtentInt(this.buttonLabel.extent.width), 2);
      _buttonWidget.position.y = 0;
      _buttonWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonWidget);
      this.widget.add(_buttonWidget);

      this.buttonIcon = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonIcon.setText('');
      this.buttonIcon.disableTextAlignment();
      this.buttonIcon.setExtentWidth(iconWidth);
      this.buttonIcon.setExtentHeight(iconHeight);
      this.buttonIcon.setExtentTop(0);
      this.buttonIcon.setExtentLeft(0);
      this.buttonIcon.disableBorder();
      this.buttonIcon.disableHighlight();
      this.buttonIcon.hasText = true;
      this.buttonIcon.autoCalculatePosition = false;
      this.children.push(this.buttonIcon);

      const _buttonIconWidget = this.buttonIcon.createControl();
      _buttonIconWidget.position.x = -truncDiv(protoWidth - asExtentInt(this.buttonIcon.extent.width), 2);
      _buttonIconWidget.position.y = 0;
      _buttonIconWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonIconWidget);
      this.widget.add(_buttonIconWidget);

      this.iconSprite = createGuiSpriteNode();
      const iconNode = this.iconSprite.node;
      const iconSize = GameState.GameKey == GameEngineType.TSL ? asExtentInt(this.extent.height * 0.8) : 32;
      iconNode.scale.x = iconSize;
      iconNode.scale.y = iconSize;
      iconNode.position.z = 2;
      commitGuiTransform(iconNode);

      this.hexSprite = createGuiSpriteNode();
      const hexNode = this.hexSprite.node;
      hexNode.scale.x = iconWidth;
      hexNode.scale.y = iconWidth;
      hexNode.position.z = 1;
      commitGuiTransform(hexNode);

      applyProtoItemHexMap(this.hexSprite, 1);

      const spriteGroup = new GUIGroup();
      spriteGroup.add(hexNode);
      spriteGroup.add(iconNode);
      _buttonIconWidget.add(spriteGroup);

      this.onSelect = () => {
        applyProtoSelectVisuals(this, !!this.selected, {
          buttonLabel: this.buttonLabel,
          buttonIcon: this.buttonIcon,
          hexSprite: this.hexSprite.sprite,
          chrome: getPlainRowChrome(),
        });
      };
      this.onSelect.call(this);

      this._loadIcon();
      return this.widget;
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

  update(delta: number){
    super.update(delta);
    if(!this.hexSprite) return;
    // The hexagon behind the icon pulses with the picked row's frame.
    const opacity = this.disableSelection ? 0.5 : 1;
    this.hexSprite.sprite.opacity = this.pulsing ? GameState.MenuManager.pulseOpacity * opacity : opacity;
  }

  protected onTexturesReady(): void {
    this._loadIcon();
  }

  private _loadIcon(): void {
    if(!this.node || !this.iconSprite){
      return;
    }
    const flag = { value: this._iconLoadStarted };
    enqueueProtoIconLoad(
      this as any,
      this.resolveIcon(),
      this.iconSprite,
      flag,
    );
    this._iconLoadStarted = flag.value;
  }

}
