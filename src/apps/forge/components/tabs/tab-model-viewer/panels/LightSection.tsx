import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { CheckProp, NumberProp, PropRow } from "./ModelFields";

export interface LightSectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeLight;
  editable: boolean;
}

type LightFlag = 'ambientFlag' | 'dynamicFlag' | 'affectDynamicFlag' | 'shadowFlag' | 'generateFlareFlag' | 'fadingLightFlag';

/** A light's switches and priority (its colour, radius and multiplier are among its keys). */
export const LightSection: React.FC<LightSectionProps> = ({ tab, modelNode, editable }) => {
  const light = modelNode;
  const set = (field: string, label: string, change: () => void) =>
    tab.editModel(`${field}:${light.uuid}`, label, change, 'look', light);
  const flag = (label: string, key: LightFlag, title?: string) => (
    <CheckProp label={label} title={title} value={!!light[key]} editable={editable} onChange={(on) => set(key, label, () => { (light as any)[key] = on ? 1 : 0; })} />
  );
  const hasFlare = light.flare?.textures?.length > 0;

  return (
    <SectionContainer name="Light">
      <NumberProp label="Priority" integer value={light.lightPriority ?? 0} editable={editable} onCommit={(v) => set('lightPriority', 'Light priority', () => { light.lightPriority = v; })} />
      {flag('Ambient', 'ambientFlag', 'Lights the area as ambient light only')}
      {flag('Dynamic', 'dynamicFlag')}
      {flag('Affect Dynamic', 'affectDynamicFlag', 'Lights creatures and other moving models')}
      {flag('Shadow', 'shadowFlag', 'Casts shadows')}
      {flag('Lens Flare', 'generateFlareFlag')}
      {flag('Fading', 'fadingLightFlag')}
      {hasFlare && (
        <>
          <PropRow label="Flare Radius">{light.flare.radius?.toFixed(2)}</PropRow>
          <PropRow label="Flare Textures"><span className="mvp-defines">{light.flare.textures.join(', ')}</span></PropRow>
        </>
      )}
    </SectionContainer>
  );
};
