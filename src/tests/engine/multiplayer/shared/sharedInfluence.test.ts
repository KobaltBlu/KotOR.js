import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine';
import { PartyManager } from '@engine/managers/PartyManager';
import { StatusSummaryManager } from '@engine/managers/StatusSummaryManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { influenceTopic, showInfluence, showInfluenceChange } from '@engine/multiplayer/shared/sharedInfluence';
import { GameState } from '@engine/runtime/GameState';

const KREIA = 6;
let told: [number, boolean][];

beforeEach(() => {
  told = [];
  Object.assign(GameState as any, { GameKey: GameEngineType.TSL, PartyManager, StatusSummaryManager, isLoadingSave: false });
  PartyManager.MaxPartyCount = 12;
  PartyManager.InfluenceMap = new Map([[KREIA, 50], [7, -1]]);
  StatusSummaryManager.Reset();
  setMultiplayerRole('host', { influence: (npcId, isGain) => { told.push([npcId, isGain]); } });
});
afterEach(() => setMultiplayerRole('single'));

it('gives the guest the host\'s values without calling it news', () => {
  const before = influenceTopic()[0].mark;
  PartyManager.setInfluence(KREIA, 85, { quiet: true });
  const [topic] = influenceTopic();
  expect(topic.mark).not.toBe(before);
  const body = decodeShared(SharedEvent.Influence, topic.encode(new Map(), new Set()));
  PartyManager.InfluenceMap = new Map([[KREIA, 50], [7, 20]]);
  showInfluence(body);
  expect([PartyManager.getInfluence(KREIA), PartyManager.getInfluence(7)]).toEqual([85, -1]);
  expect(StatusSummaryManager.state.pending).toBe(false);
  expect(told).toEqual([]);
});

it('tells the guest of a change, unless a script keeps it quiet', () => {
  PartyManager.modifyInfluence(KREIA, 8);
  PartyManager.modifyInfluence(KREIA, -3);
  StatusSummaryManager.Suppress(1);
  PartyManager.modifyInfluence(KREIA, 1);
  expect(told).toEqual([[KREIA, true], [KREIA, false]]);
  StatusSummaryManager.Reset();
  showInfluenceChange({ npcId: KREIA, isGain: true });
  expect(StatusSummaryManager.state.pending).toBe(true);
});

it('has nothing to send in the first game, and tells nobody outside multiplayer', () => {
  setMultiplayerRole('single', { influence: () => { told.push([0, true]); } });
  PartyManager.modifyInfluence(KREIA, 8);
  expect(told).toEqual([]);
  (GameState as any).GameKey = GameEngineType.KOTOR;
  expect(influenceTopic()).toEqual([]);
});
