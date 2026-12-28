import { useEffect } from "react";
import type { ForgeMenuItem } from "@apps/forge/components/common/forgeMenuItem";
import type { TabState } from "@apps/forge/states/tabs/TabState";

/** An editor's own menus. They show in the main menu bar while the editor is the open one. */
export const EditorMenu = function(props: { tab: TabState; items: ForgeMenuItem[] }): null {
  const { tab, items } = props;
  const titles = items.map((item) => item.label).join("|");

  // The items are read again each time a menu opens.
  useEffect(() => {
    tab.editorMenu = items;
  });

  useEffect(() => {
    tab.processEventListener("onEditorMenuChanged", []);
    return () => {
      tab.editorMenu = [];
      tab.processEventListener("onEditorMenuChanged", []);
    };
  }, [tab, titles]);

  return null;
};
