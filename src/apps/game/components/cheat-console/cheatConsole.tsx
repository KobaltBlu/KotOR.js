import React from "react";
import { useApp } from "@apps/game/context/AppContext";
import { CheatConsoleBar } from "@apps/game/components/cheat-console/CheatConsoleBar";
import { DebugToolsPanel } from "@apps/game/components/cheat-console/DebugToolsPanel";
import "@/apps/game/components/cheat-console/cheat-console.scss";

/** Controls that hand focus straight back after a click; fields and sliders keep it while in use. */
const RELEASES_FOCUS = 'button, input[type="checkbox"], input[type="radio"], summary';

export const CheatConsole = () => {
  const appContext = useApp();
  const [gameKey] = appContext.gameKey;

  // The game only reads keys while nothing on the page has focus, so a button
  // clicked here gives focus back at once instead of holding the keyboard.
  const onClick = (e: React.MouseEvent) => {
    const control = (e.target as Element).closest?.(RELEASES_FOCUS) as HTMLElement | null;
    control?.blur();
  };

  return (
    <div className={`cheat-console on ${gameKey}`} onClick={onClick}>
      <DebugToolsPanel />
      <CheatConsoleBar />
    </div>
  );
};
