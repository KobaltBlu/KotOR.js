import { canPickFolders } from "@apps/forge/helpers/BrowserFiles";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import { whileExporting } from "@apps/forge/helpers/runningExports";
import { askConfirm, notifyError } from "@apps/forge/messages/ForgeMessages";
import React from 'react';
import { ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import * as KotOR from "@apps/forge/KotOR";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { forgeArchivesSettings } from "@apps/forge/settings/forgeEditorsSettings";
import { openArchive, archiveEntries, type BrowsableArchive } from "@apps/forge/helpers/browsableArchive";
import { ForgeFileSystem } from "@apps/forge/ForgeFileSystem";

declare const dialog: any;

const exportAllResourceTypes = [KotOR.ResourceTypes['erf'], KotOR.ResourceTypes['hak'], KotOR.ResourceTypes['mod'], KotOR.ResourceTypes['sav'], KotOR.ResourceTypes['rim']];

async function confirmExtractOverwrite(fileName: string, exists: boolean): Promise<boolean> {
  if (!exists || !forgeArchivesSettings.get().confirmExtractOverwrite) {
    return true;
  }
  return askConfirm({ title: `Overwrite ${fileName}?`, message: "It already exists in that folder.", confirmLabel: "Overwrite", danger: true });
}

export interface ERFContextMenuProps {
  archive: BrowsableArchive;
  resource: Pick<KotOR.IERFKeyEntry, "resRef" | "resType">;
}

export const createERFContextMenuItems = (props: ERFContextMenuProps): ContextMenuItem[] => {
  const {
    archive, resource
  } = props;

  const exportItems: ContextMenuItem[] = [
    {
      id: 'open-file',
      label: 'Open File',
      onClick: async () => {
        let buffer: Uint8Array;
        let buffer2: Uint8Array;
        if(resource.resType == KotOR.ResourceTypes['mdl'] || resource.resType == KotOR.ResourceTypes['mdx']){
          buffer = await archive.getResourceBufferByResRef(resource.resRef, KotOR.ResourceTypes['mdl']);
          buffer2 = await archive.getResourceBufferByResRef(resource.resRef, KotOR.ResourceTypes['mdx']);
          FileTypeManager.onOpenResource(
            new EditorFile({
              resref: resource.resRef,
              reskey: KotOR.ResourceTypes['mdl'],
              buffer: buffer,
              buffer2: buffer2
            })
          );
        }else {
          buffer = await archive.getResourceBufferByResRef(resource.resRef, resource.resType);
          FileTypeManager.onOpenResource(
            new EditorFile({resref: resource.resRef, reskey: resource.resType, buffer: buffer })
          );
        }
      }
    },
    {
      id: 'export-file',
      label: 'Export File',
      onClick: async () => {
        const exportBuffer = await archive.getResourceBufferByResRef(resource.resRef, resource.resType)
        const newFile = new EditorFile({resref: resource.resRef, reskey: resource.resType, buffer: exportBuffer });
        if(!newFile.buffer) return;
        try{
          if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
            const savePath = await dialog.showSaveDialog({
              title: 'Save File As',
              defaultPath: newFile.getFilename(),
            });
            if(!savePath || savePath.canceled || !savePath.filePath) return;
            await writeFileSafely(savePath.filePath, new Uint8Array(newFile.buffer));
          }else if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
            const newHandle = await window.showSaveFilePicker({
              suggestedName: newFile.getFilename()
            });
            const ws: FileSystemWritableFileStream = await newHandle.createWritable();
            await ws.write(new Uint8Array(newFile.buffer));
            await ws.close();
          }
        }catch(e: any){
          if(e?.name === 'AbortError') return;
          console.error(e);
          notifyError(`${newFile.getFilename()} was not exported: ${e?.message || e}`);
        }
      }
    }
  ];

  if(exportAllResourceTypes.includes(resource.resType)){
    exportItems.push(...[
      { id: 'separator-1', separator: true },
      {
        id: 'export-all-files',
        label: `${resource.resRef}: Export All Files`,
        onClick: () => whileExporting(async () => {
          const exportBufferArchive = await archive.getResourceBufferByResRef(resource.resRef, resource.resType);
          try {
            const erf = await openArchive(exportBufferArchive);
            if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
              const savePath = await dialog.showSaveDialog({
                title: 'Choose export directory',
                properties: ['openDirectory', 'createDirectory'],
              });
              if(!savePath || savePath.canceled || !savePath.filePath){
                console.error('save path invalid');
                return;
              }
              console.log('savePath', savePath.filePath);
              const resources = archiveEntries(erf);
              for(const key of resources){
                const exportBuffer = await erf.getResourceBufferByResRef(key.resRef, key.resType);
                const fileName = key.resRef+'.'+KotOR.ResourceTypes.getKeyByValue(key.resType);
                const dest = savePath.filePath + '/' + fileName;
                const exists = await ForgeFileSystem.pathExists(dest);
                if(!(await confirmExtractOverwrite(fileName, exists))){
                  continue;
                }
                await writeFileSafely(dest, exportBuffer);
              }
            }else if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
              if(!canPickFolders()) return;
              const directoryHandle = await window.showDirectoryPicker({
                mode: 'readwrite',
              });
              if(!directoryHandle){
                console.error('directory handle invalid');
                return;
              }
              const resources = archiveEntries(erf);
              for(const key of resources){
                const exportBuffer = await erf.getResourceBufferByResRef(key.resRef, key.resType);
                const fileName = key.resRef+'.'+KotOR.ResourceTypes.getKeyByValue(key.resType);
                let exists = false;
                try {
                  await directoryHandle.getFileHandle(fileName);
                  exists = true;
                } catch {
                  exists = false;
                }
                if(!(await confirmExtractOverwrite(fileName, exists))){
                  continue;
                }
                const fileHandle = await directoryHandle.getFileHandle(fileName, { create: true });
                if(!fileHandle){
                  console.error('file handle invalid');
                  continue;
                }
                const ws: FileSystemWritableFileStream = await fileHandle.createWritable();
                await ws.write(exportBuffer as any);
                await ws.close();
              }
            }
          }catch(e: any){
            if(e?.name === 'AbortError') return;
            console.error(e);
            notifyError(`${resource.resRef}: files were not exported. ${e?.message || e}`);
          }
        })
      }
    ]);
  }

  return exportItems;
};
