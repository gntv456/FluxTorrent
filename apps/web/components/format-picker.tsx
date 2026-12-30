"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A disclosure inside an editor. Escape dismisses only this layer. */
export function FormatPicker({
  title, label, children, className, triggerClass, name,
}: {
  title: string;
  label: ReactNode;
  children: ReactNode;
  className?: string;
  triggerClass: string;
  name?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const el = ref.current;
      if (el?.open && !el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <details
      ref={ref}
      name={name}
      className={className}
      onKeyDown={e => {
        if (e.key !== "Escape" || !e.currentTarget.open) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.open = false;
        e.currentTarget.querySelector("summary")?.focus();
      }}
      onClick={e => {
        if ((e.target as Element).closest("button")) {
          e.currentTarget.open = false;
        }
      }}
    >
      <summary className={triggerClass} title={title} aria-label={title}>
        {label}
      </summary>
      {children}
    </details>
  );
}
