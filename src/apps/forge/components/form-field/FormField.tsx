import React, { useEffect, useId, useRef } from "react";
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";

export const FormField = ({ label, info, children, className = '' }: {
  label: string;
  info: string;
  children: React.ReactNode;
  className?: string;
}) => {
  const id = useId();
  const labelRef = useRef<HTMLLabelElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  // The control comes from the caller, so it is tied to the label once it is there.
  useEffect(() => {
    const control = fieldRef.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
    if (!control || !labelRef.current) return;
    if (!control.id) control.id = `${id}-control`;
    labelRef.current.htmlFor = control.id;
  });

  return (
    <tr className={`forge-property-row ${className}`.trim()}>
      <td>
        <InfoBubble content={info} position="right">
          <label ref={labelRef} id={`${id}-label`}>{label}</label>
        </InfoBubble>
      </td>
      <td>
        <div ref={fieldRef} role="group" aria-labelledby={`${id}-label`} aria-description={info || undefined} style={{ display: 'contents' }}>
          {children}
        </div>
      </td>
    </tr>
  );
};
