import React from "react";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import GrantAccessInfo, { GrantAccessInfoProps } from "@apps/common/components/grant-access/GrantAccessInfo";
import { NeedKotorCollapsibleSection } from "@apps/common/components/need-kotor/NeedKotorCollapsibleSection";

export interface GrantAccessModalContentProps extends GrantAccessInfoProps {
  gameKey?: GameEngineType;
  /** Shown between the explanation and the store links (status, help). */
  children?: React.ReactNode;
}

export const GrantAccessModalContent: React.FC<GrantAccessModalContentProps> = ({ gameKey, children, ...info }) => {
  return (
    <>
      <GrantAccessInfo {...info} />
      {children}
      <NeedKotorCollapsibleSection gameKey={gameKey} />
    </>
  );
};

export default GrantAccessModalContent;
