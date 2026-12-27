/**
 * Whose numbers float over whom.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { floatDamageDone, floatDamageTaken, floatHealing } from '@engine/combat/floatingNumbers';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GameState } from '@engine/runtime/GameState';

const creature = (): any => ({ objectType: GameObjectType.GameObject | GameObjectType.Creature });
const door = (): any => ({ objectType: GameObjectType.GameObject | GameObjectType.Door });

let enabled: boolean;
let shown: string[];
let leader: any;
let companion: any;

beforeEach(() => {
  enabled = true;
  shown = [];
  leader = creature();
  companion = creature();
  jest.spyOn(TextSprite3D, 'CreateOnObject').mockImplementation(((_o: any, text: string) => { shown.push(text); }) as any);
  (GameState as any).FeedbackMessageManager = { GetFeedbackTypeEnabled: () => enabled };
  (GameState as any).PartyManager = { getCurrentPlayer: () => leader, party: [leader, companion] };
  (GameState as any).CursorManager = { selectedObject: undefined };
});

describe('floating numbers', () => {
  it('shows damage done by the controlled character only', () => {
    floatDamageDone(creature(), leader, 5);
    floatDamageDone(creature(), companion, 7);
    expect(shown).toEqual(['5']);
  });

  it('shows a 0 over doors but not over creatures', () => {
    floatDamageDone(creature(), leader, 0);
    floatDamageDone(door(), leader, 0);
    expect(shown).toEqual(['0']);
  });

  it('shows damage the controlled character takes from others', () => {
    floatDamageTaken(leader, creature(), 4);
    floatDamageTaken(leader, leader, 3);
    floatDamageTaken(companion, creature(), 2);
    expect(shown).toEqual(['4']);
  });

  it('shows healing for the party and the selected target', () => {
    const stranger = creature();
    floatHealing(companion, 10);
    floatHealing(stranger, 11);
    (GameState as any).CursorManager.selectedObject = stranger;
    floatHealing(stranger, 12);
    expect(shown).toEqual(['10', '12']);
  });

  it('shows nothing when the option is off', () => {
    enabled = false;
    floatDamageDone(creature(), leader, 5);
    floatDamageTaken(leader, creature(), 4);
    floatHealing(leader, 3);
    expect(shown).toEqual([]);
  });
});
