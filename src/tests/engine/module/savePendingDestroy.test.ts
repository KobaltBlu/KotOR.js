/**
 * @jest-environment node
 *
 * A destroy order still counting down when the game is saved has to finish
 * after loading, or the creature or placeable comes back for good.
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { GameEventType } from '@core/enums/events/GameEventType';
import { GFFObject } from '@core/resource/GFFObject';
import { GameEventFactory } from '@engine/events/GameEventFactory';
import { Creature } from '@engine/module/creature/Creature';
import { Module } from '@engine/module/Module';
import { Placeable } from '@engine/module/Placeable';
import { isOnlyFadingOut } from '@engine/events/pendingDestroy';

const G = GameState as any;

const ordered = (object: any, delay: number, elapsed: number) => {
  object.setWillDestroy(true);
  object.setDelayUntilFade(delay);
  object.setDelayUntilDestroy(delay);
  object.timeSinceDestroyStarted = elapsed;
  return object;
};
const creature = () => {
  const c: any = new Creature(new GFFObject());
  c.isDead = () => false;
  return c;
};
const placeable = (): any => new Placeable(new GFFObject());

describe('destroy orders in a save', () => {
  const save = (creatures: any[], placeables: any[]) => {
    const module: any = Object.create(Module.prototype);
    module.eventQueue = [];
    module.area = { spellInstances: [], creatures, placeables };
    return module.getEventsToSave();
  };

  beforeEach(() => {
    G.GameEventFactory = GameEventFactory;
    G.module = { timeManager: { getFutureTimeFromSeconds: (s: number) => ({ pauseDay: 1, pauseTime: s * 1000 }) } };
  });

  it('are saved with the time they have left', () => {
    const c = ordered(creature(), 3, 1), p = ordered(placeable(), 2, 0.5);
    const events = save([c, creature()], [p, placeable()]);
    expect(events.map((e: any) => [e.type, e.getObject(), e.day, e.time])).toEqual([
      [GameEventType.EventDestroyObject, c, 1, 2000],
      [GameEventType.EventDestroyObject, p, 1, 1500],
    ]);
  });

  it('leave corpses to their own schedule', () => {
    const corpse = ordered(creature(), 3, 1);
    corpse.corpseDestroyScheduled = true;
    expect(save([corpse], [])).toHaveLength(0);
    corpse.timeSinceDestroyStarted = 4;
    expect(isOnlyFadingOut(corpse)).toBe(false);
  });

  it('are over once the delay is, though the model still fades', () => {
    const c = ordered(creature(), 1, 1.5), p = ordered(placeable(), 0, 0);
    expect(save([c], [p])).toHaveLength(0);
    expect([isOnlyFadingOut(c), isOnlyFadingOut(p), isOnlyFadingOut(placeable())]).toEqual([true, true, false]);
    expect(isOnlyFadingOut(ordered(placeable(), 2, 1))).toBe(false);
  });
});
