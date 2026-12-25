"use client";

import * as React from "react";
import { useToast } from "./toast";

/** Copy text; `copied` is true for a moment after. Without a clipboard, the text is shown to copy by hand. */
export function useCopy() {
  const { toast } = useToast();
  const [copied, setCopied] = React.useState(false);
  const copy = React.useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      } catch {
        toast({ title: "Couldn't copy it for you", description: text, variant: "info", duration: 15_000 });
      }
    },
    [toast],
  );
  return { copied, copy };
}
