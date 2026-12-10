import type React from "react";
import { TabState } from "@apps/forge/states/tabs";

export interface BaseTabProps {
  tab: TabState;
  northContent?: React.JSX.Element;
  southContent?: React.JSX.Element;
  eastContent?: React.JSX.Element;
  westContent?: React.JSX.Element;
}