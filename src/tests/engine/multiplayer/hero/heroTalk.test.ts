import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { setFollowers } from '@engine/multiplayer/hero/followers';
import { leaveHeroPlace, listenAsOwner, listenForHero, privateOwnerOf, takeHeroPlace } from '@engine/multiplayer/hero/heroTalk';
import { FIRST_HERO_NUMBER } from '@engine/multiplayer/hero/storyParty';
import { remoteUserOf, setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { NWScriptDefK1 } from '@engine/nwscript/NWScriptDefK1';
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

  describe('while the guest plays a companion', () => {
    let juhani: any;
    beforeEach(() => {
      juhani = { ...standAt(5, 40), id: 7 };
      hero.id = 8;
      (GameState as any).PartyManager.party = [player, hero, juhani];
      setFollowers(new Map([[hero.id, juhani]]));
    });
    afterEach(() => setFollowers(new Map()));

    it('is with the player, in the companion\'s place', () => {
      expect(listenForHero(juhani)).toBe(player);
      takeHeroPlace();
      expect([player.position.x, hero.position.x, juhani.position.x]).toEqual([40, 20, 0]);
      leaveHeroPlace();
      expect([player.position.x, hero.position.x, juhani.position.x]).toEqual([0, 20, 40]);
    });

    it('is the hero\'s own when it is private', () => {
      const master = standAt(2, 5);
      setMultiplayerRole('host');
      expect(privateOwnerOf(juhani, master)).toBe(hero);
      setMultiplayerRole('single');
      expect(listenAsOwner(juhani, hero)).toBe(hero);
      takeHeroPlace();
      expect([hero.position.x, juhani.position.x, player.position.x]).toEqual([40, 20, 0]);
      leaveHeroPlace();
      expect([hero.position.x, juhani.position.x]).toEqual([20, 40]);
      // A script may name the hero, who is not where the guest is.
      expect(listenAsOwner(hero, hero)).toBe(hero);
      takeHeroPlace();
      expect([hero.position.x, juhani.position.x]).toEqual([40, 20]);
    });
  });

  it('is known to scripts as the hero\'s, but a companion\'s shout is their own', () => {
    const juhani: any = { id: 7 };
    hero.id = 8;
    (GameState as any).PartyManager.party = [player, hero, juhani];
    const lastSpeaker = (listenPatternNumber: number) =>
      (NWScriptDefK1.Actions as any)[254].action.call({ caller: { objectType: GameObjectType.Creature, lastSpeaker: juhani }, listenPatternNumber }, []);
    expect(lastSpeaker(-1)).toBe(juhani);
    setFollowers(new Map([[hero.id, juhani]]));
    expect([lastSpeaker(-1), lastSpeaker(3)]).toEqual([hero, juhani]);
    setFollowers(new Map());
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
      (GameState as any).CutsceneManager = { owner: niklos, listener: player, holdsScreens: () => false };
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

    it('with the shop they asked for, though the script names the player', () => {
      const asked: unknown[] = [];
      const host: unknown[] = [];
      const menu = { setStoreObject(){}, setCustomerObject: (who: unknown) => host.push(who), setBonusMarkUp(){}, setBonusMarkDown(){}, open(){} };
      (GameState as any).MenuManager = { MenuStore: menu, hasGuiPauseMenu: () => false };
      setMultiplayerRole('host', { screen: (who) => { asked.push(who); } });
      setRemoteCreatures([hero.id]);
      const open = () => (NWScriptDefK1.Actions as any)[378].action.call({ caller: niklos }, [{ id: 60, objectType: GameObjectType.Store }, player, 0, 0]);
      listenForHero(hero);
      open();
      expect([asked, host]).toEqual([[hero], []]);
      listenForHero(player);
      open();
      expect([asked, host]).toEqual([[hero], [player]]);
    });

    it('but not in a game for one', () => {
      listenForHero(hero);
      setMultiplayerRole('single');
      expect(remoteUserOf(niklos)).toBeUndefined();
    });
  });
});
