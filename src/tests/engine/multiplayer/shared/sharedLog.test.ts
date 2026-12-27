import { afterEach, beforeEach, expect, it } from '@jest/globals';
import { FeebackMessageColor } from '@engine/enums/engine/FeedbackMessageColor';
import { DialogMessageManager } from '@engine/managers/DialogMessageManager';
import { FeedbackMessageManager } from '@engine/managers/FeedbackMessageManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import type { LogLine } from '@engine/multiplayer/multiplayerRole';
import { LogList, showLog } from '@engine/multiplayer/shared/sharedLog';
import { GameState } from '@engine/runtime/GameState';

let told: LogLine[];

beforeEach(() => {
  told = [];
  FeedbackMessageManager.ClearEntries();
  DialogMessageManager.ClearEntries();
  FeedbackMessageManager.FeedbackOptions.StatusSummary = true;
  Object.assign(GameState as any, { FeedbackMessageManager, DialogMessageManager });
});
afterEach(() => setMultiplayerRole('single'));

it('tells guests what the host\'s game writes down, whatever the host\'s own settings', () => {
  FeedbackMessageManager.AddMessage('alone');
  setMultiplayerRole('host', { log: (line) => { told.push(line); } });
  FeedbackMessageManager.FeedbackOptions.StatusSummary = false;
  FeedbackMessageManager.AddMessage('Anna hits', FeebackMessageColor.ATTACK, 3);
  expect(told).toEqual([{ list: LogList.Feedback, words: 'Anna hits', color: FeebackMessageColor.ATTACK, type: 3, always: false }]);
  expect(FeedbackMessageManager.Entries.map((e) => e.message)).toEqual(['alone']);
});

it('is written into the guest\'s own lists and goes no further', () => {
  setMultiplayerRole('guest', { log: (line) => { told.push(line); } });
  const line = { speaker: '', color: 2, type: 3, always: false };
  showLog({ ...line, list: LogList.Feedback, words: 'Anna hits' });
  showLog({ ...line, list: LogList.Dialog, words: 'Go ahead.', speaker: 'Luke' });
  FeedbackMessageManager.FeedbackOptions.StatusSummary = false;
  showLog({ ...line, list: LogList.Feedback, words: 'hidden' });
  showLog({ ...line, list: LogList.Feedback, words: 'from a script', always: true });
  expect(FeedbackMessageManager.Entries.map((e) => [e.message, e.color, e.type])).toEqual([['Anna hits', 2, 3], ['from a script', 2, 3]]);
  expect(DialogMessageManager.Entries.map((e) => `${e.speaker}: ${e.message}`)).toEqual(['Luke: Go ahead.']);
  expect(told).toEqual([]);
});
