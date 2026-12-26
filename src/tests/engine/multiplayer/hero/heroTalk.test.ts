import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { leaveHeroPlace, listenForHero, privateOwnerOf, takeHeroPlace } from '@engine/multiplayer/hero/heroTalk';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { remoteUserOf, setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

const standAt = (npcId: number, x: number): any => ({
  npcId, position: { x, y: 0, z: 0 }, facing: x,
  getFacing(){ return this.facing; },
  setFacing(facing: number){ this.facing = facing; },
  setPosition(px: number, y: number, z: number){ this.position = { x: px, y, z }; },
  getCurrentRoom(){},
});

let player: any;
let hero: any;

beforeEach(() => {
  player = standAt(-1, 0);
  hero = standAt(FIRST_HERO_NUMBER, 20);
  (GameState as any).PartyManager = { Player: player, party: [player, hero] };
});

describe('a conversation a guest\'s hero starts', () => {
  it('is with the player, who stands there until it is over', () => {
    expect(listenForHero(hero)).toBe(player);
    takeHeroPlace();
    expect([player.position.x, hero.position.x]).toEqual([20, 0]);
    leaveHeroPlace();
    expect([player.position.x, player.facing, hero.position.x]).toEqual([0, 0, 20]);
  });

  it('leaves the player where a script took them', () => {
    listenForHero(hero);
    takeHeroPlace();
    player.setPosition(80, 0, 0);
    leaveHeroPlace();
    expect([player.position.x, hero.position.x]).toEqual([80, 0]);
  });

  it('is the hero\'s own when it is private, on the host\'s machine', () => {
    const master = standAt(2, 5);
    expect(privateOwnerOf(hero, master)).toBeUndefined();
    setMultiplayerRole('host');
    expect(privateOwnerOf(hero, master)).toBe(hero);
    expect(privateOwnerOf(master, player)).toBe(player);
    expect(privateOwnerOf(master)).toBeUndefined();
    setMultiplayerRole('single');
  });

  it('moves nobody when someone else is spoken to', () => {
    expect(listenForHero(player)).toBe(player);
    takeHeroPlace();
    leaveHeroPlace();
    expect([player.position.x, hero.position.x]).toEqual([0, 20]);
  });

  describe('is remembered for the scripts it leads to', () => {
    const niklos = { id: 50 };

    beforeEach(() => {
      Object.assign(player, { id: 10 });
      Object.assign(hero, { id: 11 });
      (GameState as any).CutsceneManager = { owner: niklos, listener: player };
      setMultiplayerRole('host');
      setRemoteCreatures([hero.id]);
    });

    afterEach(() => setMultiplayerRole('single'));

    it('until someone else talks', () => {
      listenForHero(hero);
      takeHeroPlace();
      leaveHeroPlace();
      expect(remoteUserOf(niklos)).toBe(hero);
      expect(remoteUserOf({ id: 51 })).toBeUndefined();
      listenForHero(player);
      expect(remoteUserOf(niklos)).toBeUndefined();
    });

    it('as are scripts of the hero\'s own', () => {
      listenForHero(player);
      expect(remoteUserOf(hero)).toBe(hero);
      expect(remoteUserOf(player)).toBeUndefined();
    });

    it('but not in a game for one', () => {
      listenForHero(hero);
      setMultiplayerRole('single');
      expect(remoteUserOf(niklos)).toBeUndefined();
    });
  });
});
