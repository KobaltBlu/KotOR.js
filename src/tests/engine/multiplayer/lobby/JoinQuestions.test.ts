import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { JoinQuestions } from "@engine/multiplayer/lobby/JoinQuestions";
import { GameState } from "@engine/runtime/GameState";

const before = { MenuManager: GameState.MenuManager, VideoManager: GameState.VideoManager, loadingModule: GameState.loadingModule };
let isOpen = false;
let isMovie = false;
const box = {
  text: '',
  onOk: () => {},
  onCancel: () => {},
  other: () => {},
  isVisible: () => isOpen,
  close: () => { isOpen = false; },
  showYesNo(text: string, onOk: () => void, onCancel: () => void, other?: { act: () => void }){ Object.assign(box, { text, onOk, onCancel, other: other?.act }); isOpen = true; },
};
/** As the box does it: first the answer, then it closes. */
const click = (answer: 'onOk' | 'onCancel' | 'other') => { box[answer](); box.close(); };

let questions: JoinQuestions;
const request = (id: number, name: string) => ({ id, name, approve: jest.fn(() => questions.drop(id)), decline: jest.fn(() => questions.drop(id)), block: jest.fn(() => questions.drop(id)) });

beforeEach(() => {
  jest.useFakeTimers();
  isOpen = isMovie = false;
  const closed = { isVisible: () => false };
  Object.assign(GameState, { MenuManager: { InGameConfirm: box, MenuTextEntry: closed, MenuAmount: closed }, VideoManager: { isMoviePlaying: () => isMovie }, loadingModule: false });
  questions = new JoinQuestions();
});
afterEach(() => {
  questions.clear();
  jest.useRealTimers();
  Object.assign(GameState, before);
});

describe('JoinQuestions', () => {
  it('asks who may come in, one after the other', () => {
    const [alex, kim] = [request(1, 'Alex'), request(2, 'Kim')];
    questions.add(alex);
    questions.add(kim);
    expect(box.text).toContain('Alex is trying to join your game.');
    click('onCancel');
    expect(alex.decline).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(box.text).toContain('Kim');
    click('onOk');
    expect(kim.approve).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    expect(isOpen).toBe(false);
  });

  it('can block who asks', () => {
    const alex = request(1, 'Alex');
    questions.add(alex);
    click('other');
    expect(alex.block).toHaveBeenCalledTimes(1);
    expect(alex.decline).not.toHaveBeenCalled();
    jest.advanceTimersByTime(5000);
    expect(isOpen).toBe(false);
  });

  it('waits while it would not be seen', () => {
    isMovie = true;
    questions.add(request(1, 'Alex'));
    expect(isOpen).toBe(false);
    isMovie = false;
    jest.advanceTimersByTime(500);
    expect(isOpen).toBe(true);
  });

  it('asks again when the box went away without an answer', () => {
    questions.add(request(1, 'Alex'));
    box.close();
    jest.advanceTimersByTime(500);
    expect(isOpen).toBe(true);
  });

  it('goes away with the player who asked, but leaves the question of someone else alone', () => {
    questions.add(request(1, 'Alex'));
    questions.drop(1);
    expect(isOpen).toBe(false);
    questions.add(request(2, 'Kim'));
    box.showYesNo('Something else', () => {}, () => {});
    questions.drop(2);
    expect(isOpen).toBe(true);
  });
});
