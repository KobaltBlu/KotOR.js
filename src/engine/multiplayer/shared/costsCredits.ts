import type { DLGNode } from "@engine/dialog/DLGNode";
import { callsCommand, TAKE_GOLD_FROM_CREATURE } from "@engine/nwscript/scriptCalls";

const charges = (node: DLGNode | undefined): boolean =>
  callsCommand(node?.script, TAKE_GOLD_FROM_CREATURE) || callsCommand(node?.script2, TAKE_GOLD_FROM_CREATURE);

/** Whether this reply, or a line that can come right after it, takes credits. Read from the scripts, so it holds for mods too. */
export function costsCredits(reply: DLGNode): boolean {
  return charges(reply) || (reply.entries ?? []).some(({ index }) => charges(reply.dialog?.getEntryByIndex(index)));
}
