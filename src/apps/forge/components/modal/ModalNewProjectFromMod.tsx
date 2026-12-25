/**
 * Modal: create a new Forge project from a module archive.
 *
 * @file ModalNewProjectFromMod.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useEffect, useState } from "react";
import { BaseModalProps } from "@apps/forge/interfaces/modal/BaseModalProps";
import {
  ForgeButton,
  ForgeDialog,
  ForgeInput,
  ForgeInputGroup,
  ForgeProgress,
  ForgeSelect,
} from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { ForgeFileSystem, ForgeFileSystemResponseType } from "@apps/forge/ForgeFileSystem";
import {
  canCreateForgeProject,
  resolveProjectGame,
  type ProjectStorageMode,
} from "@apps/forge/helpers/projectCreateOptions";
import {
  createForgeProjectFromModule,
  projectNameFromModuleArchive,
} from "@apps/forge/helpers/createForgeProjectFromModule";
import { ModuleArchivePicker, type PickedModule } from "@apps/forge/components/modal/ModuleArchivePicker";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { roomNamePrefix } from "@apps/forge/module-editor/room/roomNames";

interface ProjectDirectory {
  path?: string;
  name?: string;
  handle?: FileSystemDirectoryHandle;
}

const hasFolders = KotOR.ApplicationProfile.ENV != KotOR.ApplicationEnvironment.BROWSER || typeof window.showDirectoryPicker === "function";

function defaultStorageMode(): ProjectStorageMode {
  return KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER ? "virtual" : "local";
}

function defaultProjectGame(): GameEngineType {
  return resolveProjectGame(KotOR.GameState.GameKey || KotOR.ApplicationProfile.GameKey);
}

export const ModalNewProjectFromMod = (props: BaseModalProps) => {
  const modal = props.modal;
  const [show, setShow] = useState(modal.visible);
  const [projectName, setProjectName] = useState("");
  const [projectGame, setProjectGame] = useState<GameEngineType>(defaultProjectGame);
  const [projectDirectory, setProjectDirectory] = useState<ProjectDirectory>();
  const [storageMode, setStorageMode] = useState<ProjectStorageMode>(defaultStorageMode());
  const [picked, setPicked] = useState<PickedModule>();
  const [openEditorAfter, setOpenEditorAfter] = useState(true);
  const [copyRooms, setCopyRooms] = useState(false);
  /** The copies' name prefix; empty follows the project name. */
  const [roomPrefix, setRoomPrefix] = useState("");
  const effectiveRoomPrefix = roomNamePrefix(roomPrefix || projectName);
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

  const onPicked = (next: PickedModule | undefined) => {
    setPicked(next);
    setError(next && !next.preview.hasModuleIfo ? `${next.name} has no module.ifo, so it is not a module on its own. Choose another.` : "");
    if (next && !projectName.trim()) setProjectName(projectNameFromModuleArchive(next.name));
  };

  const handleSelectProjectDirectory = () => {
    ForgeFileSystem.showOpenDirectoryDialog().then((response) => {
      if (response.cancelled) {
        return;
      }
      if (response.type === ForgeFileSystemResponseType.FILE_SYSTEM_HANDLE) {
        setProjectDirectory({
          name: response.handle?.name,
          path: response.handle?.name as string,
          handle: response.handle as FileSystemDirectoryHandle,
        });
      }
      if (response.type === ForgeFileSystemResponseType.FILE_PATH_STRING) {
        setProjectDirectory({
          name: response.path?.split("/").pop(),
          path: response.path as string,
          handle: undefined,
        });
      }
    });
  };

  const createEnabled =
    !!picked?.preview.hasModuleIfo &&
    canCreateForgeProject({
      name: projectName,
      game: projectGame,
      storage: storageMode,
      directory: projectDirectory,
    }) &&
    !busy;

  const handleCreate = async () => {
    if (!createEnabled || !picked) {
      return;
    }
    setBusy(true);
    setError("");
    setProgress(undefined);
    try {
      const result = await createForgeProjectFromModule({
        name: projectName,
        game: projectGame,
        storage: storageMode,
        directory: projectDirectory,
        buffer: picked.buffer,
        filename: picked.name,
        companions: picked.companions.filter((item) => item.include).map((item) => item.buffer),
        openEditor: openEditorAfter,
        copyRoomsAs: copyRooms ? effectiveRoomPrefix : undefined,
        onProgress: (current, total, filename) => setProgress({ current, total, filename }),
      });
      if (!result.ok) {
        setError(result.reason || "Failed to create project from module.");
        return;
      }
      const warnings = result.warnings?.length
        ? result.warnings
        : result.import?.warnings || [];
      if (warnings.length) {
        notifyError(warnings.join("\n"));
      }
      modal.close();
    } catch (e) {
      console.error(e);
      setError("Failed to create project from module.");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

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
        <p>
          Make a project from the files of a module.
        </p>

        <ModuleArchivePicker value={picked} busy={busy} onChange={onPicked} />

        <h3>Project Details</h3>

        <ForgeInputGroup>
          <ForgeInputGroup.Text>Name</ForgeInputGroup.Text>
          <ForgeInput type="text" value={projectName} onChange={(e) => setProjectName(e.target.value)} disabled={busy} />
        </ForgeInputGroup>

        <ForgeInputGroup>
          <ForgeInputGroup.Text>Storage</ForgeInputGroup.Text>
          <ForgeSelect
            value={storageMode}
            onChange={(e) => setStorageMode(e.target.value as ProjectStorageMode)}
            disabled={busy}
          >
            <option value="virtual">Virtual folder</option>
            <option value="local" disabled={!hasFolders}>{hasFolders ? "Local folder" : "Local folder (not in this browser)"}</option>
          </ForgeSelect>
        </ForgeInputGroup>

        {storageMode === "local" && (
          <ForgeInputGroup>
            <ForgeInputGroup.Text>Directory</ForgeInputGroup.Text>
            <ForgeInput
              type="text"
              value={projectDirectory?.name || ""}
              onChange={(e) => setProjectDirectory({ path: e.target.value })}
              disabled={busy}
            />
            <ForgeButton variant="primary" onClick={handleSelectProjectDirectory} disabled={busy}>
              Locate
            </ForgeButton>
          </ForgeInputGroup>
        )}

        <ForgeInputGroup>
          <ForgeInputGroup.Text>Game</ForgeInputGroup.Text>
          <ForgeSelect
            value={projectGame}
            onChange={(e) => setProjectGame(resolveProjectGame(e.target.value))}
            disabled={busy}
          >
            <option value={GameEngineType.KOTOR}>KotOR</option>
            <option value={GameEngineType.TSL}>TSL</option>
          </ForgeSelect>
        </ForgeInputGroup>

        <label>
          <input
            type="checkbox"
            checked={openEditorAfter}
            disabled={busy}
            onChange={(e) => setOpenEditorAfter(e.target.checked)}
          />
          {" "}Open module editor after create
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
        <ForgeButton variant="secondary" onClick={() => modal.close()} disabled={busy}>
          Close
        </ForgeButton>
        <ForgeButton variant="primary" onClick={() => { void handleCreate(); }} disabled={!createEnabled}>
          {busy ? "Creating…" : "Create Project"}
        </ForgeButton>
      </ForgeDialog.Footer>
    </ForgeDialog>
  );
};
