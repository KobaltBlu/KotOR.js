import { describe, expect, jest, test } from '@jest/globals';
import { pressable } from '@apps/forge/helpers/pressable';

const key = (name: string, inside = false) => {
  const target = {};
  return { key: name, target, currentTarget: inside ? {} : target, preventDefault: jest.fn(), stopPropagation: jest.fn() } as any;
};

describe('pressable', () => {
  test('answers to the mouse, Enter and Space', () => {
    const press = jest.fn();
    const props = pressable(press, { label: 'Move', pressed: true });
    props.onClick({} as any);
    props.onKeyDown(key('Enter'));
    props.onKeyDown(key(' '));
    props.onKeyDown(key('a'));
    expect(press).toHaveBeenCalledTimes(3);
    expect(props).toMatchObject({ role: 'button', tabIndex: 0, 'aria-label': 'Move', 'aria-pressed': true });
  });

  test('leaves keys typed in a field inside it alone', () => {
    const press = jest.fn();
    const event = key(' ', true);
    pressable(press).onKeyDown(event);
    expect(press).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  test('does nothing while disabled', () => {
    const press = jest.fn();
    const props = pressable(press, { disabled: true });
    props.onClick({} as any);
    props.onKeyDown(key('Enter'));
    expect(press).not.toHaveBeenCalled();
    expect(props.tabIndex).toBe(-1);
  });
});
