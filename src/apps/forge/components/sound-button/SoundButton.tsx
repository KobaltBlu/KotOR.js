/**
 * Plays the sound a field names, and stops it.
 *
 * @file SoundButton.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect } from "react";
import { ForgeButton } from "@apps/forge/components/ui/ForgeButton";
import { useSoundPreview } from "@apps/forge/helpers/useSoundPreview";

export function SoundButton(props: { resRef: string }) {
  const { playing, error, play, stop } = useSoundPreview();
  const resRef = props.resRef.trim();
  // What plays is no longer what the field names.
  useEffect(() => stop, [resRef, stop]);
  const label = playing ? "Stop" : "Play";
  return (
    <ForgeButton
      type="button"
      size="sm"
      title={error || label}
      aria-label={error ? `${label}. ${error}` : label}
      disabled={!resRef}
      onClick={() => { if (playing) stop(); else void play(resRef); }}
    >
      <i className={`fa-solid ${error ? "fa-triangle-exclamation" : playing ? "fa-stop" : "fa-play"}`} aria-hidden />
    </ForgeButton>
  );
}
