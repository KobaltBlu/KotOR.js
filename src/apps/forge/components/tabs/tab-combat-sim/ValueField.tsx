import React from "react";
import { isFloat, numberIn } from "@apps/forge/combat-sim/sourceValues";
import type { TunedValue } from "@apps/forge/combat-sim/tunedValues";
import { ForgeNumberField, ForgeSelect } from "@apps/forge/components/ui";
import type { TabCombatSimState } from "@apps/forge/states/tabs/TabCombatSimState";

/** Long names break after an underscore rather than anywhere. */
export const breakable = (name: string) => name.split('_').map((part, i) => <React.Fragment key={i}>{i > 0 && <>_<wbr /></>}{part}</React.Fragment>);

/** One value of a script, to try another. */
export function ValueField({ tab, value }: { tab: TabCombatSimState; value: TunedValue }) {
  const { label, name, uses, options, token, file } = value;
  const saved = tab.savedValue(value);
  const where = `${file}.nss, line ${token.line}`;
  return (
    <label className="value-field" title={where}>
      <span>
        {breakable(label)}
        {name && uses !== undefined && uses > 1 && <small>Used in {uses} places</small>}
        {saved !== undefined && <small>{saved} in the file</small>}
      </span>
      {options ? (
        <ForgeSelect value={token.text} onChange={(e) => tab.setValue(value, e.target.value)}>
          {options.map((option) => <option key={option}>{option}</option>)}
        </ForgeSelect>
      ) : (
        <ForgeNumberField
          className="forge-input"
          value={numberIn(token.text)}
          step={isFloat(token.text) ? '0.1' : '1'}
          title={where}
          onCommit={(to) => tab.setNumber(value, to)}
        />
      )}
    </label>
  );
}
