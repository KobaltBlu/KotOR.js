/**
 * What a dialog that builds or fills a project is doing now.
 *
 * @file CreateProgress.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { ForgeProgress } from "@apps/forge/components/ui";

export interface CreateStep {
  step: string;
  /** Left out for a step that can't be counted. */
  current?: number;
  total?: number;
}

export const CreateProgress = function CreateProgress({ progress }: { progress?: CreateStep }) {
  if (!progress) return null;
  const { step, current = 0, total } = progress;
  return (
    <div style={{ marginTop: 12 }}>
      <p role="status" style={{ margin: "0 0 4px" }}>{step}…</p>
      {total ? <ForgeProgress value={(current / total) * 100} label={`${current} of ${total}`} aria-label={step} /> : null}
    </div>
  );
};
