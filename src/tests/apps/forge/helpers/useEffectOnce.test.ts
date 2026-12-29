import { expect, jest, test } from "@jest/globals";

/** Mounts the hook, and gives back what React runs at unmount. */
const mock_effects: Function[] = [];
jest.mock("react", () => ({
  useEffect: (effect: Function) => { mock_effects.push(effect); },
  useRef: (current: unknown) => ({ current }),
}));

import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";

test("a component that closes before it is drawn again still takes its listeners away", () => {
  const cleanUp = jest.fn();
  useEffectOnce(() => cleanUp);
  const unmount = mock_effects.pop()!();
  expect(cleanUp).not.toHaveBeenCalled();
  unmount();
  expect(cleanUp).toHaveBeenCalledTimes(1);
});

test("an effect with nothing to clean up may return anything", () => {
  useEffectOnce(() => Promise.resolve());
  expect(() => mock_effects.pop()!()()).not.toThrow();
});
