import React from "react";
import { ForgeButton } from "@apps/forge/components/ui";
import type { EffectProblem } from "@apps/forge/spell-designer/checkEffect";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** What will not be in the game as it was meant, each with a way to what it is about. */
export function EffectProblems({ tab, problems, onShow }: { tab: TabSpellDesignerState; problems: readonly EffectProblem[]; onShow?: () => void }) {
  return (
    <ul className="effect-problems">
      {problems.map(({ part, says }) => {
        const layer = part && !tab.isInParts ? tab.layerWith(part)?.name : undefined;
        const name = layer ?? part;
        return (
          <li key={says}>
            <span>{says}</span>
            {name && (
              <ForgeButton size="sm" title={name} aria-label={`Show ${name}`} onClick={() => { if (layer) tab.selectLayer(layer); else tab.select(part); onShow?.(); }}>
                {layer ? "Show Layer" : "Show Part"}
              </ForgeButton>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Under the list, while there is something to look at. It leads to what that is. */
export function ProblemCount({ tab }: { tab: TabSpellDesignerState }) {
  const { length } = tab.problems;
  if (!length) return null;
  const toWhole = (): void => (tab.isInParts ? tab.select(undefined) : tab.selectLayer(undefined));
  return (
    <div className="part-list__silent is-warning" role="status">
      <span>{length === 1 ? "One thing may not look right in the game." : `${length} things may not look right in the game.`}</span>
      <ForgeButton size="sm" onClick={toWhole}>Show</ForgeButton>
    </div>
  );
}
