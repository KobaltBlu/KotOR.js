/**
 * How the quest journal orders its entries, the same in both games.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { JournalManager } from '@engine/managers/JournalManager';
import { MenuJournal } from '@engine/games/kotor/menu/MenuJournal';

(GameState as any).JournalManager = JournalManager;

enum JournalSort { RECEIVED, NAME, PRIORITY, PLANET }

const quest = (name: string, date: number, time: number, priority: number, planet_id: number) => ({
  date, time, category: { name: { getTLKValue: () => name }, priority, planet_id },
}) as any;

const quests = [
  quest('Swoop', 1, 10, 4, 2),
  quest('apprentice', 1, 20, 1, 5),
  quest('Bounty', 2, 5, 4, 5),
  quest('Zaalbar', 2, 1, 0, 0),
];

function order(sort: JournalSort){
  const menu = Object.create(MenuJournal.prototype) as any;
  Object.defineProperty(menu, 'sort', { value: sort });
  return [...quests].sort((a, b) => menu.compareEntries(a, b)).map((q) => q.category.name.getTLKValue());
}

describe('MenuJournal order', () => {
  it('received: newest first', () => {
    expect(order(JournalSort.RECEIVED)).toEqual(['Bounty', 'Zaalbar', 'apprentice', 'Swoop']);
  });
  it('name: A to Z with capitals first', () => {
    expect(order(JournalSort.NAME)).toEqual(['Bounty', 'Swoop', 'Zaalbar', 'apprentice']);
  });
  it('priority: lowest number first, newest first among equals', () => {
    expect(order(JournalSort.PRIORITY)).toEqual(['Zaalbar', 'apprentice', 'Bounty', 'Swoop']);
  });
  it('planet: highest first, newest first among equals', () => {
    expect(order(JournalSort.PLANET)).toEqual(['Bounty', 'apprentice', 'Swoop', 'Zaalbar']);
  });
});
