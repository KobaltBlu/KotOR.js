import { beforeEach, describe, expect, it } from "@jest/globals";
import { FadeOverlayState } from "@engine/enums/engine/FadeOverlayState";
import { FadeOverlayManager } from "@engine/managers/FadeOverlayManager";
import type { Creature } from "@engine/module/creature/Creature";
import { setMultiplayerRole, setRemoteCreatures } from "@engine/multiplayer/multiplayerRole";
import { withPrivateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";
import { FadeFollower, HostFade } from "@engine/multiplayer/shared/ScriptFade";
import { restrictedTopic, showRestricted, showTokens, tokensTopic } from "@engine/multiplayer/shared/scriptState";
import { decodeShared, FadeKind, SharedEvent } from "@engine/multiplayer/shared/sharedEvents";
import { SharedView } from "@engine/multiplayer/shared/SharedView";
import { GameState } from "@engine/runtime/GameState";

const game = GameState as unknown as Record<string, unknown>;

beforeEach(() => {
  game.FadeOverlayManager = FadeOverlayManager;
  game.module = { area: {} };
  FadeOverlayManager.Reset();
  FadeOverlayManager.dialogFade = false;
  FadeOverlayManager._testNowMs = 1000;
});

/** What a guest who has been here all along is sent now. */
function watcher(host: HostFade){
  const view = new SharedView();
  return () => {
    const sent: ReturnType<typeof decodeShared<SharedEvent.Fade>>[] = [];
    view.update([host.topic()], (_kind, data) => sent.push(decodeShared(SharedEvent.Fade, data)));
    return sent;
  };
}

function pass(seconds: number): void {
  FadeOverlayManager.Update();
  FadeOverlayManager._testNowMs = (FadeOverlayManager._testNowMs ?? 0) + seconds * 1000;
  FadeOverlayManager.Update();
}

describe('script fades', () => {
  it('leave the game\'s own fades to each machine', () => {
    const news = watcher(new HostFade());
    news();
    FadeOverlayManager.FadeIn(1);
    expect(news()).toEqual([]);
  });

  it('go dark and light again with the host', () => {
    const host = new HostFade();
    const news = watcher(host);
    news();
    FadeOverlayManager.FadeOut(1, 0, 0, 0, 0.5);
    host.follow();
    const [dark] = news();
    expect(dark).toMatchObject({ kind: FadeKind.ToColor, holds: false });
    expect(news()).toEqual([]);
    pass(2);
    expect(news()).toEqual([]);
    FadeOverlayManager.FadeIn(1);
    host.follow();
    expect(news()).toMatchObject([{ kind: FadeKind.FromColor }]);
  });

  it('lift for guests however they lift for the host', () => {
    const host = new HostFade();
    const news = watcher(host);
    FadeOverlayManager.FadeOut(0);
    host.follow();
    expect(news()).toMatchObject([{ kind: FadeKind.ToColor, seconds: 0 }]);
    FadeOverlayManager.Stop();
    expect(news()).toMatchObject([{ kind: FadeKind.Clear }]);

    FadeOverlayManager.FadeOut(0);
    host.follow();
    news();
    FadeOverlayManager.DialogFade(false, 2);
    expect(news()).toMatchObject([{ kind: FadeKind.FromColor }]);
  });

  it('are dark at once for someone who arrives in the middle', () => {
    const host = new HostFade();
    FadeOverlayManager.FadeOut(1);
    host.follow();
    pass(3);
    expect(FadeOverlayManager.state).toBe(FadeOverlayState.FADED_OUT);
    expect(watcher(host)()).toMatchObject([{ kind: FadeKind.ToColor, wait: 0, seconds: 0 }]);
  });

  it('are over in the next area', () => {
    const host = new HostFade();
    FadeOverlayManager.FadeOut(0);
    host.follow();
    host.topic();
    game.module = { area: {} };
    expect(watcher(host)()).toMatchObject([{ kind: FadeKind.Clear }]);
  });

  it('stay with the host in the host\'s private talk', () => {
    const host = new HostFade();
    const hero = { id: 7 } as Creature;
    setMultiplayerRole('host');
    FadeOverlayManager.FadeOut(0);
    withPrivateSpeaker({ id: 5 } as Creature, () => host.follow());
    expect(host.topic().mark).toBe('');
    setRemoteCreatures([hero.id]);
    withPrivateSpeaker(hero, () => host.follow());
    expect(host.topic().mark).not.toBe('');
    setRemoteCreatures([]);
    setMultiplayerRole('single');
  });

  it('keep a guest dark until a script lifts it', () => {
    const guest = new FadeFollower();
    guest.show({ kind: FadeKind.ToColor, wait: 0, seconds: 0, r: 0, g: 0, b: 0, holds: true });
    FadeOverlayManager.FadeIn(1);
    expect(FadeOverlayManager.state).toBe(FadeOverlayState.FADED_OUT);
    guest.show({ kind: FadeKind.FromColor, wait: 0, seconds: 0, r: 0, g: 0, b: 0, holds: false });
    expect(FadeOverlayManager.state).toBe(FadeOverlayState.FADED_IN);
    expect(FadeOverlayManager.holdForScript).toBe(false);
  });

  it('don\'t cut a guest\'s own fade short', () => {
    const guest = new FadeFollower();
    FadeOverlayManager.FadeIn(1);
    guest.show({ kind: FadeKind.Clear, wait: 0, seconds: 0, r: 0, g: 0, b: 0, holds: false });
    expect(FadeOverlayManager.state).toBe(FadeOverlayState.FADING_IN);
  });
});

describe('script state', () => {
  it('sends words again when a script changes them', () => {
    const customTokens = new Map([[41, 'one']]);
    game.module = { customTokens, setCustomToken: (id: number, words: string) => customTokens.set(id, words) };
    const view = new SharedView();
    const sent: Uint8Array[] = [];
    const send = () => view.update(tokensTopic(), (_kind, data) => sent.push(data));
    send();
    send();
    expect(sent).toHaveLength(1);
    customTokens.set(41, 'two');
    send();
    customTokens.clear();
    showTokens(decodeShared(SharedEvent.Tokens, sent[1]));
    expect(customTokens.get(41)).toBe('two');
  });

  it('tells whether gear may change', () => {
    const area = { restrictMode: 1, setRestrictMode(on: number){ this.restrictMode = on; } };
    game.module = { area };
    const [topic] = restrictedTopic();
    area.restrictMode = 0;
    showRestricted(decodeShared(SharedEvent.Restricted, topic.encode(new Map(), new Set())));
    expect(area.restrictMode).toBe(1);
  });
});
