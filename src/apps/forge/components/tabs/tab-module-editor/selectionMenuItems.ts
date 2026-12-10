import type { ContextMenuItem } from "@apps/forge/components/common/ContextMenu";
import type { TabModuleEditorState } from "@apps/forge/states/tabs/TabModuleEditorState";
import { ForgeWaypoint } from "@apps/forge/module-editor/ForgeWaypoint";
import { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";

/**
 * The actions for the current selection, shared by the viewport and scene tree
 * right-click menus. Empty when nothing is selected.
 */
export function selectionMenuItems(tab: TabModuleEditorState): ContextMenuItem[] {
  const primary = tab.selectedGameObject;
  if(!primary){
    return [];
  }
  const count = Math.max(tab.selectedGameObjects.length, 1);
  const items: ContextMenuItem[] = [
    { id: 'focus-selection', label: 'Focus', shortcut: 'F', onClick: () => { tab.focusSelection(); } },
    {
      id: 'duplicate-selection',
      label: count > 1 ? `Duplicate ${count} Objects` : 'Duplicate',
      shortcut: 'Ctrl+D',
      disabled: !tab.canDuplicateSelection(),
      onClick: () => { tab.duplicateSelectedGameObjects(); },
    },
    { id: 'drop-to-floor', label: 'Drop to Floor', shortcut: 'End', onClick: () => { tab.dropSelectionToFloor(); } },
  ];
  if(!(primary instanceof ForgeRoom) || tab.selectedGameObjects.some((object) => !(object instanceof ForgeRoom))){
    items.push(
      { id: 'rotate-left', label: 'Rotate Left 90°', shortcut: 'Shift+[', onClick: () => { tab.rotateSelectionBy(90); } },
      { id: 'rotate-right', label: 'Rotate Right 90°', shortcut: 'Shift+]', onClick: () => { tab.rotateSelectionBy(-90); } },
    );
  }else{
    // Rooms turn a quarter at a time, written into their own model and walkmesh.
    const rooms = count > 1 ? 'Rooms' : 'Room';
    items.push(
      { id: 'turn-room-left', label: `Turn ${rooms} Left 90°`, shortcut: 'Shift+[', onClick: () => { void tab.turnSelectedRooms(1); } },
      { id: 'turn-room-right', label: `Turn ${rooms} Right 90°`, shortcut: 'Shift+]', onClick: () => { void tab.turnSelectedRooms(-1); } },
    );
  }
  const selected = tab.selectedGameObjects.length ? tab.selectedGameObjects.slice() : [primary];
  const allLocked = selected.every((object) => tab.isObjectLocked(object));
  items.push(
    { id: 'hide-selection', label: count > 1 ? `Hide ${count} Objects` : 'Hide', shortcut: 'H', onClick: () => { tab.hideSelection(); } },
    {
      id: 'lock-selection',
      label: allLocked ? 'Unlock' : 'Lock',
      onClick: () => { tab.setObjectsLocked(selected, !allLocked); },
    },
  );
  items.push(
    { id: 'copy-selection', label: 'Copy', shortcut: 'Ctrl+C', onClick: () => { tab.copySelection(); } },
    { id: 'cut-selection', label: 'Cut', shortcut: 'Ctrl+X', onClick: () => { void tab.cutSelection(); } },
    {
      id: 'delete-selection',
      label: count > 1 ? `Delete ${count} Objects` : 'Delete',
      shortcut: 'Del',
      onClick: () => { void tab.deleteSelectedGameObject(); },
    },
  );
  if(tab.blueprintExtOf(primary) && String(primary.templateResRef || '').trim()){
    // Clone makes a blueprint of their own for the selected objects made from the same one.
    const sharing = selected.filter((object) => object.templateResRef === primary.templateResRef && tab.blueprintExtOf(object) === tab.blueprintExtOf(primary)).length;
    items.push(
      { id: 'blueprint-separator', separator: true },
      { id: 'edit-blueprint', label: 'Edit Blueprint', onClick: () => { void tab.editBlueprintOf(primary); } },
      {
        id: 'clone-blueprint',
        label: sharing > 1 ? `Clone Blueprint for ${sharing} Objects…` : 'Clone Blueprint…',
        onClick: () => { void tab.cloneBlueprintOf(primary); },
      },
      {
        id: 'duplicate-new-blueprint',
        label: sharing > 1 ? `Duplicate ${sharing} as New Blueprint…` : 'Duplicate as New Blueprint…',
        onClick: () => { void tab.duplicateWithNewBlueprint(primary); },
      },
    );
    // Swap the blueprint of every selected object of the primary's type.
    const ext = tab.blueprintExtOf(primary);
    const sameType = selected.filter((object) => tab.blueprintExtOf(object) === ext);
    items.push({
      id: 'replace-blueprint',
      label: sameType.length > 1 ? `Replace Blueprint of ${sameType.length} Objects…` : 'Replace Blueprint…',
      onClick: () => { tab.pickReplacementBlueprint(sameType); },
    });
    if(ext){
      const users = tab.objectsUsingBlueprint(primary.templateResRef, ext).length;
      if(users > 1){
        items.push({
          id: 'select-blueprint-users',
          label: `Select All ${users} Using ${primary.templateResRef}`,
          onClick: () => { tab.selectBlueprintUsers(primary.templateResRef, ext); },
        });
      }
    }
  }
  if(count === 1){
    items.push(
      { id: 'selection-separator', separator: true },
      {
        id: 'set-entry-from-selection',
        label: 'Set Module Entry Here',
        onClick: () => {
          tab.setEntryFromSelection();
          tab.updateFile({ label: `Set Module Entry to ${tab.selectionHistoryName()}` });
        },
      },
    );
    if(primary instanceof ForgeWaypoint){
      items.push(
        { id: 'clone-waypoint-at-entry', label: 'Clone Waypoint At Entry', onClick: () => { tab.placeWaypointAtEntry(); } },
        { id: 'pin-preview-warp', label: 'Pin As Preview Warp', onClick: () => { tab.setPreviewWarpFromSelection(); } },
      );
    }
  }
  return items;
}

/** Paste and Select All, for the viewport menu. */
export function editMenuItems(tab: TabModuleEditorState): ContextMenuItem[] {
  return [
    { id: 'paste', label: 'Paste', shortcut: 'Ctrl+V', disabled: !tab.canPaste(), onClick: () => { tab.pasteClipboard(); } },
    { id: 'select-all', label: 'Select All', shortcut: 'Ctrl+A', onClick: () => { tab.selectAllObjects(); } },
    {
      id: 'reveal-all',
      label: tab.hiddenObjects.size ? `Show ${tab.hiddenObjects.size} Hidden` : 'Show Hidden',
      shortcut: 'Alt+H',
      disabled: !tab.hiddenObjects.size,
      onClick: () => { tab.revealAllObjects(); },
    },
    {
      id: 'unlock-all',
      label: tab.lockedObjects.size ? `Unlock ${tab.lockedObjects.size} Locked` : 'Unlock All',
      disabled: !tab.lockedObjects.size,
      onClick: () => { tab.unlockAllObjects(); },
    },
  ];
}
