import React from "react";
import { ModalState } from "@apps/forge/states/modal/ModalState";
import { ModalExtractionResults } from "@apps/forge/components/modal/ModalExtractionResults";

export interface ExtractionResults {
  modelName: string;
  modelCount: number;
  textureCount: number;
  exportedFiles: string[];
  skippedFiles: string[];
  failedFiles: string[];
  /** Export the skipped files again, over the ones there, and show how that went. */
  replaceSkipped?: () => Promise<void>;
}

export class ModalExtractionResultsState extends ModalState {
  title: string = 'Extraction Results';
  results: ExtractionResults;

  constructor(results: ExtractionResults) {
    super();
    this.results = results;
    this.setView(<ModalExtractionResults modal={this} />);
  }
}
