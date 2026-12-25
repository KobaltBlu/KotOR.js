import { ConversationState } from "@core/enums/dialog/ConversationState";
import type { DLGNode } from "@engine/dialog/DLGNode";
import { TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import type { DialogBody } from "@engine/multiplayer/shared/ConversationSeat";
import { ReplyVote } from "@engine/multiplayer/shared/ReplyVote";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** On the host: follows the conversation line by line. Everyone has the same say in what the player answers. */
export class HostConversation {
  #line = 0;
  #entry?: DLGNode;
  #epoch = -1;
  #vote?: ReplyVote;
  #skips = new Set<number>();
  #leaves = new Set<number>();
  #acting = false;

  /** `players` gives everyone in the game, the host first. */
  constructor(private players: () => number[]){}

  get isOpen(): boolean {
    const { active, dialog, currentEntry, lastDialogEntry } = GameState.CutsceneManager;
    return !!active && !!dialog?.resref && !!(currentEntry ?? lastDialogEntry);
  }

  get #isWaiting(): boolean {
    return this.isOpen && GameState.CutsceneManager.state === ConversationState.WAITING_FOR_PC_CHOICE;
  }

  /** True while the game itself carries out what was decided here. */
  get isActing(): boolean {
    return this.#acting;
  }

  #act(work: () => void): void {
    this.#acting = true;
    try{
      work();
    }finally{
      this.#acting = false;
    }
  }

  /** Call every frame. `delta` is 0 while the game is paused. */
  update(delta: number): void {
    const cutscene = GameState.CutsceneManager;
    const { currentEntry, conversationEpoch } = cutscene;
    if(conversationEpoch !== this.#epoch || (currentEntry && currentEntry !== this.#entry)){
      this.#line++;
      this.#skips.clear();
      this.#leaves.clear();
      this.#vote = undefined;
    }
    this.#epoch = conversationEpoch;
    this.#entry = currentEntry;
    if(!this.isOpen) return;
    const players = this.players();
    const everyone = (wishers: Set<number>) => wishers.size > 0 && players.every((player) => wishers.has(player));
    if(everyone(this.#leaves)){
      this.#leaves.clear();
      this.#act(() => cutscene.endConversation(true));
      return;
    }
    if(!this.#isWaiting){
      if(everyone(this.#skips)) this.#skip();
      return;
    }
    // With one thing to say there is nothing to roll for.
    if(cutscene.currentReplies.length < 2) return;
    this.#vote ??= new ReplyVote();
    if(cutscene.paused) return;
    const reply = this.#vote.update(delta, players);
    if(reply === undefined) return;
    this.#vote = undefined;
    this.#answer(reply);
  }

  #answer(reply: number): void {
    const node = GameState.CutsceneManager.currentReplies[reply];
    if(node) this.#act(() => GameState.CutsceneManager.onReplySelect(node));
  }

  #skip(): void {
    this.#skips.clear();
    this.#act(() => GameState.CutsceneManager.playerSkipEntry(GameState.CutsceneManager.currentEntry));
  }

  /** Takes what a player asked for. */
  move(player: number, move: TalkMove, reply = -1): void {
    if(!this.isOpen || !this.players().includes(player)) return;
    if(move === TalkMove.Leave) this.#leaves.add(player);
    else if(move === TalkMove.Skip){
      if(!this.#isWaiting) this.#skips.add(player);
    }else if(this.#isWaiting && GameState.CutsceneManager.currentReplies[reply]){
      if(this.#vote) this.#vote.pick(player, reply);
      else if(GameState.CutsceneManager.currentReplies.length < 2) this.#answer(reply);
    }
  }

  body(): DialogBody {
    const { dialog, currentEntry, lastDialogEntry, conversationEpoch, owner, listener, currentReplies } = GameState.CutsceneManager;
    const open = this.isOpen;
    const waiting = this.#isWaiting;
    const vote = waiting ? this.#vote : undefined;
    return {
      open,
      conversation: conversationEpoch >>> 0,
      resref: open ? dialog.resref : '',
      owner: open ? owner?.id ?? 0 : 0,
      listener: open ? listener?.id ?? 0 : 0,
      line: open ? this.#line : 0,
      entry: open ? dialog.entryList.indexOf((currentEntry ?? lastDialogEntry)!) : -1,
      waiting,
      replies: waiting ? currentReplies.map((r) => dialog.replyList.indexOf(r)) : [],
      voting: !!vote,
      seconds: vote?.winner === undefined ? vote?.secondsLeft ?? 0 : 0,
      winner: vote?.winner ?? -1,
      // Nobody learns what the others picked before the dice are thrown.
      voters: open ? this.players().map((player) => {
        const ballot = vote?.ballots.get(player);
        const decided = vote?.winner !== undefined;
        return { player, picked: !!ballot, reply: decided && ballot ? ballot.reply : 0, roll: ballot?.roll ?? 0 };
      }) : [],
      skips: open ? [...this.#skips] : [],
      leaves: open ? [...this.#leaves] : [],
    };
  }

  static markOf(body: DialogBody): string {
    return body.open ? JSON.stringify({ ...body, seconds: 0 }) : 'closed';
  }

  topic(): SharedTopic {
    const body = this.body();
    return { key: 'dialog', kind: SharedEvent.Dialog, mark: HostConversation.markOf(body), encode: () => encodeShared(SharedEvent.Dialog, body) };
  }
}
