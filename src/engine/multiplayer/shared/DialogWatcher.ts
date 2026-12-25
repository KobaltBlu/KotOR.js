import { ConversationState } from "@core/enums/dialog/ConversationState";
import type { DLGNode } from "@engine/dialog/DLGNode";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedBody } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** Follows the host's conversation line by line. */
export class DialogWatcher {
  #line = 0;
  #entry?: DLGNode;

  topic(chooser: number): SharedTopic {
    const cutscene = GameState.CutsceneManager;
    const { dialog, currentEntry } = cutscene;
    const open = !!cutscene.active && !!dialog?.resref && !!(currentEntry ?? cutscene.lastDialogEntry);
    if(currentEntry && currentEntry !== this.#entry) this.#line++;
    this.#entry = currentEntry;
    const waiting = open && cutscene.state === ConversationState.WAITING_FOR_PC_CHOICE;
    const body: SharedBody<SharedEvent.Dialog> = {
      open,
      conversation: cutscene.conversationEpoch >>> 0,
      resref: open ? dialog.resref : '',
      owner: open ? cutscene.owner?.id ?? 0 : 0,
      listener: open ? cutscene.listener?.id ?? 0 : 0,
      chooser: open ? chooser : 0,
      line: open ? this.#line : 0,
      entry: open ? dialog.entryList.indexOf((currentEntry ?? cutscene.lastDialogEntry)!) : -1,
      waiting,
      replies: waiting ? cutscene.currentReplies.map((r) => dialog.replyList.indexOf(r)) : [],
    };
    return {
      key: 'dialog',
      kind: SharedEvent.Dialog,
      mark: open ? `${body.conversation}/${body.line}/${waiting}/${chooser}/${body.replies.join()}` : 'closed',
      encode: () => encodeShared(SharedEvent.Dialog, body),
    };
  }
}
