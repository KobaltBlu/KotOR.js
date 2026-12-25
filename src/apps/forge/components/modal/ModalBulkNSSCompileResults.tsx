import React from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import { ForgeButton, ForgeDialog } from "@apps/forge/components/ui";
import type { BulkProjectNSSCompileOutcome } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { COMPILED_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { ModalBulkNSSCompileResultsState } from "@apps/forge/states/modal/ModalBulkNSSCompileResultsState";

export const ModalBulkNSSCompileResults = (props: BaseModalProps) => {
  const modal = props.modal as ModalBulkNSSCompileResultsState;
  const [show, setShow] = React.useState(modal.visible);
  const r: BulkProjectNSSCompileOutcome = modal.outcome;

  React.useEffect(() => {
    const onHide = () => setShow(false);
    const onShow = () => setShow(true);
    modal.addEventListener("onHide", onHide);
    modal.addEventListener("onShow", onShow);
    return () => {
      modal.removeEventListener("onHide", onHide);
      modal.removeEventListener("onShow", onShow);
    };
  }, [modal]);

  return (
    <ForgeDialog show={show} onHide={() => modal.close()} size="lg">
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>Bulk NSS compile</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        {r.abortedReason && (
          <p style={{ color: "var(--forge-danger-text)" }}>{r.abortedReason}</p>
        )}
        <p>
          <strong>Compiled:</strong> {r.succeeded} / {r.total}
          {r.failed > 0 && (
            <>
              {" "}
              &bull; <strong style={{ color: "var(--forge-danger-text)" }}>Failed:</strong> {r.failed}
            </>
          )}
        </p>
        <p style={{ fontSize: 12, opacity: 0.85 }}>
          Output folder: <code>{COMPILED_DIR}/</code> (mirrors source paths).
        </p>
        {r.includeOnly.length > 0 && (
          <p style={{ fontSize: 12, opacity: 0.85 }}>
            {r.includeOnly.length === 1 ? "1 script is" : `${r.includeOnly.length} scripts are`} only there to be included, so there was nothing to compile in {r.includeOnly.length === 1 ? "it" : "them"}.
          </p>
        )}

        {(r.failed > 0 || r.written.length > 0) && (
          <div
            style={{
              maxHeight: "340px",
              overflowY: "auto",
              border: "1px solid var(--forge-border)",
              borderRadius: "4px",
              padding: "8px",
              backgroundColor: "var(--forge-bg-input)",
              fontSize: "12px",
              fontFamily: "monospace",
            }}
          >
            {r.written.map((f, i) => (
              <div key={`ok-${i}`} style={{ color: "light-dark(#2e6b2e, #5cb85c)" }}>
                {f}
              </div>
            ))}
            {r.failures.map((f, fi) => (
              <div key={`fail-${fi}`} style={{ color: "var(--forge-danger-text)", marginTop: 6 }}>
                {f.relativePath}
                <ul style={{ margin: "4px 0 0 16px", color: "var(--forge-danger-text)" }}>
                  {f.messages.map((m, mi) => (
                    <li key={mi}>{m}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton variant="primary" onClick={() => modal.close()}>
          Close
        </ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
