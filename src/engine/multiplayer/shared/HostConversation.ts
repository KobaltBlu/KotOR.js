import { CameraMode } from "@core/enums/dialog/CameraMode";
import { ConversationState } from "@core/enums/dialog/ConversationState";
import type { DLGNode } from "@engine/dialog/DLGNode";
import type { Creature } from "@engine/module/creature/Creature";
import { pathOf } from "@engine/multiplayer/hero/jediTraining";
import { TalkMove } from "@engine/multiplayer/shared/ConversationSeat";
import type { DialogBody } from "@engine/multiplayer/shared/ConversationSeat";
import { costsCredits } from "@engine/multiplayer/shared/costsCredits";
import { ReplyVote } from "@engine/multiplayer/shared/ReplyVote";
import { encodeShared, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import type { SharedTopic } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

/** Seconds a player may leave the others waiting for an answer in their private conversation. */
export const PRIVATE_PATIENCE = 180;

/** On the host: follows the conversation line by line. Everyone has the same say in what the player answers, except in a private one. */
export class HostConversation {
  #line = 0;
  #entry?: DLGNode;
  #shown?: DLGNode;
  /** The choices last seen on offer. */
  #offered?: readonly DLGNode[];
  #epoch = -1;
  #vote?: ReplyVote;
  #skips = new Set<number>();
  #leaves = new Set<number>();
  #acting = false;
  #waited = 0;
  /** The replies on offer that cost credits, once someone asked. */
  #costly?: number[];

  /**
   * `players` gives everyone in the game, the host first. `trained` hears who picked which Jedi class for themselves.
   * `playerOf` tells who plays the owner of a private conversation, `payer` who pays in one that everyone shares.
   */
  constructor(
    private players: () => number[], private trained: (player: number, classId: number) => void = () => {},
    private playerOf: (creature: Creature) => number | undefined = () => undefined,
    private payer: () => number | undefined = () => undefined,
  ){}

  /** Everyone with a say in this conversation. */
  #voices(): number[] {
    const { privateOwner } = GameState.CutsceneManager;
    if(!privateOwner) return this.players();
    const owner = this.playerOf(privateOwner);
    return this.players().filter((player) => player === owner);
  }

  get isOpen(): boolean {
    const { active, dialog, currentEntry, lastDialogEntry } = GameState.CutsceneManager;
    return !!active && !!dialog?.resref && !!(currentEntry ?? lastDialogEntry);
  }

  get #isWaiting(): boolean {
    // A line that is held back until its actors are there comes without anyone answering.
    const { state, pendingParticipantEntry } = GameState.CutsceneManager;
    return this.isOpen && !pendingParticipantEntry && state === ConversationState.WAITING_FOR_PC_CHOICE;
  }

  /** The replies that only the one who pays can pick. */
  #payersOnly(): number[] {
    const { currentReplies, privateOwner } = GameState.CutsceneManager;
    if(privateOwner || !this.#isWaiting) return [];
    this.#costly ??= currentReplies.flatMap((reply, i) => costsCredits(reply) ? [i] : []);
    // Without the one who pays, the others would be stuck when there is nothing else to say.
    return this.payer() === undefined && this.#costly.length === currentReplies.length ? [] : this.#costly;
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

  /** A computer offers its choices at once, so its lines can come and go between two frames. */
  #hasNewLine(): boolean {
    const { currentEntry, lastDialogEntry, currentReplies } = GameState.CutsceneManager;
    if(currentEntry) return currentEntry !== this.#entry;
    if(!lastDialogEntry) return false;
    return lastDialogEntry !== this.#shown || (!!this.#offered && this.#isWaiting && currentReplies !== this.#offered);
  }

  #noteLine(): void {
    const { currentEntry, lastDialogEntry, currentReplies } = GameState.CutsceneManager;
    this.#entry = currentEntry;
    this.#shown = currentEntry ?? lastDialogEntry;
    this.#offered = this.#isWaiting ? currentReplies : undefined;
  }

  /** Call every frame. `delta` is 0 while the game is paused. */
  update(delta: number): void {
    const cutscene = GameState.CutsceneManager;
    const { conversationEpoch } = cutscene;
    if(conversationEpoch !== this.#epoch || this.#hasNewLine()){
      this.#line++;
      this.#skips.clear();
      this.#leaves.clear();
      this.#vote = undefined;
      this.#costly = undefined;
      this.#waited = 0;
    }
    this.#epoch = conversationEpoch;
    this.#noteLine();
    if(!this.isOpen) return;
    const players = this.#voices();
    const isPrivate = !!cutscene.privateOwner;
    if(isPrivate){
      if(this.#isWaiting) this.#waited += delta;
      // Nobody else can answer for them. They can start it again later.
      if(!players.length || this.#waited > PRIVATE_PATIENCE){
        this.#act(() => cutscene.endConversation(true));
        return;
      }
    }
    const everyone = (wishers: Set<number>) => wishers.size > 0 && players.every((player) => wishers.has(player));
    if(everyone(this.#leaves)){
      this.#leaves.clear();
      this.#act(() => cutscene.endConversation(true));
      return;
    }
    if(!this.#isWaiting){
      if(everyone(this.#skips) && cutscene.canSkipNow()) this.#skip();
      return;
    }
    // With one thing to say there is nothing to roll for.
    if(isPrivate || cutscene.currentReplies.length < 2) return;
    this.#vote ??= new ReplyVote();
    if(cutscene.paused) return;
    // Which kind of Jedi to become is everyone's own choice; the story follows the host's.
    const paths = cutscene.currentReplies.map(pathOf);
    const isOwnChoice = paths.some((path) => path !== undefined);
    const reply = this.#vote.update(delta, players, isOwnChoice ? players[0] : undefined);
    if(reply === undefined) return;
    if(isOwnChoice) for(const [player, pick] of this.#vote.picks) if(paths[pick] !== undefined) this.trained(player, paths[pick]);
    this.#vote = undefined;
    this.#answer(reply);
  }

  #answer(reply: number): void {
    const node = GameState.CutsceneManager.currentReplies[reply];
    if(node) this.#act(() => GameState.CutsceneManager.onReplySelect(node));
  }

  #skip(): void {
    this.#skips.clear();
    this.#act(() => GameState.CutsceneManager.playerSkip());
  }

  /** Takes what a player asked for. */
  move(player: number, move: TalkMove, reply = -1): void {
    if(!this.isOpen || !this.#voices().includes(player)) return;
    if(move === TalkMove.Leave) this.#leaves.add(player);
    else if(move === TalkMove.Skip){
      // Otherwise the others would be asked to skip what can't be skipped.
      if(!this.#isWaiting && GameState.CutsceneManager.canSkipNow()) this.#skips.add(player);
    }else if(this.#isWaiting && GameState.CutsceneManager.currentReplies[reply]){
      // Nobody spends someone else's credits.
      if(player !== this.payer() && this.#payersOnly().includes(reply)) return;
      if(this.#vote) this.#vote.pick(player, reply);
      else if(GameState.CutsceneManager.privateOwner || GameState.CutsceneManager.currentReplies.length < 2) this.#answer(reply);
    }
  }

  body(): DialogBody {
    const { dialog, currentEntry, lastDialogEntry, conversationEpoch, owner, listener, currentReplies, privateOwner, cameraState } = GameState.CutsceneManager;
    const open = this.isOpen;
    const waiting = this.#isWaiting;
    const vote = waiting ? this.#vote : undefined;
    return {
      open,
      conversation: conversationEpoch >>> 0,
      resref: open ? dialog.resref : '',
      owner: open ? owner?.id ?? 0 : 0,
      listener: open ? listener?.id ?? 0 : 0,
      speaker: open ? privateOwner?.id ?? 0 : 0,
      line: open ? this.#line : 0,
      entry: open ? dialog.entryList.indexOf((currentEntry ?? lastDialogEntry)!) : -1,
      waiting,
      replies: waiting ? currentReplies.map((r) => dialog.replyList.indexOf(r)) : [],
      voting: !!vote,
      seconds: vote?.secondsLeft ?? 0,
      // The others learn that someone picked, but not what.
      voters: open ? this.#voices().map((player) => ({ player, picked: !!vote?.picks.has(player) })) : [],
      skips: open && !waiting && GameState.CutsceneManager.canSkipNow() ? [...this.#skips] : [],
      leaves: open ? [...this.#leaves] : [],
      costly: this.#payersOnly(),
      payer: this.payer() ?? -1,
      camera: open && cameraState.mode === CameraMode.PLACEABLE ? cameraState.cameraID ?? -1 : -1,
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
