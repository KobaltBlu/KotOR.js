import type { GUIListBox } from "@engine/gui/GUIListBox";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { conversationLook } from "@engine/multiplayer/multiplayerRole";
import type { ConversationLook } from "@engine/multiplayer/shared/ConversationSeat";

const DIMMED = 0.55;

/** Changes when the replies have to be drawn again; empty when nobody else has a say in them. */
export function replyLookMark(): string {
  const look = conversationLook();
  return look ? `${look.canPick}/${look.marked}/${look.tags.join('|')}` : '';
}

/** What the group's roll adds behind a reply. */
export function replyTag(index: number): string {
  return conversationLook()?.tags[index] ?? '';
}

/** Greys out replies this player can't pick, and points out the one picked. `replyOf` gives a row's reply. */
export function paintReplyRows(list: GUIListBox, replyOf: (row: number) => number, look: ConversationLook | undefined = conversationLook()): void {
  if(!look || look.canPick) return;
  list.clearSelection();
  const { standard, highlight } = guiTextPalette();
  list.children.forEach((row, i) => {
    row.disableHover = true;
    const marked = replyOf(i) === look.marked;
    const shade = marked ? 1 : DIMMED;
    const { r, g, b } = marked ? highlight : standard;
    for(const color of [row.defaultColor, row.defaultHighlightColor]) color.setRGB(r * shade, g * shade, b * shade);
    row.setTextColor(r * shade, g * shade, b * shade);
  });
  list.markListRttDirty();
}
