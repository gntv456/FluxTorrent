"use client";

import { useEffect, useState } from "react";

export function AdvGear({ label, badge = 0 }: {
  label: string;
  badge?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const adv = document.getElementById("tsb-adv");
    if (!(adv instanceof HTMLDetailsElement)) return;
    const sync = () => setExpanded(adv.open);
    sync();
    adv.addEventListener("toggle", sync);
    return () => adv.removeEventListener("toggle", sync);
  }, []);
  return (
    <button
      type="button"
      className="tsb-adv-btn"
      aria-expanded={expanded}
      aria-controls="tsb-adv"
      onClick={() => {
        const adv = document.getElementById("tsb-adv");
        if (!(adv instanceof HTMLDetailsElement)) return;
        adv.open = !adv.open;
      }}
    >
      {label}
      {badge > 0 && <span className="tsb-adv-btn__badge num">{badge}</span>}
      <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
    </button>
  );
}
