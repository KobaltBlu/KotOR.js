import React from "react"
import "@/apps/forge/components/forge-checkbox/forge-checkbox.scss"
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";

export const ForgeCheckbox = function(props: { label: string, /** Read out instead of the label where the label is shown elsewhere. */ name?: string, info?: string, value: boolean, onChange: (value: boolean) => void }) {
  const box = (
    <label className="forge-checkbox__label">
      <input type="checkbox" aria-label={props.name} checked={!!props.value} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
  return (
    <div className="forge-checkbox">
      {props.info ? <InfoBubble content={props.info} position="right">{box}</InfoBubble> : box}
    </div>
  );
}
