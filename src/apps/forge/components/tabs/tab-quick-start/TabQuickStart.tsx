import { askConfirm, notifyError } from "@apps/forge/messages/ForgeMessages";
import React, { useState, useCallback, memo } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { Project } from "@apps/forge/Project";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { EditorFile } from "@apps/forge/EditorFile";
import { RecentProject } from "@apps/forge/RecentProject";
import "@/apps/forge/components/tabs/tab-quick-start/TabQuickStart.scss";
import { ModalNewProjectState } from "@apps/forge/states/modal/ModalNewProjectState";
import { openNewProjectFromModWizard } from "@apps/forge/helpers/openNewProjectFromModWizard";
import {
  ListedVirtualProjectFolder,
  deleteStoredVirtualProjectFolder,
  loadVirtualProjectFoldersForRestore,
} from "@apps/forge/virtual/VirtualProjectFolder";

export const TabQuickStart = memo(function TabQuickStart(props: BaseTabProps) {
  const [files, setFiles] = useState<EditorFile[]>(ForgeState.recentFiles);
  const [projects, setProjects] = useState<RecentProject[]>(ForgeState.recentProjects);
  const [virtualProjects, setVirtualProjects] = useState<ListedVirtualProjectFolder[]>([]);
  const [opening, setOpening] = useState<string | null>(null);

  const refreshVirtualProjects = useCallback(async () => {
    const listed = await loadVirtualProjectFoldersForRestore(ForgeState.recentProjects);
    setVirtualProjects(listed);
  }, []);

  const onBtnOpenFile = useCallback(() => {
    ForgeState.openFile();
  }, []);

  const onBtnNewProject = useCallback(() => {
    const newProjectModalState = new ModalNewProjectState();
    ForgeState.modalManager.addModal(newProjectModalState);
    newProjectModalState.open();
  }, []);

  const onBtnNewProjectFromMod = useCallback(() => {
    openNewProjectFromModWizard();
  }, []);

  const onBtnOpenProject = useCallback(() => {
    Project.OpenByDirectory();
  }, []);

  const onRecentFilesUpdated = useCallback(() => {
    setFiles([...ForgeState.recentFiles]);
  }, []);

  const onRecentProjectsUpdated = useCallback(() => {
    setProjects([...ForgeState.recentProjects]);
    void refreshVirtualProjects();
  }, [refreshVirtualProjects]);

  useEffectOnce(() => {
    ForgeState.addEventListener('onRecentFilesUpdated', onRecentFilesUpdated);
    ForgeState.addEventListener('onRecentProjectsUpdated', onRecentProjectsUpdated);
    void refreshVirtualProjects();
    return () => {
      ForgeState.removeEventListener('onRecentFilesUpdated', onRecentFilesUpdated);
      ForgeState.removeEventListener('onRecentProjectsUpdated', onRecentProjectsUpdated);
    };
  });

  const openProject = useCallback(async (project: RecentProject) => {
    if (opening) return;
    const name = project.getDisplayName();
    setOpening(name);
    try {
      if (!(await Project.OpenRecent(project)) && project.virtual) {
        notifyError(`"${name}" could not be opened.`);
        await refreshVirtualProjects();
      }
    } finally {
      setOpening(null);
    }
  }, [opening, refreshVirtualProjects]);

  const removeProject = useCallback(async (project: RecentProject) => {
    if (!project.virtual) {
      await ForgeState.removeRecentProject(project);
      return;
    }
    const name = project.name as string;
    if (ForgeState.project && ProjectFileSystem.isVirtual && ProjectFileSystem.rootDirectoryHandle?.name === name) {
      notifyError(`"${name}" is open. Close it before deleting it.`);
      return;
    }
    if (opening || !(await askConfirm({
      title: `Delete the project "${name}"?`,
      message: "Every file in it is deleted from this browser. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    }))) {
      return;
    }
    if (!(await deleteStoredVirtualProjectFolder(name))) {
      notifyError(`"${name}" could not be deleted.`);
      return;
    }
    await ForgeState.removeRecentProject(project);
    await refreshVirtualProjects();
  }, [opening, refreshVirtualProjects]);

  // Each project once: the recent ones first, then the others kept in this browser.
  const recentVirtual = new Set(projects.filter((project) => project.virtual).map((project) => project.name));
  const listed = [
    ...projects,
    ...virtualProjects
      .filter((entry) => !recentVirtual.has(entry.name))
      .map((entry) => new RecentProject({ name: entry.name, handle: entry.handle, virtual: true })),
  ];

  return (
    <div className="quick-start-container">
      {/* Hero Section */}
      <div className="hero-section">
        <h1 className="hero-title">FORGE</h1>
        <p className="hero-subtitle">Odyssey Engine Modding Tool</p>
      </div>

      {/* Content Grid */}
      <div className="content-grid">
        {/* Quick Actions */}
        <div className="quick-start-card quick-actions-card" data-trask-target="quick-start-actions">
          <h2 className="quick-start-card-title">
            <i className="fa-solid fa-rocket" aria-hidden="true" />
            <span>Quick Start</span>
          </h2>
          <div className="action-buttons">
            <button type="button" className="action-button" onClick={onBtnOpenFile}>
              <i className="fa-solid fa-file-code" aria-hidden="true" />
              <span>Open File</span>
            </button>
            <button type="button" className="action-button" onClick={onBtnNewProject}>
              <i className="fa-solid fa-folder-plus" aria-hidden="true" />
              <span>New Project</span>
            </button>
            <button type="button" className="action-button" onClick={onBtnNewProjectFromMod}>
              <i className="fa-solid fa-box-archive" aria-hidden="true" />
              <span>New Project from Module</span>
            </button>
            <button type="button" className="action-button" onClick={onBtnOpenProject}>
              <i className="fa-solid fa-folder-open" aria-hidden="true" />
              <span>Open Project</span>
            </button>
          </div>
        </div>

        {/* Recent Projects */}
        <div className="quick-start-card">
          <h2 className="quick-start-card-title">
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
            <span>Recent Projects</span>
          </h2>
          {listed.length > 0 ? (
            <ul className="recent-items-list">
              {listed.map((project, index) => {
                const name = project.virtual ? project.name || project.getDisplayName() : project.getDisplayName();
                const removeLabel = project.virtual ? `Delete ${name}` : `Remove ${name} from this list`;
                return (
                  <li key={`${project.virtual ? "browser" : "folder"}:${project.getIdentifier() ?? index}`} className="recent-item">
                    <button type="button" className="recent-item__open" disabled={!!opening} onClick={() => { void openProject(project); }}>
                      <i className={`fa-solid ${project.virtual ? "fa-box" : "fa-folder"} item-icon`} aria-hidden="true" />
                      <span className="item-content">
                        <span className="item-name">{name}</span>
                        <span className="item-path">
                          {opening === project.getDisplayName() ? "Opening..." : project.virtual ? "Kept in this browser" : project.path && project.path !== name ? project.path : "Folder on this computer"}
                        </span>
                      </span>
                    </button>
                    <button type="button" className="remove-button" disabled={!!opening} title={removeLabel} aria-label={removeLabel} onClick={() => { void removeProject(project); }}>
                      <i className={`fa-solid ${project.virtual ? "fa-trash" : "fa-xmark"}`} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="empty-state">Projects you make or open are listed here.</p>
          )}
        </div>

        {/* Recent Files - Full Width */}
        <div className="quick-start-card quick-start-card-full-width">
          <h2 className="quick-start-card-title">
            <i className="fa-solid fa-file-lines" aria-hidden="true" />
            <span>Recent Files</span>
          </h2>
          {files.length > 0 ? (
            <ul className="recent-items-list">
              {files.map((file) => (
                <li key={file.path} className="recent-item">
                  <button type="button" className="recent-item__open" onClick={() => { void ForgeState.openRecentFile(file); }}>
                    <i className="fa-solid fa-file item-icon" aria-hidden="true" />
                    <span className="item-content">
                      <span className="item-name">{file.getFilename()}</span>
                      <span className="item-path">{file.getPrettyPath()}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="remove-button"
                    onClick={() => ForgeState.removeRecentFile(file)}
                    title={`Remove ${file.getFilename()} from this list`}
                    aria-label={`Remove ${file.getFilename()} from this list`}
                  >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-state">Files you open are listed here.</p>
          )}
        </div>
      </div>
    </div>
  );
});
