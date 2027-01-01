import { CameraMode } from "@core/enums/dialog/CameraMode";
import { CutsceneMode } from "@core/enums/dialog/CutsceneMode";
import { DLGConversationType } from "@core/enums/dialog/DLGConversationType";
import { DLGObject } from "@engine/dialog/DLGObject";
import type { DLGNode } from "@engine/dialog/DLGNode";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { Creature } from "@engine/module/creature/Creature";
import { inTalk, ownHero } from "@engine/multiplayer/hero/storyParty";
import type { ConversationSeat, DialogBody } from "@engine/multiplayer/shared/ConversationSeat";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { GameState } from "@engine/runtime/GameState";

/** On a guest: plays the host's conversation from this machine's own copy of it. */
export class DialogFollower {
  #wanted?: DialogBody;
  #conversation = -1;
  #line = 0;
  #waiting = false;
  #ready = false;

  constructor(private seat: ConversationSeat){}

  apply(body: DialogBody): void {
    this.#wanted = body;
    this.seat.take(body);
    if(!body.open){
      this.stop();
      return;
    }
    if(this.#conversation !== body.conversation) this.#start(body);
    else if(this.#ready) this.#show();
  }

  lineOf(resref: string, entry: number): DLGNode | undefined {
    return DLGObject.FromResRef(resref)?.getEntryByIndex(entry);
  }

  stop(): void {
    if(this.#conversation < 0) return;
    this.#conversation = -1;
    this.#ready = false;
    if(GameState.CutsceneManager.active) GameState.CutsceneManager.endConversation(false, false);
  }

  #start(body: DialogBody): void {
    this.stop();
    const dialog = DLGObject.FromResRef(body.resref);
    const { GetClientObjectById } = GameState.GameObjectManager;
    const owner = GetClientObjectById.call(GameState.GameObjectManager, body.owner);
    if(!dialog || !owner){
      console.warn('Multiplayer: this conversation can\'t be shown', body.resref);
      return;
    }
    this.#conversation = body.conversation;
    this.#line = 0;
    this.#waiting = false;
    const cutscene = GameState.CutsceneManager;
    cutscene.stopPartyLocomotionForDialog();
    const listener = GetClientObjectById.call(GameState.GameObjectManager, body.listener);
    const speaker = body.speaker ? GetClientObjectById.call(GameState.GameObjectManager, body.speaker) as Creature | undefined : undefined;
    if(speaker) cutscene.beginFollowing(dialog, owner, listener ?? speaker, speaker);
    else cutscene.beginFollowing(dialog, inTalk(owner), inTalk(listener) ?? ownHero() ?? GameState.PartyManager.party[0]);
    EngineModeController.SetEngineMode(EngineMode.DIALOG);
    cutscene.cutsceneMode = dialog.isAnimatedCutscene ? CutsceneMode.ANIMATED : CutsceneMode.DIALOG;
    void Promise.all([dialog.loadStuntCamera(), dialog.loadStuntActors(), dialog.loadBackgroundMusic()]).then(() => {
      if(this.#conversation !== body.conversation || cutscene.dialog !== dialog) return;
      if(dialog.getConversationType() === DLGConversationType.COMPUTER){
        GameState.MenuManager.InGameComputer.setType(dialog.computerType ?? 0);
        GameState.MenuManager.InGameComputer.open();
      }else{
        GameState.MenuManager.InGameDialog.canLetterbox = true;
        GameState.MenuManager.InGameDialog.open();
      }
      this.#ready = true;
      this.#show();
    });
  }

  #show(): void {
    const body = this.#wanted;
    const cutscene = GameState.CutsceneManager;
    const dialog = cutscene.dialog;
    if(!body || !dialog) return;
    const entry = dialog.getEntryByIndex(body.entry);
    if(!entry) return;
    if(body.line !== this.#line){
      this.#line = body.line;
      this.#waiting = false;
      cutscene.isListening = true;
      cutscene.showEntry(entry, true);
    }
    const { cameraState } = cutscene;
    if(body.camera >= 0 && (cameraState.mode !== CameraMode.PLACEABLE || cameraState.cameraID !== body.camera)) cutscene.setPlaceableCamera(body.camera);
    if(body.waiting && !this.#waiting){
      this.#waiting = true;
      const replies = body.replies.map((i) => dialog.getReplyByIndex(i)).filter((r): r is DLGNode => !!r);
      cutscene.offerReplies(entry, replies);
    }
  }
}
