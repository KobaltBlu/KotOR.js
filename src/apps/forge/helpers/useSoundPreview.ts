/**
 * One sound to play and stop with a button; playing it stops any other.
 *
 * @file useSoundPreview.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { SoundPreview } from "@apps/forge/helpers/soundPreview";

let stopOther: (() => void) | undefined;

export interface SoundPreviewControl {
  playing: boolean;
  /** Why the last sound asked for didn't play. */
  error: string;
  play: (resRef: string) => Promise<void>;
  stop: () => void;
}

/** @param onEnded Told when a sound plays to its end, not when it is stopped. */
export function useSoundPreview(onEnded?: () => void): SoundPreviewControl {
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const ended = useRef(onEnded);
  ended.current = onEnded;
  const [preview] = useState(() => new SoundPreview(() => {
    setPlaying(false);
    ended.current?.();
  }));

  const stop = useCallback(() => {
    preview.stop();
    if (stopOther === stop) stopOther = undefined;
    setPlaying(false);
    setError("");
  }, [preview]);

  const play = useCallback(async (resRef: string) => {
    if (stopOther !== stop) stopOther?.();
    stopOther = stop;
    setError("");
    setPlaying(true);
    try {
      await preview.play(resRef);
    } catch {
      setPlaying(false);
      setError(`"${resRef}" was not found or can't be played.`);
    }
  }, [preview, stop]);

  useEffect(() => stop, [stop]);

  return { playing, error, play, stop };
}
