import React from "react";
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";
import { useFieldLabel } from "@apps/forge/helpers/useFieldLabel";

export const FormField = ({ label, info, children, className = '' }: {
  label: string;
  info?: string;
  children: React.ReactNode;
  className?: string;
}) => {
  const { labelRef, fieldRef, labelId } = useFieldLabel();
  const text = <label ref={labelRef} id={labelId}>{label}</label>;

  return (
    <tr className={`forge-property-row ${info ? '' : 'is-plain'} ${className}`.trim()}>
      <td>
        {info ? <InfoBubble content={info} position="right">{text}</InfoBubble> : text}
      </td>
      <td>
        <div ref={fieldRef} role="group" aria-labelledby={labelId} aria-description={info || undefined} style={{ display: 'contents' }}>
          {children}
        </div>
      </td>
    </tr>
  );
};
