/**
 * @file PropertyRow.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";

import { useRowNames } from "@apps/forge/helpers/useRowNames";

/** A sidebar property row. Its caption also names the controls beside it. */
export const PropertyRow = (props: React.HTMLAttributes<HTMLDivElement>) => {
  const { className, ...rest } = props;
  const ref = useRowNames(".property-editor-label");
  return <div {...rest} ref={ref} className={`property-editor-row${className ? ` ${className}` : ""}`} />;
};
