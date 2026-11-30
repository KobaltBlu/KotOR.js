import { Color } from "@math";
import type { GuiSprite } from "@engine/gui/GuiDrawState";
import { GuiNode } from "@engine/gui/GuiNode";

/** A GUI sprite whose tint can be copied into (selection colours). */
export type TintedGuiSprite = GuiSprite & { color: Color };

/**
 * A textured quad in the GUI tree: a node whose transform places and sizes a
 * unit square (scale = pixel size), with the draw record the renderer reads.
 */
export interface GuiSpriteNode {
  node: GuiNode;
  sprite: TintedGuiSprite;
}

/** A GUI sprite node, hidden until it has a texture. */
export function createGuiSpriteNode(texture: string | null = null): GuiSpriteNode {
  const node = new GuiNode();
  const sprite: TintedGuiSprite = { texture: null, color: new Color(1, 1, 1), opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };
  node.userData.guiSprite = sprite;
  const entry = { node, sprite };
  setGuiSpriteTexture(entry, texture);
  return entry;
}

/** Show `name` on the sprite (lower-cased resref), or hide it with none. */
export function setGuiSpriteTexture(entry: GuiSpriteNode, name: string | null | undefined): void {
  const texture = name && name !== '****' ? name.toLowerCase() : null;
  entry.sprite.texture = texture;
  entry.node.visible = !!texture;
}
