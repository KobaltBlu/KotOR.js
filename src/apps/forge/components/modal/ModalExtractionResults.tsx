import React, { useEffect, useState } from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import { ModalExtractionResultsState } from "@apps/forge/states/modal/ModalExtractionResultsState";

export const ModalExtractionResults = (props: BaseModalProps) => {
  const modal = props.modal as ModalExtractionResultsState;
  const [show, setShow] = useState(modal.visible);
  const results = modal.results;

  useEffect(() => {
    const onHide = () => setShow(false);
    const onShow = () => setShow(true);
    modal.addEventListener('onHide', onHide);
    modal.addEventListener('onShow', onShow);
    return () => {
      modal.removeEventListener('onHide', onHide);
      modal.removeEventListener('onShow', onShow);
    };
  }, []);

  const handleClose = () => {
    modal.close();
  };

  const exported = results.exportedFiles.length;
  const skipped = results.skippedFiles.length;
  const failed = results.failedFiles.length;

  return (
    <ForgeDialog show={show} onHide={handleClose} size="lg">
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>Extraction Results</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        <p><strong>Model:</strong> {results.modelName}</p>
        <p>
          <strong>Models:</strong> {results.modelCount} ({results.modelCount * 2} files)
          &nbsp;&bull;&nbsp;
          <strong>Textures:</strong> {results.textureCount}
          &nbsp;&bull;&nbsp;
          <strong>Exported:</strong> {exported} files
          {skipped > 0 && (
            <>&nbsp;&bull;&nbsp;<strong style={{color: 'var(--forge-warning)'}}>Skipped:</strong> {skipped}</>
          )}
          {failed > 0 && (
            <>&nbsp;&bull;&nbsp;<strong style={{color: 'var(--forge-danger-text)'}}>Failed:</strong> {failed}</>
          )}
        </p>

        <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--forge-border)', borderRadius: '4px', padding: '8px', backgroundColor: 'var(--forge-bg-input)', fontSize: '12px', fontFamily: 'monospace' }}>
          {results.exportedFiles.map((file, i) => (
            <div key={`ok-${i}`} style={{ color: 'light-dark(#2e6b2e, #5cb85c)' }}>{file}</div>
          ))}
          {results.skippedFiles.map((file, i) => (
            <div key={`skip-${i}`} style={{ color: 'var(--forge-warning)' }}>SKIPPED: {file}</div>
          ))}
          {results.failedFiles.map((file, i) => (
            <div key={`fail-${i}`} style={{ color: 'var(--forge-danger-text)' }}>MISSING: {file}</div>
          ))}
        </div>
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        {skipped > 0 && results.replaceSkipped && (
          <ForgeButton
            variant="secondary"
            title="These files were in the folder already and were left as they are"
            onClick={() => {
              modal.close();
              void results.replaceSkipped?.();
            }}
          >
            Replace Skipped Files
          </ForgeButton>
        )}
        <ForgeButton variant="primary" onClick={handleClose}>Close</ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
