import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { TabResourceExplorer } from "@apps/forge/components/tabs/tab-resource-explorer/TabResourceExplorer";
import * as path from "path";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import * as KotOR from "@apps/forge/KotOR";
import { EditorFile } from "@apps/forge/EditorFile";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { FileBrowserNode } from "@apps/forge/FileBrowserNode";
import { groupGameSaveFolderFiles, isSaveGameSavFileName } from "@apps/forge/savegame/saveGamePaths";

export class TabResourceExplorerState extends TabState {

  static Resources: FileBrowserNode[] = [];
  static readonly ARCHIVE_RESOURCE_TYPES = new Set(['sav', 'mod', 'erf', 'hak']);
  resourceNodes: FileBrowserNode[] = [];
  tabName: string = `Game`;

  onReload?: Function;

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.isClosable = false;

    this.setContentView(
      <TabResourceExplorer tab={this} nodes={TabResourceExplorerState.Resources}></TabResourceExplorer>
    );

  }

  reload(){
    if(typeof this.onReload === 'function'){
      this.onReload();
    }
  }

  getBifSounds(){
    const folderNode = TabResourceExplorerState.Resources.find( (node: FileBrowserNode) => node.name.toLocaleLowerCase() == 'bifs' );
    if(!folderNode){
      return [];
    }
    const soundNodes = folderNode.nodes.find( (node: FileBrowserNode) => node.type == 'group' && node.name.toLocaleLowerCase() === 'sounds' );
    if(!soundNodes){
      return [];
    }
    return soundNodes.nodes.filter( (node: FileBrowserNode) => node.type == 'resource' && node.name.toLocaleLowerCase().endsWith('.wav') );
  }

  getStreamSounds(){
    const folderNode = TabResourceExplorerState.Resources.find( (node: FileBrowserNode) => node.name.toLocaleLowerCase() == 'streamsounds' );
    if(!folderNode){
      return [];
    }
    return folderNode.nodes.filter( (node: FileBrowserNode) => node.type == 'resource' && node.name.toLocaleLowerCase().endsWith('.wav') );
  }

  static async GenerateResourceList( state: TabResourceExplorerState ){
    TabResourceExplorerState.Resources.length = 0;

    // The groups don't depend on each other, so build them all at once.
    const timed = <T,>(label: string, load: () => Promise<T>): Promise<T> =>
      load().then((result) => {
        KotOR.BootTimeline.mark(`explorer: ${label}`);
        return result;
      });
    ForgeState.loaderMessage('Loading resources...');
    const [
      bifs, rims, modules, lips, textures, talkTables,
      waves, sounds, music, voice, override, saves,
    ] = await Promise.all([
      timed('bifs', () => TabResourceExplorerState.LoadBifs()),
      timed('rims', () => TabResourceExplorerState.LoadRims()),
      timed('modules', () => TabResourceExplorerState.LoadModules()),
      timed('lips', () => TabResourceExplorerState.LoadLips()),
      timed('textures', () => TabResourceExplorerState.LoadTextures()),
      timed('talk tables', () => TabResourceExplorerState.LoadTalkTables()),
      timed('streamwaves', () => TabResourceExplorerState.LoadFolderForFileBrowser('StreamWaves')),   //KOTOR
      timed('streamsounds', () => TabResourceExplorerState.LoadFolderForFileBrowser('StreamSounds')), //KOTOR & TSL
      timed('streammusic', () => TabResourceExplorerState.LoadFolderForFileBrowser('StreamMusic')),   //KOTOR & TSL
      timed('streamvoice', () => TabResourceExplorerState.LoadFolderForFileBrowser('StreamVoice')),   //TSL
      timed('override', () => TabResourceExplorerState.LoadFolderForFileBrowser('Override')),         //KOTOR & TSL
      timed('saves', () => TabResourceExplorerState.LoadSaves()),                                     //KOTOR & TSL
    ]);

    TabResourceExplorerState.Resources.push( 
      ...talkTables,
      ...[
        bifs, rims, modules, lips, textures, waves, sounds, music, voice, override
        , saves
      ].filter((node: FileBrowserNode) => (node instanceof FileBrowserNode && (node.nodes.length || node.hasPendingChildren))),
    );
    state.reload();
    ForgeState.loaderHide();
    return TabResourceExplorerState.Resources;
  }

  static async LoadTalkTables(): Promise<FileBrowserNode[]> {
    try {
      if (await KotOR.GameFileSystem.exists('dialog.tlk')) {
        return [
          new FileBrowserNode({
            name: 'dialog.tlk',
            type: 'resource',
            data: { path: EditorFile.referenceURIForGameRelative('dialog.tlk') },
          }),
        ];
      }
    } catch {
      // dialog.tlk is optional if the game folder is incomplete.
    }
    return [];
  }

  /**
   * A group whose children are built the first time it is expanded, searched
   * or exported. build fills the given holder node.
   */
  static LazyGroup(
    name: string,
    build: (holder: FileBrowserNode) => Promise<void> | void,
    options: { collapseSingleGroup?: boolean, sort?: boolean, data?: any } = {}
  ): FileBrowserNode {
    return new FileBrowserNode({
      name,
      type: 'group',
      nodes: [],
      canOrphan: false,
      data: options.data || {},
      childLoader: async () => {
        const holder = new FileBrowserNode({ name, type: 'group', nodes: [] });
        await build(holder);
        if(options.collapseSingleGroup && holder.nodes.length == 1 && holder.nodes[0].type == 'group'){
          holder.nodes = holder.nodes[0].nodes;
        }
        if(options.sort){
          holder.sort();
        }
        return holder.nodes;
      },
    });
  }

  /** Add an archive's resources to holder, one sub-group per resource type. */
  static AddArchiveResourcesByType(
    holder: FileBrowserNode,
    archiveKind: 'bif' | 'rim' | 'erf',
    archivePath: string,
    files: { resRef: string, resType: number }[],
  ){
    const subTypes: {[key: string]: FileBrowserNode} = {};
    for (let i = 0; i < files.length; i++) {
      const resource = files[i];
      const ext = KotOR.ResourceTypes.getKeyByValue(resource.resType) as string;
      if (subTypes[resource.resType] == undefined) {
        subTypes[resource.resType] = new FileBrowserNode({
          name: ext,
          type: 'group',
          canOrphan: true,
        });
        holder.addChildNode(subTypes[resource.resType]);
      }
      subTypes[resource.resType].addChildNode(new FileBrowserNode({
        name: `${resource.resRef}.${ext}`,
        type: 'resource',
        data: {
          path: EditorFile.referenceURIForArchiveResource(archiveKind, archivePath, resource.resRef, ext),
        },
      }));
    }
  }

  static SortArchivesByFilename<T extends KotOR.ERFObject|KotOR.RIMObject>(archives: T[]): T[] {
    return archives.sort((a, b) => {
      const nameA = a.resource_path.split(path.sep).pop() || '';
      const nameB = b.resource_path.split(path.sep).pop() || '';
      if (nameA < nameB) { return -1; }
      if (nameA > nameB) { return 1; }
      return 0;
    });
  }

  static async LoadBifs(): Promise<FileBrowserNode> {
    const bifList: FileBrowserNode = new FileBrowserNode({
      name: 'BIFs',
      type: 'group',
      nodes: [],
      canOrphan: false,
    });

    KotOR.BIFManager.bifs.forEach( (bif: KotOR.BIFObject) => {
      const name = bif.file.split(path.sep).pop()?.split('.')[0] as string;
      bifList.addChildNode(TabResourceExplorerState.LazyGroup(name, (holder) => {
        TabResourceExplorerState.AddArchiveResourcesByType(
          holder, 'bif', bif.file,
          bif.resources.map((resource) => ({
            resRef: KotOR.KEYManager.Key.getFileLabel(resource.Id),
            resType: resource.resType,
          })),
        );
      }, { collapseSingleGroup: true, sort: true }));
    });

    bifList.sort();
    return bifList;
  }

  static async LoadRims(): Promise<FileBrowserNode> {
    const rimList: FileBrowserNode = new FileBrowserNode({
      name: 'RIMs',
      type: 'group',
      nodes: [],
      canOrphan: false,
    });

    KotOR.RIMManager.RIMs.forEach( (rim: KotOR.RIMObject) => {
      if(rim.group != "RIMs") return;
      const name = rim.resource_path.split(path.sep).pop()?.split('.')[0] as string;
      rimList.addChildNode(TabResourceExplorerState.LazyGroup(name, (holder) => {
        TabResourceExplorerState.AddArchiveResourcesByType(holder, 'rim', rim.resource_path, rim.resources);
      }, { collapseSingleGroup: true, sort: true }));
    });

    rimList.sort();
    return rimList;
  }

  /** Modules and LIPs: the RIMs and ERFs opened at startup in the given group. */
  static LoadArchiveGroup(title: string, group: string): FileBrowserNode {
    let archives: (KotOR.RIMObject|KotOR.ERFObject)[] = [];
    KotOR.RIMManager.RIMs.forEach( (rim: KotOR.RIMObject) => {
      if(rim.group == group){
        archives.push(rim);
      }
    });
    KotOR.ERFManager.ERFs.forEach( (erf: KotOR.ERFObject) => {
      if(erf.group == group){
        archives.push(erf);
      }
    });
    archives = TabResourceExplorerState.SortArchivesByFilename(archives);

    const list: FileBrowserNode = new FileBrowserNode({
      name: title,
      type: 'group',
      nodes: [],
      canOrphan: false,
    });

    for(const archive of archives){
      const name = archive.resource_path.split(path.sep).pop() as string;
      list.addChildNode(TabResourceExplorerState.LazyGroup(name, (holder) => {
        const files = ((archive as any)?.keyList ? (archive as any).keyList : archive.resources as any);
        TabResourceExplorerState.AddArchiveResourcesByType(
          holder,
          archive instanceof KotOR.RIMObject ? 'rim' : 'erf',
          archive.resource_path,
          files,
        );
      }, { collapseSingleGroup: true, sort: true }));
    }

    list.sort();
    return list;
  }

  static async LoadModules(): Promise<FileBrowserNode> {
    return TabResourceExplorerState.LoadArchiveGroup('Modules', 'Module');
  }

  static async LoadLips(): Promise<FileBrowserNode> {
    return TabResourceExplorerState.LoadArchiveGroup('LIPs', 'Lips');
  }

  static async LoadTextures(): Promise<FileBrowserNode> {
    const erfList: FileBrowserNode = new FileBrowserNode({
      name: 'Texture Packs',
      type: 'group',
      nodes: [],
      canOrphan: false,
    });

    KotOR.ERFManager.ERFs.forEach( (erf: KotOR.ERFObject) => {
      if(erf.group != "Textures") return;
      const name = erf.resource_path.split(path.sep).pop() as string;
      erfList.addChildNode(TabResourceExplorerState.LazyGroup(name, (holder) => {
        // Texture packs are grouped by first letter rather than by type.
        const subTypes: {[key: string]: FileBrowserNode} = {};
        const files = erf.keyList;
        for (let i = 0; i < files.length; i++) {
          const resource = files[i];
          const resref = resource.resRef;
          const letter = resref[0].toLowerCase();
          if (subTypes[letter] == undefined) {
            subTypes[letter] = new FileBrowserNode({
              name: letter.toUpperCase(),
              type: 'group',
              nodes: [],
            });
            holder.addChildNode(subTypes[letter]);
          }
          subTypes[letter].addChildNode(new FileBrowserNode({
            name: `${resref}.${KotOR.ResourceTypes.getKeyByValue(resource.resType)}`,
            type: 'resource',
            data: {
              path: EditorFile.referenceURIForArchiveResource(
                'erf',
                erf.resource_path,
                resref,
                KotOR.ResourceTypes.getKeyByValue(resource.resType) as string,
              ),
            },
          }));
        }
      }, { sort: true }));
    });

    erfList.sort();
    return erfList;
  }

  static IsMissingDirectoryError(err: any): boolean {
    const errMsg = String(err?.message || err || '').toLowerCase();
    return errMsg.includes('failed to resolve directory inside game folder') ||
      errMsg.includes('failed to resolve file path directory handle');
  }

  /**
   * A loose game folder (stream audio, Override). Its listing is read when the
   * group is first expanded; stream folders reuse the walk made to index audio.
   */
  static async LoadFolderForFileBrowser(folder_name = ''): Promise<FileBrowserNode> {
    let exists = false;
    try{
      exists = await KotOR.GameFileSystem.exists(folder_name);
    }catch(err){
      if(!TabResourceExplorerState.IsMissingDirectoryError(err)) console.error(err);
    }
    if(!exists){
      // Optional folders (e.g. StreamVoice on K1) may not exist in some installs.
      return new FileBrowserNode({ name: folder_name, type: 'group', nodes: [] });
    }

    const folder = TabResourceExplorerState.LazyGroup(folder_name, async (holder) => {
      let files: string[] = [];
      try{
        files = await KotOR.GameFolderLoader.takeListing(folder_name);
      }catch(err){
        if(!TabResourceExplorerState.IsMissingDirectoryError(err)) console.error(err);
        return;
      }
      TabResourceExplorerState.AddFolderListing(holder, files);
    });
    folder.canOrphan = true;
    return folder;
  }

  /** List the Override folder again, after files were copied into it. */
  static async RefreshOverride(): Promise<void> {
    let files: string[] = [];
    try{
      files = await KotOR.GameFileSystem.readdir('Override', { recursive: true });
    }catch(err){
      if(!TabResourceExplorerState.IsMissingDirectoryError(err)) console.error(err);
      return;
    }
    const folder = new FileBrowserNode({ name: 'Override', type: 'group', nodes: [] });
    TabResourceExplorerState.AddFolderListing(folder, files);
    const resources = TabResourceExplorerState.Resources;
    const at = resources.findIndex((node) => node.name === 'Override');
    if(at >= 0){
      folder.open = resources[at].open;
      resources[at] = folder;
    }else{
      resources.push(folder);
    }
    ForgeState.resourceExplorerTab?.reload();
  }

  /** Build a folder tree from a recursive listing whose paths start with the folder name. */
  static AddFolderListing(folder: FileBrowserNode, files: string[]){
    (folder.nodes as any)._indexes = {};

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const parts = file.split(path.sep);
      parts.shift();

      const newfile = parts.pop() || '';
      let targetFolder = folder;

      for (let j = 0; j < parts.length; j++) {
        if (typeof (targetFolder.nodes as any)._indexes[parts[j]] === 'undefined') {
          //Push the new folder and get the index
          const index = targetFolder.addChildNode( new FileBrowserNode({
            name: parts[j].trim(),
            type: 'group',
            nodes: [],
          })) - 1;
          (targetFolder.nodes as any)._indexes[parts[j]] = index;
          targetFolder = targetFolder.nodes[index];
          (targetFolder.nodes as any)._indexes = {};
        } else {
          const index = (targetFolder.nodes as any)._indexes[parts[j]];
          targetFolder = targetFolder.nodes[index];
        }
      }

      targetFolder.addChildNode(
        new FileBrowserNode({
          name: newfile.trim(),
          type: 'resource',
          data: { path: EditorFile.referenceURIForGameRelative(files[i]) },
          nodes: [],
        })
      );
    }

    folder.nodes.sort((a: any, b: any) => {
      const compareType = a.type == 'group' && b.type != 'group' ? -1 : 1;
      const compareName = a.name.localeCompare(b.name);
      return compareType || compareName;
    });
  }

  /**
   * The Saves folder: save folders are listed when the group is first expanded,
   * and each SAVEGAME.sav is opened only when it is expanded.
   */
  static async LoadSaves(): Promise<FileBrowserNode> {
    let exists = false;
    try{
      exists = await KotOR.GameFileSystem.exists('Saves');
    }catch(err){
      if(!TabResourceExplorerState.IsMissingDirectoryError(err)) console.error(err);
    }
    if(!exists){
      return new FileBrowserNode({ name: 'Saves', type: 'group', nodes: [], canOrphan: false });
    }

    return TabResourceExplorerState.LazyGroup('Saves', async (savesRoot) => {
      try {
        const files = await KotOR.GameFileSystem.readdir('Saves', { recursive: true });
        const groups = groupGameSaveFolderFiles(Array.isArray(files) ? files : []);

        const saveNames = await Promise.all(groups.map(async (group) => {
          const nfo = group.files.find((entry) => entry.fileName.toLowerCase() === 'savenfo.res');
          if (!nfo) return '';
          try {
            const gff = new KotOR.GFFObject(await KotOR.GameFileSystem.readFile(nfo.relPath));
            return String(gff.RootNode?.getFieldByLabel('SAVEGAMENAME')?.getValue() || '');
          } catch {
            return '';
          }
        }));

        for (const [index, group] of groups.entries()) {
          const archive = group.files.find((entry) => isSaveGameSavFileName(entry.fileName));
          const saveName = saveNames[index];
          const saveFolderNode = new FileBrowserNode({
            name: saveName ? `${group.folderName} (${saveName})` : group.folderName,
            type: 'group',
            data: archive ? { path: EditorFile.referenceURIForGameRelative(archive.relPath), saveGameFolder: true } : {},
            nodes: [],
            canOrphan: false,
          });

          for (const entry of group.files) {
            const fileName = entry.fileName.split('/').pop() || 'SAVEGAME.sav';
            if (isSaveGameSavFileName(entry.fileName)) {
              saveFolderNode.addChildNode(TabResourceExplorerState.LazyGroup(fileName, async (holder) => {
                try {
                  const erf = new KotOR.ERFObject(entry.relPath);
                  await erf.load();
                  const archiveNode = await TabResourceExplorerState.BuildArchiveBrowserNode(
                    erf, fileName, entry.relPath, undefined
                  );
                  for(const child of archiveNode.nodes){
                    holder.addChildNode(child);
                  }
                } catch (e) {
                  console.error('LoadSaves: failed to load save archive', entry.relPath, e);
                }
              }, {
                data: {
                  path: EditorFile.referenceURIForGameRelative(entry.relPath),
                  saveGameFolder: true,
                },
              }));
              continue;
            }

            saveFolderNode.addChildNode(new FileBrowserNode({
              name: entry.fileName,
              type: 'resource',
              data: { path: EditorFile.referenceURIForGameRelative(entry.relPath) },
              nodes: [],
            }));
          }

          if (saveFolderNode.nodes.length) {
            saveFolderNode.sort();
            savesRoot.addChildNode(saveFolderNode);
          }
        }

        savesRoot.sort();
      } catch (e) {
        console.error('LoadSaves: failed to enumerate saves', e);
      }
    });
  }

  static async BuildArchiveBrowserNode(
    archive: KotOR.ERFObject,
    archiveName: string,
    archivePath?: string,
    archiveBuffer?: Uint8Array
  ): Promise<FileBrowserNode> {
    const archiveNode: FileBrowserNode = new FileBrowserNode({
      name: archiveName,
      type: 'group',
      nodes: [],
      canOrphan: false,
    });

    const subTypes: { [key: string]: FileBrowserNode } = {};
    const resources = (archive as any)?.keyList || [];

    for (let i = 0; i < resources.length; i++) {
      const resource = resources[i];
      const restype = KotOR.ResourceTypes.getKeyByValue(resource.resType);
      if (!restype) {
        continue;
      }

      if (!subTypes[resource.resType]) {
        subTypes[resource.resType] = new FileBrowserNode({
          name: restype,
          type: 'group',
          canOrphan: true,
        });
        archiveNode.addChildNode(subTypes[resource.resType]);
      }

      const isNestedArchiveType = TabResourceExplorerState.ARCHIVE_RESOURCE_TYPES.has(restype.toLowerCase());
      if (isNestedArchiveType) {
        subTypes[resource.resType].addChildNode(new FileBrowserNode({
          name: `${resource.resRef}.${restype}`,
          type: 'group',
          data: {
            lazyArchive: {
              resRef: resource.resRef,
              resType: resource.resType,
              parentArchivePath: archivePath,
              parentArchiveBuffer: archiveBuffer,
            },
            lazyLoaded: false,
          },
          nodes: [],
        }));
        continue;
      }

      subTypes[resource.resType].addChildNode(new FileBrowserNode({
        name: `${resource.resRef}.${restype}`,
        type: 'resource',
        data: {
          path: archivePath
            ? EditorFile.referenceURIForArchiveResource('erf', archivePath, resource.resRef, restype)
            : undefined,
        },
      }));
    }

    return archiveNode;
  }

  static async ExpandLazyArchiveNode(node: FileBrowserNode): Promise<void> {
    const lazyMeta = node.data?.lazyArchive;
    if (!lazyMeta || node.data?.lazyLoaded) {
      return;
    }

    try {
      let parentArchive: KotOR.ERFObject | undefined;
      if (lazyMeta.parentArchivePath) {
        parentArchive = new KotOR.ERFObject(lazyMeta.parentArchivePath);
        await parentArchive.load();
      } else if (lazyMeta.parentArchiveBuffer instanceof Uint8Array) {
        parentArchive = new KotOR.ERFObject(lazyMeta.parentArchiveBuffer);
        await parentArchive.load();
      }

      if (!(parentArchive instanceof KotOR.ERFObject)) {
        node.data.lazyLoaded = true;
        return;
      }

      const nestedBuffer = await parentArchive.getResourceBufferByResRef(lazyMeta.resRef, lazyMeta.resType);
      if (!nestedBuffer?.length) {
        node.data.lazyLoaded = true;
        return;
      }

      const nestedArchive = new KotOR.ERFObject(nestedBuffer);
      await nestedArchive.load();
      const expandedNode = await TabResourceExplorerState.BuildArchiveBrowserNode(
        nestedArchive,
        node.name,
        undefined,
        nestedBuffer
      );

      node.nodes = [];
      for(const child of expandedNode.nodes){
        node.addChildNode(child);
      }
      node.data.lazyLoaded = true;
    } catch (e) {
      console.warn('ExpandLazyArchiveNode: failed to expand nested archive', node.name, e);
      node.data.lazyLoaded = true;
    }
  }

}
