import React, { useEffect, useState } from "react";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";

/**
 * The walkmesh brush's materials: one swatch per surface material, in the
 * colour the walkmesh layer draws it. Walkable materials are listed first.
 */
export const ModuleWalkmeshPaintBar: React.FC<{ tab: TabModuleEditorState }> = ({ tab }) => {
  const [walkIndex, setWalkIndex] = useState(tab.paintWalkIndex);
  useEffect(() => {
    const onChange = () => setWalkIndex(tab.paintWalkIndex);
    tab.addEventListener('onPaintMaterialChange', onChange);
    onChange();
    return () => tab.removeEventListener('onPaintMaterialChange', onChange);
  }, [tab]);

  const materials = (KotOR.OdysseyModelUtility?.SURFACEMATERIALS ?? [])
    .map((material, index) => ({ material, index }))
    .filter(({ material }) => !!material && !!String(material.label || '').trim());
  const ordered = [
    ...materials.filter(({ material }) => material.walk),
    ...materials.filter(({ material }) => !material.walk),
  ];
  const current = KotOR.OdysseyModelUtility?.SURFACEMATERIALS?.[walkIndex];

  return (
    <div className="module-paint-bar" role="toolbar" aria-label="Walkmesh materials">
      <span className="module-paint-bar__current">
        {current ? `${walkIndex}: ${current.label}${current.walk ? '' : ' (not walkable)'}` : 'Pick a material'}
      </span>
      <div className="module-paint-bar__swatches">
        {ordered.map(({ material, index }, i) => {
          const color = KotOR.OdysseyWalkMesh.colorForMaterialIndex(index);
          const breakBefore = i > 0 && !material.walk && ordered[i - 1].material.walk;
          return (
            <React.Fragment key={index}>
              {breakBefore ? <span className="module-paint-bar__sep" title="Not walkable from here" /> : null}
              <button
                type="button"
                className={`module-paint-bar__swatch${index === walkIndex ? ' is-active' : ''}${material.walk ? '' : ' is-blocked'}`}
                title={`${index}: ${material.label}${material.walk ? '' : ' (not walkable)'}${material.lineOfSight ? '' : ', blocks sight'}`}
                style={{ backgroundColor: color.getStyle() }}
                onClick={() => tab.setPaintWalkIndex(index)}
              />
            </React.Fragment>
          );
        })}
      </div>
      <span className="module-paint-bar__hint">Drag to paint · Ctrl+click: pick · Save writes the room .wok</span>
    </div>
  );
};
