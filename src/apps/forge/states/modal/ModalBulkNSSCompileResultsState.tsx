import React from "react";
import type { BulkProjectNSSCompileOutcome } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { ModalState } from "@apps/forge/states/modal/ModalState";
import { ModalBulkNSSCompileResults } from "@apps/forge/components/modal/ModalBulkNSSCompileResults";

export class ModalBulkNSSCompileResultsState extends ModalState {
  outcome: BulkProjectNSSCompileOutcome;

  constructor(outcome: BulkProjectNSSCompileOutcome) {
    super();
    this.outcome = outcome;
    this.title = "Bulk NSS compile";
    this.setView(<ModalBulkNSSCompileResults modal={this} />);
  }
}
