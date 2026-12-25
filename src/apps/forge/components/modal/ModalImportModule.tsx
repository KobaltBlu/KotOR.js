/**
 * Modal: import a module archive into the current Forge project.
 *
 * @file ModalImportModule.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { askConfirm, notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useEffect, useState } from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import { ForgeButton, ForgeDialog, ForgeInput, ForgeInputGroup, ForgeProgress } from "@apps/forge/components/ui";
import { ProjectType } from "@apps/forge/enum/ProjectType";
import { importModuleArchive } from "@apps/forge/helpers/importModuleArchive";
import { ModuleArchivePicker, type PickedModule } from "@apps/forge/components/modal/ModuleArchivePicker";
import { Project } from "@apps/forge/Project";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { roomNamePrefix } from "@apps/forge/module-editor/room/roomNames";
import { copyProjectModuleRooms } from "@apps/forge/module-editor/room/copyModuleRooms";

export const ModalImportModule = (props: BaseModalProps) => {
  const modal = props.modal;
  const [show, setShow] = useState(modal.visible);
  const [picked, setPicked] = useState<PickedModule>();
  const [openEditorAfter, setOpenEditorAfter] = useState(true);
  const [copyRooms, setCopyRooms] = useState(false);
  /** The copies' name prefix; empty follows the project name. */
  const [roomPrefix, setRoomPrefix] = useState("");
  const effectiveRoomPrefix = roomNamePrefix(roomPrefix || ForgeState.project?.settings?.name || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number; filename: string }>();

  useEffect(() => {
    const onHide = () => setShow(false);
    const onShow = () => setShow(true);
    modal.addEventListener("onHide", onHide);
    modal.addEventListener("onShow", onShow);
    return () => {
      modal.removeEventListener("onHide", onHide);
      modal.removeEventListener("onShow", onShow);
    };
  }, [modal]);

  const applyToProject = async () => {
    const project = ForgeState.project;
    if (!(project instanceof Project)) {
      return;
    }
    project.settings.type = ProjectType.MODULE;
    await project.saveSettings();
    await project.initModule();
    await ProjectFileSystem.initializeProjectExplorer();
    if (openEditorAfter && project.hasModule()) {
      try {
        await project.initEditor();
      } catch (e) {
        console.error("Failed to open module editor after import", e);
      }
    }
  };

  const runImport = async () => {
    if (!picked) {
      return;
    }
    setBusy(true);
    setError("");
    setProgress(undefined);
    try {
      let overwriteExisting = false;
      while (true) {
        const result = await importModuleArchive({
          buffer: picked.buffer,
          filename: picked.name,
          companions: picked.companions.filter((item) => item.include).map((item) => item.buffer),
          overwriteExisting,
          onProgress: (current, total, filename) => setProgress({ current, total, filename }),
        });
        if (result.needsOverwrite) {
          const ok = await askConfirm({
            title: "Overwrite the existing module?",
            message: result.reason || "This project already has a module.",
            confirmLabel: "Overwrite",
            danger: true,
          });
          if (!ok) {
            return;
          }
          overwriteExisting = true;
          continue;
        }
        if (!result.ok) {
          setError(result.reason || "Import failed.");
          return;
        }
        const warnings = [...(result.warnings || [])];
        if (copyRooms && result.entryArea) {
          try {
            const copied = await copyProjectModuleRooms(
              result.entryArea,
              effectiveRoomPrefix,
              (current, total, room) => setProgress({ current, total, filename: `Copying room ${room}` }),
            );
            for (const skipped of copied.skipped) warnings.push(`Room not copied: ${skipped}`);
          } catch (e) {
            console.error("Failed to copy the module's rooms", e);
            warnings.push(`The rooms couldn't be copied: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        await applyToProject();
        if (warnings.length) {
          notifyError(warnings.join("\n"));
        }
        modal.close();
        return;
      }
    } catch (e) {
      console.error(e);
      setError("Import failed.");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const canImport = !!picked && !busy;
  return (
    <ForgeDialog
      show={show}
      onHide={() => modal.close()}
      backdrop="static"
      keyboard={!busy}
    >
      <ForgeDialog.Header closeButton>
        <ForgeDialog.Title>{modal.title}</ForgeDialog.Title>
      </ForgeDialog.Header>
      <ForgeDialog.Body>
        <p>Add the files of a module to this project. A project holds one module.</p>
        <ModuleArchivePicker value={picked} busy={busy} onChange={setPicked} />

        <label>
          <input
            type="checkbox"
            checked={openEditorAfter}
            disabled={busy}
            onChange={(e) => setOpenEditorAfter(e.target.checked)}
          />
          {" "}Open module editor after import
        </label>
        <label style={{ display: "block" }} title="Each room's model and walkmesh is copied under a name of the project's own, so the module never replaces the game's rooms (in the override folder, say). Copies can then be turned and reskinned.">
          <input
            type="checkbox"
            checked={copyRooms}
            disabled={busy}
            onChange={(e) => setCopyRooms(e.target.checked)}
          />
          {" "}Copy the rooms under the project's own names
        </label>
        {copyRooms ? (
          <ForgeInputGroup>
            <ForgeInputGroup.Text>Room prefix</ForgeInputGroup.Text>
            <ForgeInput
              type="text"
              value={roomPrefix}
              placeholder={effectiveRoomPrefix}
              maxLength={12}
              onChange={(e) => setRoomPrefix(e.target.value)}
              disabled={busy}
            />
            <ForgeInputGroup.Text>{`e.g. ${picked?.preview.entryArea || "m01aa"}_01a → ${effectiveRoomPrefix}_01a`}</ForgeInputGroup.Text>
          </ForgeInputGroup>
        ) : null}
        {progress ? (
          <ForgeProgress
            value={progress.total ? (progress.current / progress.total) * 100 : 0}
            label={`${progress.current} / ${progress.total} ${progress.filename}`}
            animated
          />
        ) : null}
        {error ? <p role="alert" style={{ color: "var(--forge-danger)" }}>{error}</p> : null}
      </ForgeDialog.Body>
      <ForgeDialog.Footer>
        <ForgeButton variant="secondary" onClick={() => modal.close()} disabled={busy}>Close</ForgeButton>
        <ForgeButton variant="primary" onClick={() => { void runImport(); }} disabled={!canImport}>
          {busy ? "Importing…" : "Import"}
        </ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
