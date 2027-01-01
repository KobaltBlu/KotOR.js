import React, { useId, useMemo, useRef, useState } from "react";
import sigil from "@assets/forge/effects/eclipse/fx_eclsigil.png";
import { executeCommand } from "@apps/forge/commands/forgeCommands";
import { onFindKey, PickList } from "@apps/forge/components/tabs/tab-spell-builder/PickList";
import { ForgeButton, ForgeInput, ForgeSelect } from "@apps/forge/components/ui";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { matches, startsWords } from "@apps/forge/spell-builder/effectList";
import type { StartingPoint } from "@apps/forge/spell-designer/listStartingPoints";
import { STARTERS } from "@apps/forge/spell-designer/starters";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

/** What to begin an effect with. */
export function EffectStart({ tab }: { tab: TabSpellDesignerState }) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState<"game" | "own">("game");
  const [picked, setPicked] = useState<string>();
  const [typedName, setName] = useState<string>();
  const name = typedName ?? tab.freeName;
  const [isNamed, setIsNamed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const { starts } = tab;
  const items = useMemo(
    () => {
      const all = starts.filter(({ model, effect, isOwn }) => isOwn === (shown === "own") && matches(typed, model, effect));
      const isMeant = ({ model, effect }: StartingPoint): boolean => startsWords(typed, model, effect ?? "");
      return [...all.filter(isMeant), ...all.filter((each) => !isMeant(each))];
    },
    [starts, shown, typed],
  );
  const start = items.find(({ model }) => model === picked);
  const hasProject = ProjectFileSystem.hasRoot();
  const canStart = hasProject && !tab.isStarting && !tab.isListing;
  const nameProblem = name === "v_" ? "Give it a name after v_." : tab.nameProblem(name);

  return (
    <div className="tab-spell-builder effect-start">
      <h1>New Effect Model</h1>
      <ForgeButton className="effect-start__help" onClick={() => void executeCommand("forge.help.effects")}>How to Make Effects</ForgeButton>
      {!hasProject && <p className="effect-start__say" role="status">Effects are kept in a project. Use File, Open Project or New Project first.</p>}
      {tab.problem && <p className="effect-start__say effect-start__problem" role="alert">{tab.problem}</p>}
      {tab.isStarting && <p className="effect-start__say" role="status">Putting it into the project…</p>}

      <div className="effect-start__ways">
        <div className="effect-start__quick">
          <form
            className="effect-start__empty" aria-labelledby={`${id}-empty`}
            onSubmit={(e) => {
              e.preventDefault();
              setIsNamed(true);
              if (!nameProblem && canStart) void tab.startWithNothing(name);
            }}
          >
            <h2 id={`${id}-empty`}>Build a New One</h2>
            <p>Stack layers from every effect in the game, such as sparks, smoke and rings, and change their color, size and time.</p>
            <label htmlFor={`${id}-name`}>Name of the model</label>
            <ForgeInput
              id={`${id}-name`} value={name} maxLength={16} spellCheck={false} aria-invalid={isNamed && !!nameProblem} aria-describedby={`${id}-name-note`}
              onChange={(e) => setName(e.target.value.toLowerCase())}
            />
            <p id={`${id}-name-note`} className={isNamed && nameProblem ? "effect-start__problem" : "tab-spell-builder__note"} role={isNamed && nameProblem ? "alert" : undefined}>
              {isNamed && nameProblem ? nameProblem : "You can keep this one. The games' effects begin with v_."}
            </p>
            <ForgeButton type="submit" variant="primary" disabled={!canStart}>Start Building</ForgeButton>
          </form>

          <section className="effect-start__example" aria-labelledby={`${id}-example`}>
            <h2 id={`${id}-example`}>Start from One of These</h2>
            <p className="effect-start__about">Each is made of layers you can recolor, move and swap.</p>
            <ul className="effect-start__starters">
              {STARTERS.map((starter) => (
                <li key={starter.name}>
                  <div>
                    <h3>{starter.name}</h3>
                    <p>{starter.about}</p>
                  </div>
                  <ForgeButton disabled={!canStart} aria-label={`Start from ${starter.name}`} onClick={() => void tab.startWithStarter(starter)}>Start</ForgeButton>
                </li>
              ))}
            </ul>
            <img src={sigil} alt="" width={128} height={128} />
            <h3>Eclipse</h3>
            <p>Six comets circle a burning sigil and fall into a black sun, which bursts into a pillar of fire. Take it apart to see how it is made, and change what you like.</p>
            <ForgeButton disabled={!canStart} onClick={() => void tab.startWithEclipse()}>Open a Copy of Eclipse</ForgeButton>
          </section>
        </div>

        <section className="effect-start__game" aria-labelledby={`${id}-game`}>
          <h2 id={`${id}-game`}>Change an Effect</h2>
          <p className="effect-start__about">It opens taken apart into its layers, each with a few settings.</p>
          <div className="tab-spell-builder__find">
            <label htmlFor={`${id}-find`}>Find</label>
            <ForgeInput id={`${id}-find`} type="search" value={typed} placeholder="Name of the effect or its model" onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => onFindKey(e, listRef.current, start ? undefined : () => setPicked(items[0].model))} />
            <label htmlFor={`${id}-shown`}>Show</label>
            <ForgeSelect id={`${id}-shown`} value={shown} onChange={(e) => setShown(e.target.value as typeof shown)}>
              <option value="game">The game&apos;s effects</option>
              <option value="own">This project&apos;s effects</option>
            </ForgeSelect>
          </div>
          {tab.isListing ? <p className="tab-spell-builder__count" role="status">Loading…</p> : items.length ? (
            <PickList
              listRef={listRef}
              label={shown === "own" ? "This project's effects" : "The game's effects"} items={items} keyOf={({ model }) => model} picked={picked}
              onPick={({ model }) => setPicked(model)}
              onAdd={(item) => { if (canStart) void tab.startWith(item); }}
            >
              {({ model, effect }) => (
                <>
                  <span className="spell-pick-list__name">{effect ?? model}</span>
                  <span className="spell-pick-list__about">{effect ? model : "In no effect"}</span>
                </>
              )}
            </PickList>
          ) : (
            <div className="tab-spell-builder__none" role="status">
              {typed.trim() ? <p>No effect has &ldquo;{typed.trim()}&rdquo; in it.</p> : <p>{shown === "own" ? "The project has no effects yet." : "The game's effects could not be found."}</p>}
              {typed.trim() && <ForgeButton size="sm" onClick={() => setTyped("")}>Clear Search</ForgeButton>}
            </div>
          )}
          <div className="effect-start__do">
            <ForgeButton disabled={!start || !canStart} onClick={() => start && void tab.startWith(start)}>{shown === "own" ? "Open" : "Open a Copy"}</ForgeButton>
            <span className="tab-spell-builder__note">{shown === "own" ? "Works on the project's own file." : "The game's own file is never changed."}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
