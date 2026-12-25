"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, X, Info, TriangleAlert, Undo2 } from "lucide-react";
import { useMounted } from "./layer";

type Variant = "default" | "success" | "error" | "info";

type ToastInput = {
  title: string;
  description?: string;
  variant?: Variant;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
};

type ToastItem = ToastInput & { id: number };

const ToastCtx = React.createContext<{
  toast: (t: ToastInput) => number;
  dismiss: (id: number) => void;
} | null>(null);

export function useToast() {
  const ctx = React.useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

let counter = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const mounted = useMounted();

  const dismiss = React.useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = React.useCallback((input: ToastInput) => {
    const id = ++counter;
    setToasts((t) => [...t.slice(-3), { id, ...input }]); // cap at ~4 visible
    return id;
  }, []);
  const value = React.useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      {mounted &&
        createPortal(
          // Always in the page: a screen reader only announces what is added to
          // a live region it already knows.
          <div
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
          >
            {toasts.map((t) => (
              <ToastCard key={t.id} toast={t} onDismiss={dismiss} />
            ))}
          </div>,
          document.body,
        )}
    </ToastCtx.Provider>
  );
}

const ICONS: Record<Variant, React.ReactNode> = {
  default: null,
  success: <Check className="h-4 w-4 text-success" />,
  error: <TriangleAlert className="h-4 w-4 text-danger" />,
  info: <Info className="h-4 w-4 text-primary" />,
};

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  const icon = ICONS[toast.variant ?? "default"];
  const { id, duration = toast.onAction ? 6000 : 4000 } = toast;
  // The clock stops while the pointer or the keyboard is on it.
  const [held, setHeld] = React.useState(false);
  React.useEffect(() => {
    if (held) return;
    const t = setTimeout(() => onDismiss(id), duration);
    return () => clearTimeout(t);
  }, [held, duration, id, onDismiss]);

  return (
    <div
      role={toast.variant === "error" ? "alert" : undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-3 shadow-lg animate-toast-in"
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p dir="auto" className="text-sm font-medium leading-snug text-fg">{toast.title}</p>
        {toast.description && <p dir="auto" className="mt-0.5 line-clamp-3 text-xs text-fg-muted">{toast.description}</p>}
      </div>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            toast.onAction?.();
            onDismiss(id);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary-soft-fg hover:brightness-95 cursor-pointer max-md:min-h-10 max-md:px-3"
        >
          {toast.actionLabel === "Undo" && <Undo2 className="h-3.5 w-3.5" />}
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(id)}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg cursor-pointer max-md:h-10 max-md:w-10"
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
