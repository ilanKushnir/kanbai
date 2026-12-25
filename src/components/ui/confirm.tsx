"use client";

import * as React from "react";
import { Modal } from "./modal";
import { Button } from "./button";

type Question = {
  title: string;
  /** What happens, and whether it can be undone. */
  body: string;
  /** The button that goes ahead: a verb and what it acts on. */
  action: string;
  /** Red button, for something lost. On by default. */
  danger?: boolean;
};

const ConfirmCtx = React.createContext<((q: Question) => Promise<boolean>) | null>(null);

/** Ask before something that can't be undone. Resolves true to go ahead. */
export function useConfirm() {
  const ctx = React.useContext(ConfirmCtx);
  if (!ctx) throw new Error("useConfirm must be used within ConfirmProvider");
  return ctx;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [ask, setAsk] = React.useState<(Question & { resolve: (yes: boolean) => void }) | null>(null);
  const confirm = React.useCallback((q: Question) => new Promise<boolean>((resolve) => setAsk({ ...q, resolve })), []);
  const answer = (yes: boolean) => {
    ask?.resolve(yes);
    setAsk(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal open={ask != null} onClose={() => answer(false)} size="sm" hideClose label={ask?.title}>
        {ask && (
          <>
            <h2 dir="auto" className="text-[1.05rem] font-semibold tracking-tight text-balance">{ask.title}</h2>
            <p dir="auto" className="mt-1.5 text-sm text-fg-muted text-pretty">{ask.body}</p>
            <div className="mt-5 flex justify-end gap-2 max-sm:flex-col-reverse">
              {/* Focus starts on the way out, so a stray Enter loses nothing. */}
              <Button autoFocus variant="outline" className="max-sm:h-11" onClick={() => answer(false)}>
                Cancel
              </Button>
              <Button variant={ask.danger === false ? "primary" : "danger"} className="max-sm:h-11" onClick={() => answer(true)}>
                {ask.action}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  );
}
