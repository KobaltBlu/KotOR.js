import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { STAGE_TARGET } from '@engine/spell-stage/makeStageModule';
import { SpellStage } from '@engine/spell-stage/SpellStage';

const ncs = (...bytes: number[]) => new Uint8Array(bytes);

/** Stands in for the running game: a cast lasts four seconds, and is wherever it was last run to. */
class Session {
  casts = 0;
  casting = false;
  paused = false;
  castRecord = { length: 0, hits: [] as unknown[], reaches: [] as unknown[] };
  people = () => [{ id: 1, hero: 1, tag: '' }, { id: 2, tag: STAGE_TARGET }];
  cast(): void { this.casts++; this.casting = true; this.castRecord.length = 0; }
  async runAhead(seconds: number): Promise<boolean> {
    this.castRecord.length = Math.min(4, seconds);
    this.casting = seconds < 4;
    return this.casting;
  }
  resetStage(): void { this.casting = false; }
  setPaused(paused: boolean): void { this.paused = paused; }
  setStage(): void {}
  setTables(): void {}
  wake(): void {}
}

describe('going to a moment of what the stage plays', () => {
  const before = { module: GameState.module, party: GameState.PartyManager };
  let session: Session;
  let stage: SpellStage;

  beforeEach(() => {
    GameState.module = { area: { creatures: [] } } as never;
    GameState.PartyManager = { party: [] } as never;
    session = new Session();
    stage = new (SpellStage as unknown as new (...args: unknown[]) => SpellStage)(session, () => {}, {});
  });

  afterEach(() => {
    GameState.module = before.module;
    GameState.PartyManager = before.party;
  });

  it('goes on when the moment is still to come, and begins anew when it is past', async () => {
    await stage.playTo(ncs(1, 2), 1);
    await stage.playTo(ncs(1, 2), 1.5);
    await stage.playTo(ncs(1, 2), 1.5);
    expect([session.casts, stage.seconds]).toEqual([1, 1.5]);
    await stage.playTo(ncs(1, 2), 1.2);
    expect([session.casts, stage.seconds]).toEqual([2, 1.2]);
  });

  it('goes on from where it was paused as it played', async () => {
    stage.play(ncs(1));
    session.castRecord.length = 0.7;
    await stage.playTo(ncs(1), 2);
    expect(session.casts).toBe(1);
  });

  it('begins anew once anything it shows was changed', async () => {
    const effects = ncs(5);
    stage.setTables({ effects });
    await stage.playTo(ncs(1), 1);
    // The same table made again is no change.
    stage.setTables({ effects: ncs(5) });
    await stage.playTo(ncs(1), 1.1);
    expect(session.casts).toBe(1);
    const changes: (() => unknown)[] = [
      () => stage.setTables({ effects: ncs(6) }), () => stage.setTables({}), () => stage.setModel('v_other'), () => stage.clear(),
    ];
    for (const [i, change] of changes.entries()) {
      change();
      await stage.playTo(ncs(1), 1.2 + i / 10);
      expect(session.casts).toBe(2 + i);
    }
    await stage.playTo(ncs(2), 2);
    await stage.playTo(ncs(2), 2.1, { saves: 'pass' });
    expect(session.casts).toBe(changes.length + 3);
    await stage.playTo(ncs(2), 2.2, { saves: 'pass', apart: 4 });
    await stage.playTo(ncs(2), 2.3, { saves: 'pass', apart: 4 });
    expect(session.casts).toBe(changes.length + 4);
  });

  it('begins anew when it was over', async () => {
    await stage.playTo(ncs(1), 9);
    await stage.playTo(ncs(1), 9);
    expect(session.casts).toBe(2);
  });
});
