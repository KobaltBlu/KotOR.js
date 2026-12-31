import React from "react";
import { ForgeButton } from "@apps/forge/components/ui";
import type { GamePower } from "@apps/forge/spell-builder/powerList";
import type { TabSpellBuilderState } from "@apps/forge/states/tabs/TabSpellBuilderState";

/** One of the game's powers, to be shown as it is or copied into the spell. */
export function PowerDetails({ tab, power }: { tab: TabSpellBuilderState; power: GamePower }) {
  const isBusy = tab.isOpening || tab.isCopying;
  const copied = tab.copied?.power === power.id ? tab.copied : undefined;
  const isEmpty = !tab.spell.layers.length;

  return (
    <>
      <h2>{power.name}</h2>
      <div className="tab-spell-builder__buttons">
        <ForgeButton size="sm" variant="primary" disabled={isBusy} onClick={() => void tab.copyPower(power)}>Copy into Spell</ForgeButton>
        <ForgeButton size="sm" disabled={isBusy} onClick={() => void tab.play()}>Play Alone</ForgeButton>
      </div>
      <p className="tab-spell-builder__note">
        Copies what the power does in one use by a level 8 caster with average dice, as layers that you can change.
        It does not copy the rules behind it, such as damage that grows with the caster&apos;s level.
        {!isEmpty && " The layers are added at the playhead, beside those there are."}
      </p>
      <div className="tab-spell-builder__copied" role="status">
        {copied && (
          <>
            <p>
              {copied.layers ? `Copied as ${copied.layers === 1 ? "one layer" : `${copied.layers} layers`}.`
                : "Nothing was copied. On the stage this power does nothing that a layer can do."}
            </p>
            {copied.leftOut.length > 0 && (
              <>
                <h3>Not copied</h3>
                <p>The power also does this, and there is no layer for it. You can write it as your own code.</p>
                <ul>{copied.leftOut.map((name) => <li key={name}>{name}</li>)}</ul>
              </>
            )}
            {copied.notes.length > 0 && (
              <>
                <h3>Different from the game</h3>
                <ul>{copied.notes.map((note) => <li key={note}>{note}</li>)}</ul>
              </>
            )}
          </>
        )}
      </div>
      {power.description && <p className="tab-spell-builder__description">{power.description}</p>}
      <dl>
        <dt>Number</dt>
        <dd>{power.id}</dd>
        <dt>Label</dt>
        <dd>{power.label}</dd>
      </dl>
    </>
  );
}
