import React from 'react';
import { ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import * as KotOR from "@apps/forge/KotOR";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { EditorFile } from "@apps/forge/EditorFile";
import { forgeArchivesSettings } from "@apps/forge/settings/forgeEditorsSettings";
import * as fs from "fs";
import { ForgeFileSystem } from "@apps/forge/ForgeFileSystem";

declare const dialog: any;

const exportAllResourceTypes = [KotOR.ResourceTypes['erf'], KotOR.ResourceTypes['mod'], KotOR.ResourceTypes['sav'], KotOR.ResourceTypes['rim']];

function confirmExtractOverwrite(fileName: string, exists: boolean): boolean {
  if (!exists || !forgeArchivesSettings.get().confirmExtractOverwrite) {
    return true;
  }
  return window.confirm(`${fileName} already exists. Overwrite?`);
}

export interface ERFContextMenuProps {
  archive: KotOR.ERFObject;
  resource: KotOR.IERFKeyEntry;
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
            await fs.promises.writeFile(savePath.filePath, new Uint8Array(newFile.buffer));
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
          window.alert(`${newFile.getFilename()} was not exported: ${e?.message || e}`);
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
        onClick: async () => {
          const exportBufferArchive = await archive.getResourceBufferByResRef(resource.resRef, resource.resType);
          if(resource.resType == KotOR.ResourceTypes['erf'] || resource.resType == KotOR.ResourceTypes['mod'] || resource.resType == KotOR.ResourceTypes['sav']){
            const erf = resource.resType == KotOR.ResourceTypes['rim'] ? new KotOR.RIMObject(exportBufferArchive) : new KotOR.ERFObject(exportBufferArchive);
            await erf.load();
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
              const resources = (erf as any).keyList ? (erf as any).keyList : (erf as any).resources;
              for(const key of resources){
                const exportBuffer = await erf.getResourceBufferByResRef(key.resRef, key.resType);
                const fileName = key.resRef+'.'+KotOR.ResourceTypes.getKeyByValue(key.resType);
                const dest = savePath.filePath + '/' + fileName;
                const exists = await ForgeFileSystem.pathExists(dest);
                if(!confirmExtractOverwrite(fileName, exists)){
                  continue;
                }
                fs.writeFile(dest, exportBuffer, () => {
                  console.log('exported file', fileName);
                });
              }
            }else if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
              const directoryHandle = await window.showDirectoryPicker({
                mode: 'readwrite',
              });
              if(!directoryHandle){
                console.error('directory handle invalid');
                return;
              }
              const resources = (erf as any).keyList ? (erf as any).keyList : (erf as any).resources;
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
                if(!confirmExtractOverwrite(fileName, exists)){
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
          }
        }
      }
    ]);
  }

  return exportItems;
};
