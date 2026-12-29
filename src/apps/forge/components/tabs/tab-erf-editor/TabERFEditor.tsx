import React, { useCallback, useEffect, useRef, useState } from "react";
import { BaseTabProps } from "@apps/forge/interfaces/BaseTabProps";
import { useEffectOnce } from "@apps/forge/helpers/useEffectOnce";
import { TabERFEditorState } from "@apps/forge/states/tabs";
import * as KotOR from "@apps/forge/KotOR";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import type { BrowsableArchive } from "@apps/forge/helpers/browsableArchive";
import { useContextMenu } from "@apps/forge/components/common/ContextMenu";
import { createERFContextMenuItems } from "@apps/forge/components/tabs/tab-erf-editor/ERFContextMenu";
import { ERFBrowserToolbar } from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserToolbar";
import { ERFBrowserBreadcrumbs } from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserBreadcrumbs";
import { ERFBrowserListing } from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserListing";
import { ERFBrowserPreview } from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserPreview";
import { isERFFolderNode } from "@apps/forge/components/tabs/tab-erf-editor/ERFBrowserTypes";
import "@/apps/forge/components/tabs/tab-erf-editor/tab-erf-editor.scss";

export const TabERFEditor = function (props: BaseTabProps) {
  const tab = props.tab as TabERFEditorState;
  const [generation, setGeneration] = useState(tab.browserGeneration);
  const { showContextMenu, ContextMenuComponent } = useContextMenu();

  const refresh = useCallback(() => {
    setGeneration(tab.browserGeneration);
  }, [tab]);

  useEffectOnce(() => {
    tab.addEventListener("onEditorFileLoad", refresh);
    tab.addEventListener("onBrowserChanged", refresh);
    return () => {
      tab.removeEventListener("onEditorFileLoad", refresh);
      tab.removeEventListener("onBrowserChanged", refresh);
    };
  });

  useEffect(() => {
    setGeneration(tab.browserGeneration);
  }, [tab, tab.browserGeneration]);

  const input = useRef<HTMLInputElement>(null);
  const onPicked = useRef<(files: File[]) => void>(undefined);
  const pickFiles = useCallback((then: (files: File[]) => void, multiple: boolean) => {
    if (!input.current) return;
    onPicked.current = then;
    input.current.multiple = multiple;
    input.current.click();
  }, []);
  const [dropping, setDropping] = useState(false);

  const onContextMenu = useCallback(
    (event: React.MouseEvent, node: FileBrowserNode) => {
      event.preventDefault();
      event.stopPropagation();
      if (!node.data?.resource) {
        return;
      }
      const several = tab.selectedNodes;
      if (several.length > 1 && several.includes(node)) {
        showContextMenu(event.clientX, event.clientY, [
          { id: "export-files", label: `Export ${several.length} Files...`, onClick: () => void tab.exportEntries(several) },
          { id: "sep-edit", separator: true },
          { id: "remove", label: `Remove ${several.length} Files`, onClick: () => void tab.removeEntries(several) },
        ]);
        return;
      }
      tab.selectNode(node);
      const contextMenuItems = createERFContextMenuItems({
        archive: node.data.archive,
        resource: node.data.resource,
      });
      contextMenuItems.push(
        { id: "sep-edit", separator: true },
        { id: "replace", label: "Replace Contents...", onClick: () => pickFiles((files) => void tab.replaceEntry(node, files[0]), false) },
        { id: "rename", label: "Rename...", onClick: () => void tab.renameEntry(node) },
        { id: "remove", label: "Remove", onClick: () => void tab.removeEntries([node]) },
      );
      showContextMenu(event.clientX, event.clientY, contextMenuItems);
    },
    [tab, showContextMenu, pickFiles],
  );

  const openERFResource = useCallback(async (archive: BrowsableArchive, key: KotOR.IERFKeyEntry) => {
    let buffer: Uint8Array;
    let buffer2: Uint8Array;
    if (key.resType == KotOR.ResourceTypes["mdl"] || key.resType == KotOR.ResourceTypes["mdx"]) {
      buffer = await archive.getResourceBufferByResRef(key.resRef, KotOR.ResourceTypes["mdl"]);
      buffer2 = await archive.getResourceBufferByResRef(key.resRef, KotOR.ResourceTypes["mdx"]);
      FileTypeManager.onOpenResource(
        new EditorFile({
          resref: key.resRef,
          reskey: KotOR.ResourceTypes["mdl"],
          buffer: buffer,
          buffer2: buffer2,
        }),
      );
    } else {
      buffer = await archive.getResourceBufferByResRef(key.resRef, key.resType);
      FileTypeManager.onOpenResource(
        new EditorFile({ resref: key.resRef, reskey: key.resType, buffer: buffer }),
      );
    }
  }, []);

  void generation;

  const visibleNodes = tab.getVisibleNodes();
  const cwdChildren = tab.getCwdChildren();
  const archive = tab.getCurrentArchive();
  const header = archive?.header;
  const selection = tab.selectedNodes;
  const several = selection.length > 1;
  const selected = selection.length === 1 ? selection[0] : undefined;

  return (
    <>
      <div className="tab-erf-editor">
        <ERFBrowserToolbar tab={tab} onAddFiles={() => pickFiles((files) => void tab.addFiles(files), true)} />
        <input
          ref={input}
          type="file"
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) onPicked.current?.(files);
          }}
        />
        <ERFBrowserBreadcrumbs tab={tab} />
        <div className="erf-body">
          <div
            className={`erf-listing-pane ${dropping ? "is-drop-target" : ""}`}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setDropping(true);
            }}
            onDragLeave={() => setDropping(false)}
            onDrop={(e) => {
              setDropping(false);
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              void tab.addFiles(Array.from(e.dataTransfer.files));
            }}
          >
            <ERFBrowserListing
              tab={tab}
              nodes={visibleNodes}
              onContextMenu={onContextMenu}
              onOpenResource={openERFResource}
            />
          </div>
          <div className="erf-preview-pane">
            <ERFBrowserPreview
              node={selected}
              folderFallback={several ? { name: `${selection.length} selected`, nodes: selection } : {
                name: tab.getCwd()?.name || tab.tabName,
                nodes: cwdChildren,
                archive,
              }}
            />
          </div>
        </div>
        <div className="erf-statusbar">
          <span>
            {tab.filterQuery.trim()
              ? `${visibleNodes.length} of ${cwdChildren.length} items`
              : `${cwdChildren.length} items`}
          </span>
          <span>
            {(header?.fileType || "ERF ").trim()} {(header?.fileVersion || "").trim()}
          </span>
          {several && (
            <span>
              {selection.length} selected, {KotOR.Utility.bytesToSize(selection.reduce((total, node) => total + (node.data?.size ?? 0), 0))}
            </span>
          )}
          {selected && (
            <span>
              {isERFFolderNode(selected) ? "Folder" : "File"}: {selected.name}
            </span>
          )}
        </div>
      </div>
      {ContextMenuComponent}
    </>
  );
};
