/**
 * The Attributes screen covers the one it opened from, so it draws the same
 * full-screen frame as the Skills and Feats screens.
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/runtime/GameState';
import { CharGenAbilities } from '@engine/games/kotor/menu/CharGenAbilities';
import { CharGenFeats } from '@engine/games/kotor/menu/CharGenFeats';
import { CharGenSkills } from '@engine/games/kotor/menu/CharGenSkills';

describe('CharGenAbilities background', () => {
  it('is the frame the other character pages use', () => {
    const background = new CharGenAbilities().background;
    expect(background).toBe('1600x1200back');
    expect(new CharGenSkills().background).toBe(background);
    expect(new CharGenFeats().background).toBe(background);
  });
});
