"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A native date field that saves once. Picking a day saves right away; typing
 * one saves on Enter or on leaving the field, because half a typed year
 * ("0002") is already a valid date to the browser.
 */
export function DateField({
  value,
  onCommit,
  className,
  ...rest
}: {
  /** "YYYY-MM-DD", or "" for none. */
  value: string;
  onCommit: (day: string) => void;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "type">) {
  const [draft, setDraft] = React.useState(value);
  const typing = React.useRef(false);
  const commit = (day: string) => {
    typing.current = false;
    if (day !== value) onCommit(day);
  };
  return (
    <input
      {...rest}
      type="date"
      value={draft}
      onPointerDown={() => {
        typing.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit(draft);
        } else if (e.key !== "Tab" && e.key !== "Escape") typing.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        if (!typing.current) commit(e.target.value);
      }}
      onBlur={() => typing.current && commit(draft)}
      className={cn(
        "rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-primary [color-scheme:light] dark:[color-scheme:dark]",
        className,
      )}
    />
  );
}
