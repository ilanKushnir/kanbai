"use client";

import * as React from "react";

/** Open overlays, bottom to top. Only the top one answers the keyboard. */
const stack: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]';

/** What Tab can reach inside `root`, in document order. */
function focusables(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
}

const noSubscription = () => () => {};
/** False on the server and during hydration, true after: for body portals. */
export const useMounted = () => React.useSyncExternalStore(noSubscription, () => true, () => false);

/**
 * Keyboard behaviour of an overlay (dialog, menu, palette) while `open`:
 * Escape closes the top one only, Tab stays inside, and closing hands focus
 * back to where it was. `open` must be true only once the panel is visible,
 * since a hidden element can't take focus.
 *
 * A field that uses Escape itself (an inline rename) calls preventDefault, and
 * the overlay leaves that press alone.
 */
export function useLayer(
  panel: React.RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
  {
    arrows = false,
    initialFocus,
  }: {
    /** Arrow keys, Home and End move between items (menus). */
    arrows?: boolean;
    /** Where focus starts; null leaves it alone. Defaults to the panel. */
    initialFocus?: () => HTMLElement | null | undefined;
  } = {},
) {
  // Noted while rendering the opening: by the time effects run, an autoFocus
  // field in the panel already holds focus.
  const [was, setWas] = React.useState(false);
  const [opener, setOpener] = React.useState<Element | null>(null);
  if (open !== was) {
    setWas(open);
    setOpener(open && typeof document !== "undefined" ? document.activeElement : null);
  }

  const latest = React.useRef({ onClose, initialFocus });
  React.useEffect(() => {
    latest.current = { onClose, initialFocus };
  });

  React.useEffect(() => {
    const root = panel.current;
    if (!open || !root) return;
    const me = Symbol();
    stack.push(me);
    if (!root.contains(document.activeElement)) {
      const { initialFocus: first } = latest.current;
      (first ? first() : root)?.focus({ preventScroll: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me || e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        latest.current.onClose();
        return;
      }
      const at = document.activeElement as HTMLElement | null;
      if (e.key === "Tab") {
        const items = focusables(root);
        const edge = e.shiftKey ? items[0] : items.at(-1);
        if (!items.length) e.preventDefault();
        else if (!root.contains(at) || at === edge || (e.shiftKey && at === root)) {
          e.preventDefault();
          (e.shiftKey ? items.at(-1) : items[0])?.focus();
        }
        return;
      }
      // A text or date field keeps its own arrow keys.
      if (!arrows || at?.matches("input:not([type=checkbox]), textarea, select, [contenteditable=true]")) return;
      const items = focusables(root);
      const i = at ? items.indexOf(at) : -1;
      const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key];
      if (to === undefined || !items.length) return;
      e.preventDefault();
      items.at(to % items.length)?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      // Hand focus back, unless something else already took it.
      const now = document.activeElement;
      if (now && now !== document.body && !root.contains(now)) return;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, panel, arrows, opener]);
}
