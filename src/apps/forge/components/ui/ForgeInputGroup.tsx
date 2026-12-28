import React, { HTMLAttributes } from "react";

import { useRowNames } from "@apps/forge/helpers/useRowNames";

export interface ForgeInputGroupProps extends HTMLAttributes<HTMLDivElement> {}

export const ForgeInputGroupText = function ForgeInputGroupText({ className = "", ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={`forge-input-group__text ${className}`.trim()} {...rest} />;
};

export const ForgeInputGroup = Object.assign(
  function ForgeInputGroup({ className = "", ...rest }: ForgeInputGroupProps) {
    const ref = useRowNames(".forge-input-group__text");
    return <div ref={ref} className={`forge-input-group ${className}`.trim()} {...rest} />;
  },
  { Text: ForgeInputGroupText },
);
