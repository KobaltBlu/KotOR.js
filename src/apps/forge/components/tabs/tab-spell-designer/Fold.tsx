import React, { useState } from "react";

/** Which sections were opened or closed, so that they are the same for the next part. */
const folded = new Map<string, boolean>();

/** A section that can be closed, under its name. */
export function Fold({ name, isOpen: isOpenAtFirst = true, children }: { name: string; isOpen?: boolean; children: React.ReactNode }) {
  const [isOpen, setOpen] = useState(folded.get(name) ?? isOpenAtFirst);
  return (
    <details
      className="part-fold" open={isOpen}
      onToggle={(e) => {
        folded.set(name, e.currentTarget.open);
        setOpen(e.currentTarget.open);
      }}
    >
      <summary>{name}</summary>
      {isOpen && children}
    </details>
  );
}
