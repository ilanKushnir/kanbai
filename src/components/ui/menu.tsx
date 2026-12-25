"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useLayer } from "./layer";

type Content = React.ReactNode | ((close: () => void) => React.ReactNode);

/**
 * "menu": a list of commands or choices (MenuItem). "dialog": a popover that
 * also holds fields, checkboxes or links, which a menu may not contain.
 */
type PopupKind = "menu" | "dialog";
const PopupKindContext = React.createContext<PopupKind>("menu");

const PANEL = "z-[80] rounded-xl border border-border bg-surface p-1 shadow-lg outline-none";
const HIDDEN: React.CSSProperties = { position: "fixed", visibility: "hidden" };

/**
 * Where a popup renders: the dialog it was opened from, or the page's main
 * landmark. Screen readers skip what sits outside both.
 */
const popupHost = (from?: Element | null) => from?.closest('[aria-modal="true"]') ?? document.querySelector("main") ?? document.body;

/** The box fixed positions count from. Pinch-zoomed, iOS gives only the visible part as innerWidth/innerHeight. */
const fixedBox = () =>
  (window.visualViewport?.scale ?? 1) > 1.01
    ? { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight }
    : { width: window.innerWidth, height: window.innerHeight };

/** Close on a press outside, and on scroll or resize: the position is measured once, at open. */
function useDismiss(open: boolean, inside: React.RefObject<HTMLElement | null>[], close: () => void) {
  const latest = React.useRef({ inside, close });
  React.useEffect(() => {
    latest.current = { inside, close };
  });
  React.useEffect(() => {
    if (!open) return;
    const within = (e: Event, refs: React.RefObject<HTMLElement | null>[]) =>
      e.target instanceof Node && refs.some((r) => r.current?.contains(e.target as Node));
    const onDown = (e: MouseEvent) => {
      if (within(e, latest.current.inside)) return;
      // Leave the field first: closing removes it before its blur could save.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      latest.current.close();
    };
    // Capture catches nested scroll containers; the panel's own scroll is fine.
    const onMove = (e: Event) => {
      if (!within(e, latest.current.inside.slice(0, 1))) latest.current.close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);
}

/**
 * Popover menu. The content renders through a portal with fixed
 * positioning so it can escape overflow-hidden ancestors (rounded list cards,
 * scroll containers) and stacking contexts; it layers above the z-50 modal.
 * `trigger` must be a focusable element, normally a button.
 */
export function Menu({
  trigger,
  children,
  align = "start",
  kind = "menu",
  label,
  className,
  contentClassName,
}: {
  trigger: React.ReactElement;
  children: Content;
  align?: "start" | "end";
  kind?: PopupKind;
  /** Accessible name of the popup. */
  label?: string;
  className?: string;
  contentClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [host, setHost] = React.useState<Element | null>(null);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const byKeyboard = React.useRef(false);
  const [pos, setPos] = React.useState<React.CSSProperties | null>(null);
  const close = React.useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  // Measure the trigger and the rendered menu, then pin the portal content to
  // the viewport. Runs before paint, so the pre-measure hidden frame never
  // shows. Goes above the trigger when there's more room there, and scrolls
  // when neither side fits it all.
  React.useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const content = contentRef.current;
    if (!open || !anchor || !content) return;
    const r = anchor.getBoundingClientRect();
    const gap = 6;
    const h = content.offsetHeight;
    const box = fixedBox();
    const below = box.height - r.bottom - gap - 8;
    const above = r.top - gap - 8;
    const openUp = h > below && above > below;
    const room = openUp ? above : below;
    setPos({
      position: "fixed",
      ...(openUp ? { bottom: box.height - r.top + gap } : { top: r.bottom + gap }),
      ...(align === "end"
        ? { right: Math.max(8, Math.min(box.width - r.right, box.width - content.offsetWidth - 8)) }
        : { left: Math.max(8, Math.min(r.left, box.width - content.offsetWidth - 8)) }),
      ...(h > room ? { maxHeight: room, overflowY: "auto" } : {}),
    });
  }, [open, align]);

  useDismiss(open, [contentRef, anchorRef], close);
  useLayer(contentRef, open && pos != null, close, {
    arrows: true,
    // Opened with the keyboard: start on the current choice, or the first
    // item. Opened by touch or mouse: a composer behind it keeps its focus.
    initialFocus: () =>
      byKeyboard.current
        ? (contentRef.current?.querySelector<HTMLElement>('[aria-checked="true"], [aria-current="true"]') ??
          contentRef.current?.querySelector<HTMLElement>("button:not([disabled]), a[href], input"))
        : null,
  });

  return (
    <div ref={anchorRef} className={cn("relative", className)}>
      <div
        onClick={(e) => {
          byKeyboard.current = e.detail === 0;
          if (open) close();
          else {
            setHost(popupHost(e.currentTarget));
            setOpen(true);
          }
        }}
      >
        {React.cloneElement(trigger as React.ReactElement<React.AriaAttributes>, { "aria-haspopup": kind, "aria-expanded": open })}
      </div>
      {open &&
        host &&
        createPortal(
          <PopupKindContext value={kind}>
            <div
              ref={contentRef}
              role={kind}
              aria-label={label}
              tabIndex={-1}
              style={pos ?? HIDDEN}
              className={cn(
                PANEL,
                "min-w-[11rem]",
                // Enter from the trigger's edge: pos carries `bottom` when the
                // menu went above it.
                pos && "bottom" in pos ? "animate-slide-up-fade" : "animate-slide-down-fade",
                contentClassName,
              )}
            >
              {typeof children === "function" ? children(close) : children}
            </div>
          </PopupKindContext>,
          host,
        )}
    </div>
  );
}

/**
 * A right-click menu: opens at the pointer (`at`, viewport coords), clamped to
 * the viewport; closes on outside click, Escape, scroll or resize.
 */
export function ContextMenu({
  at,
  onClose,
  children,
  label,
  contentClassName,
}: {
  at: { x: number; y: number } | null;
  onClose: () => void;
  children: Content;
  label?: string;
  contentClassName?: string;
}) {
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);

  React.useLayoutEffect(() => {
    const content = contentRef.current;
    if (at && content) setSize({ w: content.offsetWidth, h: content.offsetHeight });
  }, [at]);

  useDismiss(at != null, [contentRef], onClose);
  useLayer(contentRef, at != null && size != null, onClose, { arrows: true });
  React.useEffect(() => {
    if (!at) return;
    window.addEventListener("blur", onClose);
    return () => window.removeEventListener("blur", onClose);
  }, [at, onClose]);

  if (!at) return null;
  const box = fixedBox();
  return createPortal(
    <PopupKindContext value="menu">
      <div
        ref={contentRef}
        role="menu"
        aria-label={label}
        tabIndex={-1}
        onContextMenu={(e) => e.preventDefault()}
        style={
          size
            ? {
                position: "fixed",
                left: Math.max(8, Math.min(at.x, box.width - size.w - 8)),
                top: Math.max(8, Math.min(at.y, box.height - size.h - 8)),
              }
            : HIDDEN
        }
        className={cn(PANEL, "min-w-[12rem] animate-slide-down-fade", contentClassName)}
      >
        {typeof children === "function" ? children(onClose) : children}
      </div>
    </PopupKindContext>,
    popupHost(),
  );
}

export function MenuItem({
  children,
  onClick,
  active,
  disabled,
  className,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  /** Set (true or false) when the item is one of several choices. */
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const inMenu = React.useContext(PopupKindContext) === "menu";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      {...(inMenu
        ? active === undefined
          ? { role: "menuitem" }
          : { role: "menuitemradio", "aria-checked": active }
        : { "aria-current": active || undefined })}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-sm text-fg transition-colors cursor-pointer max-md:py-2.5",
        "hover:bg-surface-2 focus-visible:bg-surface-2",
        active && "bg-primary-soft text-primary-soft-fg",
        "disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    >
      {children}
    </button>
  );
}
