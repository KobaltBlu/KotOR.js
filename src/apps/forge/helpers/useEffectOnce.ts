import { useEffect } from "react";

/**
 * Run an effect when the component mounts, and what it returns when the
 * component unmounts, also when that is before it was ever drawn again:
 * listeners left behind then would answer for a component that is gone.
 *
 * @file useEffectOnce.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export const useEffectOnce = (effect: Function) => {
  useEffect(() => {
    const cleanUp = effect();
    return () => {
      if (typeof cleanUp === "function") cleanUp();
    };
  }, []);
};
