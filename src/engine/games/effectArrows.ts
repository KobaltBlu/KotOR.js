import { commitGuiTransform, type GUIControl } from "@engine/gui";
import type { GameMenu } from "@engine/gui/GameMenu";
import { GUI_CONTROL_RENDER_ORDER } from "@engine/gui/GUIControl";
import { createGuiSpriteNode, setGuiSpriteTexture, type GUISpriteNode } from "@engine/gui/guiSpriteNode";
import { portraitArrowTops } from "@engine/games/portraitArrows";

type LayoutRect = { top: number; width: number; height: number };

export type EffectArrowPlacement = {
  /** The layout's own arrow, which gives the art and size, and the portrait under it. */
  base: GUIControl | undefined;
  portrait: GUIControl | undefined;
  /** Where the layout file puts the two, when the controls themselves were moved. */
  baseRect?: LayoutRect;
  portraitRect?: LayoutRect;
  good: boolean;
  leader: boolean;
};

/** The stacks of good and bad effect arrows a menu draws over its party portraits. */
export class EffectArrows {
  readonly #stacks = new Map<string, GUISpriteNode[]>();

  constructor(readonly menu: GameMenu){}

  /** Lay `count` arrows over a portrait; `name` keeps one stack apart from another. */
  draw(name: string, count: number, placement: EffectArrowPlacement){
    const { base, portrait, good, leader } = placement;
    const baseRect = placement.baseRect ?? base?.extent;
    const portraitRect = placement.portraitRect ?? portrait?.extent;
    const arrows = this.#stacks.get(name) ?? [];
    this.#stacks.set(name, arrows);
    const tops = base && portrait && baseRect && portraitRect
      ? portraitArrowTops(count, {
        good,
        leader,
        portraitHeight: portraitRect.height,
        restTop: baseRect.top - portraitRect.top,
      })
      : [];

    while (arrows.length < tops.length) {
      const arrow = createGuiSpriteNode();
      this.menu.tGuiPanel.widget.add(arrow.node);
      arrows.push(arrow);
    }
    arrows.forEach((arrow, i) => {
      if (i >= tops.length) {
        arrow.node.visible = false;
        return;
      }
      const scale = portrait.extent.height / portraitRect.height;
      const portraitTop = portrait.widget.position.y + portrait.extent.height / 2;
      setGuiSpriteTexture(arrow, base.getFillTextureName());
      arrow.node.renderOrder = this.menu.renderOrderBias + GUI_CONTROL_RENDER_ORDER;
      arrow.node.position.x = base.widget.position.x;
      arrow.node.position.y = portraitTop - (tops[i] + baseRect.height / 2) * scale;
      arrow.node.scale.set(baseRect.width * scale, baseRect.height * scale, 1);
      commitGuiTransform(arrow.node);
    });
  }
}
