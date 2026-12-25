"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLayer, useMounted } from "./layer";

/** Buttons pinned to the bottom edge of a scrolling dialog: sticky insets count from the padding box, so the offsets cover the dialog's own bottom padding. */
export function ModalFooter({ children }: { children: React.ReactNode }) {
  return <div className="sticky -bottom-[var(--sheet-pb)] -mx-5 -mb-[var(--sheet-pb)] mt-4 border-t border-border bg-surface px-5 pt-3 pb-[var(--sheet-pb)]">{children}</div>;
}

export function Modal({
  open,
  onClose,
  children,
  title,
  label,
  description,
  size = "md",
  className,
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: React.ReactNode;
  /** Accessible name for a dialog that draws its own heading (no `title`). */
  label?: string;
  description?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  hideClose?: boolean;
}) {
  const mounted = useMounted();
  const panelRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const descriptionId = React.useId();
  useLayer(panelRef, open && mounted, onClose);

  React.useEffect(() => {
    if (!open) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [open]);

  // iOS doesn't shrink the page for the on-screen keyboard: a bottom sheet would
  // sit behind it. Follow the visual viewport instead, so the sheet (and the
  // field being typed into) rides on top of the keyboard.
  const [viewport, setViewport] = React.useState<{ top: number; height: number } | null>(null);
  React.useEffect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return;
    const sync = () => {
      // Pinch zoom shrinks the visual viewport too, but nothing covers the sheet.
      if (vv.scale > 1.01) return;
      const covered = window.innerHeight - vv.height > 1 || vv.offsetTop > 0;
      setViewport(covered ? { top: vv.offsetTop, height: vv.height } : null);
    };
    const raf = requestAnimationFrame(sync);
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      setViewport(null);
    };
  }, [open]);

  if (!mounted || !open) return null;

  const widths = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex touch-pinch-zoom items-end justify-center overflow-hidden sm:items-center sm:p-4"
      style={viewport ? { top: viewport.top, height: viewport.height, bottom: "auto" } : undefined}
    >
      <div
        className="absolute inset-0 bg-black/40 dark:bg-black/60 backdrop-blur-[2px] animate-fade-in"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title ? undefined : label}
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          "relative w-full bg-surface shadow-lg border border-border outline-none",
          "rounded-t-2xl sm:rounded-2xl",
          "max-h-[92%] sm:max-h-[88%] flex flex-col",
          "animate-slide-up sm:animate-scale-in",
          widths[size],
          className,
        )}
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border-strong sm:hidden" aria-hidden />
        {(title || !hideClose) && (
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3 shrink-0">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} dir="auto" className="text-lg font-semibold tracking-tight truncate">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descriptionId} dir="auto" className="text-sm text-fg-muted mt-0.5">
                  {description}
                </p>
              )}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 -mr-1 -mt-1 grid h-9 w-9 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            )}
          </div>
        )}
        <div className={cn("grow overflow-y-auto overscroll-contain px-5 pb-[var(--sheet-pb)] sm:rounded-b-[calc(1rem-1px)]", !(title || !hideClose) && "pt-5")}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
