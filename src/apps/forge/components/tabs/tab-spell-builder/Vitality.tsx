import React, { useEffect, useState } from "react";
import type * as KotOR from "@apps/forge/KotOR";

const LOOK_MS = 200;

const said = ({ name, amount }: { name: string; amount: number }): string =>
  (amount > 0 ? `${name} lost ${amount}` : `${name} got ${-amount} back`);

/** Who lost how much vitality to what the stage shows. */
export function Vitality({ stage }: { stage: KotOR.SpellStage }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const look = () => setText(stage.lost.filter(({ amount }) => amount).map(said).join(", "));
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [stage]);
  return text ? <p className="tab-spell-builder__vitality">{text}</p> : null;
}
