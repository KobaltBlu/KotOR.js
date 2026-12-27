/**
 * A conversation cut short by a module change leaves nothing behind: the
 * music is back at its level and everyone's weapons can be seen again.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));

import { AudioEngine } from '@engine/audio/AudioEngine';
import { CutsceneManager } from '@engine/managers/CutsceneManager';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';

const engines = AudioEngine.engines;

afterEach(() => {
  AudioEngine.engines = engines;
  CutsceneManager.dialogUnequippedCreatures = [];
});

describe('leaving a module in the middle of a conversation', () => {
  it('shows the weapons the conversation hid', () => {
    const player: any = { equipment: {}, dialogHiddenItems: undefined };
    const service = new CreatureEquipmentService(player);
    player.hideEquippedItemsForDialog = service.hideEquippedItemsForDialog.bind(service);
    player.showEquippedItemsAfterDialog = service.showEquippedItemsAfterDialog.bind(service);
    CutsceneManager.unequipItems = true;
    CutsceneManager.hideEquippedItemsForDialog(player);
    expect(player.dialogHiddenItems).toEqual({ hands: true, head: false });

    CutsceneManager.clearOnModuleUnload();

    expect(player.dialogHiddenItems).toBeUndefined();
    expect(CutsceneManager.dialogUnequippedCreatures).toEqual([]);
  });

  it('puts the music back at its level', () => {
    const stop = jest.fn();
    AudioEngine.engines = [{ stopDuckingMusicAndAmbientSounds: stop } as any];
    CutsceneManager.clearOnModuleUnload();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('shows the player character in the replies of the next conversation', () => {
    CutsceneManager.leaderShownForReplies = true;
    CutsceneManager.clearOnModuleUnload();
    expect(CutsceneManager.leaderShownForReplies).toBe(false);
  });
});
