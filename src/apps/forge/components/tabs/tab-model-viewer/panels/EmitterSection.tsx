import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { CheckProp, NumberProp, TextProp, TripleProp } from "./ModelFields";

export interface EmitterSectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeEmitter;
  editable: boolean;
}

const UPDATE_MODES = ['Fountain', 'Single', 'Explosion', 'Lightning'];
const RENDER_MODES = ['Normal', 'Linked', 'Billboard_to_Local_Z', 'Billboard_to_World_Z', 'Aligned_to_World_Z', 'Aligned_to_Particle_Dir', 'Motion_Blur'];
const BLEND_MODES = ['Normal', 'Lighten', 'Punch-Through'];

const FLAGS: [KotOR.OdysseyModelEmitterFlag, string][] = [
  [KotOR.OdysseyModelEmitterFlag.P2P, 'Point to Point'],
  [KotOR.OdysseyModelEmitterFlag.P2P_SEL, 'P2P Bezier'],
  [KotOR.OdysseyModelEmitterFlag.AFFECTED_WIND, 'Affected by Wind'],
  [KotOR.OdysseyModelEmitterFlag.TINTED, 'Tinted'],
  [KotOR.OdysseyModelEmitterFlag.BOUNCE, 'Bounce'],
  [KotOR.OdysseyModelEmitterFlag.RANDOM, 'Random'],
  [KotOR.OdysseyModelEmitterFlag.INHERIT, 'Inherit'],
  [KotOR.OdysseyModelEmitterFlag.INHERIT_VEL, 'Inherit Velocity'],
  [KotOR.OdysseyModelEmitterFlag.INHERIT_LOCAL, 'Inherit Local'],
  [KotOR.OdysseyModelEmitterFlag.SPLAT, 'Splat'],
  [KotOR.OdysseyModelEmitterFlag.INHERIT_PART, 'Inherit Particle'],
  [KotOR.OdysseyModelEmitterFlag.DEPTH_TEXTURE, 'Depth Texture'],
];

type EmitterNumber = 'deadSpace' | 'blastRadius' | 'blastLength' | 'branchCount' | 'controlPTSmoothing' | 'gridX' | 'gridY' | 'spaceType' | 'renderOrder' | 'frameBlending';
type EmitterText = 'updateMode' | 'renderMode' | 'blendMode' | 'textureResRef' | 'chunkResRef' | 'depthTextureName';

/** How an emitter spawns and draws its particles (its rates and sizes are among its keys). */
export const EmitterSection: React.FC<EmitterSectionProps> = ({ tab, modelNode, editable }) => {
  const emitter = modelNode;
  const set = (field: string, label: string, change: () => void) =>
    tab.editModel(`${field}:${emitter.uuid}`, label, change, 'look', emitter);
  const num = (label: string, key: EmitterNumber, integer = false, title?: string) => (
    <NumberProp label={label} title={title} integer={integer} value={Number(emitter[key] ?? 0)} editable={editable}
      onCommit={(v) => set(key, label, () => { (emitter as any)[key] = v; })} />
  );
  const text = (label: string, key: EmitterText, options?: string[], resource?: 'texture' | 'mdl') => (
    <TextProp label={label} value={emitter[key] ?? ''} editable={editable} options={options} browse={resource}
      maxLength={key === 'chunkResRef' ? 16 : 32}
      onCommit={(value) => {
        if (resource && value && !KotOR.isResRef(value)) return `"${value}" isn't a resource name (up to 16 letters, digits or underscores).`;
        return set(key, label, () => { (emitter as any)[key] = resource ? value.toLowerCase() : value; });
      }} />
  );

  // The reference child (omenref) marks where the emitter's beams end.
  const target = emitter.children?.find((child) => (child.nodeType & KotOR.OdysseyModelNodeType.Reference) === KotOR.OdysseyModelNodeType.Reference);

  return (
    <SectionContainer name="Emitter">
      {text('Update', 'updateMode', UPDATE_MODES)}
      {text('Render', 'renderMode', RENDER_MODES)}
      {text('Blend', 'blendMode', BLEND_MODES)}
      {text('Texture', 'textureResRef', undefined, 'texture')}
      {emitter.textureResRef ? (
        <div className="mvp-texture-preview"><TextureCanvas texture={emitter.textureResRef} width={64} height={64} /></div>
      ) : null}
      {text('Chunk', 'chunkResRef', undefined, 'mdl')}
      {text('Depth Texture', 'depthTextureName')}
      {num('Grid X', 'gridX', true, 'Texture frames across')}
      {num('Grid Y', 'gridY', true, 'Texture frames down')}
      {num('Render Order', 'renderOrder', true)}
      {num('Spawn Type', 'spaceType', true)}
      {num('Dead Space', 'deadSpace')}
      {num('Blast Radius', 'blastRadius')}
      {num('Blast Length', 'blastLength')}
      {num('Branch Count', 'branchCount', true)}
      {num('Control Pt Smoothing', 'controlPTSmoothing')}
      {num('Frame Blending', 'frameBlending', true)}
      <CheckProp label="Loop" value={!!emitter.loop} editable={editable} onChange={(on) => set('loop', 'Loop', () => { emitter.loop = on ? 1 : 0; })} />
      <CheckProp label="Two-Sided" value={!!emitter.twoSidedTex} editable={editable} onChange={(on) => set('twoSidedTex', 'Two-sided', () => { emitter.twoSidedTex = on ? 1 : 0; })} />
      {target ? (
        <TripleProp
          label={`Target (${target.name})`}
          value={[target.position.x, target.position.y, target.position.z]}
          editable={editable}
          onCommit={([x, y, z]) => tab.editModel(`rest-position:${target.uuid}`, 'Move emitter target', () => KotOR.setNodeRestPosition(target, { x, y, z }), 'place', target)}
        />
      ) : null}
      {FLAGS.map(([flag, label]) => (
        <CheckProp
          key={flag}
          label={label}
          value={((emitter.nFlags ?? 0) & flag) === flag}
          editable={editable}
          onChange={(on) => set(`flag${flag}`, label, () => KotOR.setEmitterFlag(emitter, flag, on))}
        />
      ))}
    </SectionContainer>
  );
};
