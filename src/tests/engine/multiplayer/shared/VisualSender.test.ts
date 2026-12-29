import { describe, expect, it } from '@jest/globals';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectVisualEffect } from '@engine/effects/EffectVisualEffect';
import type { SpellCastInstance } from '@engine/combat/SpellCastInstance';
import type { CombatAttackData } from '@engine/combat/CombatAttackData';
import type { Creature } from '@engine/module/creature/Creature';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { Floats, HeardAs } from '@engine/multiplayer/multiplayerRole';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { looksTopic, VisualSender } from '@engine/multiplayer/shared/VisualSender';
import { Vector3 } from '@math';

function visual(row: number, kind: string, duration: GameEffectDurationType): EffectVisualEffect {
  const effect = new EffectVisualEffect();
  effect.setInt(0, row);
  effect.setId(40 + row);
  effect.setDurationType(duration);
  effect.visualEffect = { type_fd: kind };
  return effect;
}

const thing = (effects: EffectVisualEffect[]) => ({ id: 7, objectType: GameObjectType.Creature, effects, movementRate: 1.5 }) as unknown as GameObject;

describe('looksTopic', () => {
  it('holds visuals that last and leaves out ones that play once', () => {
    const topic = looksTopic(thing([
      visual(1, 'D', GameEffectDurationType.TEMPORARY),
      visual(2, 'F', GameEffectDurationType.TEMPORARY),
      visual(3, 'D', GameEffectDurationType.INSTANT),
    ]));
    const body = decodeShared(SharedEvent.Looks, topic.encode(new Map(), new Set()));
    expect(body).toMatchObject({ object: 7, speed: 1.5 });
    expect(body.lasting.map((e) => [e.row, e.id])).toEqual([[1, 41]]);
  });

  it('changes its mark when a visual goes', () => {
    const shield = visual(1, 'D', GameEffectDurationType.TEMPORARY);
    expect(looksTopic(thing([shield])).mark).not.toBe(looksTopic(thing([])).mark);
  });
});

describe('VisualSender', () => {
  const listen = () => {
    const sent: [SharedEvent, Uint8Array][] = [];
    return { sent, sender: new VisualSender((kind, data) => { sent.push([kind, data]); }) };
  };

  it('sends a visual that plays once, and leaves lasting ones to the topic', () => {
    const { sent, sender } = listen();
    sender.onObject(thing([]), visual(1, 'D', GameEffectDurationType.TEMPORARY));
    expect(sent).toHaveLength(0);
    sender.onObject(thing([]), visual(2, 'F', GameEffectDurationType.INSTANT));
    expect(decodeShared(SharedEvent.Flash, sent[0][1])).toMatchObject({ object: 7, row: 2 });
  });

  it('names the same cast when a throw is let go', () => {
    const { sent, sender } = listen();
    const cast = {
      owner: { id: 7 }, target: undefined, spell: { id: 90 }, projectileTarget: new Vector3(1, 2, 3), conjureTime: 0, castTime: 0,
      projectilePathOverride: -1, holdOnHand: true, impactAtProjectileLanding: false, projectileModelCandidates: ['w_grenade01'],
    } as unknown as SpellCastInstance;
    sender.castStarted(cast);
    sender.castReleased(cast, 900);
    const start = decodeShared(SharedEvent.Cast, sent[0][1]);
    expect(start).toMatchObject({ caster: 7, target: 0, spell: 90, x: 1, y: 2, z: 3, held: true, path: -1, models: ['w_grenade01'] });
    expect(decodeShared(SharedEvent.CastChange, sent[1][1])).toEqual({ serial: start.serial, stopped: false, flightMs: 900 });
  });

  it('says nothing about a cast guests never saw start', () => {
    const { sent, sender } = listen();
    sender.castStopped({} as SpellCastInstance);
    expect(sent).toHaveLength(0);
  });

  it('tells whom a shot was meant for and how it was turned', () => {
    const { sent, sender } = listen();
    const attack = {
      weaponAttackType: 1, reaxnDelay: 200, reactObject: { id: 9 }, attackResult: AttackResult.DEFLECTED, deflectedTravelMs: 350,
    } as unknown as CombatAttackData;
    sender.bolt({ id: 7 } as Creature, attack, new Vector3(1, 2, 3));
    expect(decodeShared(SharedEvent.Bolt, sent[0][1])).toMatchObject({ shooter: 7, defender: 9, result: AttackResult.DEFLECTED, onwardMs: 350 });
  });

  it('sends blows and sounds', () => {
    const { sent, sender } = listen();
    sender.hit({ id: 7 } as Creature, { reactObject: { id: 9 }, attackResult: AttackResult.CRITICAL_HIT, weaponAttackType: 2 } as unknown as CombatAttackData);
    sender.sound(thing([]), HeardAs.Voice, 'laugh');
    expect(decodeShared(SharedEvent.Hit, sent[0][1])).toEqual({ attacker: 7, target: 9, result: AttackResult.CRITICAL_HIT, weapon: 2 });
    expect(decodeShared(SharedEvent.Sound, sent[1][1])).toEqual({ object: 7, heardAs: HeardAs.Voice, resref: 'laugh' });
  });

  it('tells of all that floats over a fight, and leaves it to each guest what shows', () => {
    const { sent, sender } = listen();
    sender.float(thing([]), Floats.Done, { id: 9 } as Creature, 12);
    sender.float(thing([]), Floats.Healed, undefined, 5);
    expect(sent.map(([, data]) => decodeShared(SharedEvent.Float, data))).toEqual([
      { target: 7, what: Floats.Done, source: 9, amount: 12 }, { target: 7, what: Floats.Healed, source: 0, amount: 5 },
    ]);
  });
});
