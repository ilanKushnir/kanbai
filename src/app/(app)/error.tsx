"use client";

import * as React from "react";
import Link from "next/link";
import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  React.useEffect(() => console.error(error), [error]);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 md:px-6">
      <EmptyState
        icon={CloudOff}
        title="This page didn't load"
        description="Your saved work is safe. Try again, or go back to Today."
        action={
          <div className="flex items-center gap-4">
            <Button variant="primary" onClick={() => retry()}>
              Try again
            </Button>
            <Link href="/today" className="text-sm text-fg-muted underline underline-offset-4 hover:text-fg">
              Go to Today
            </Link>
          </div>
        }
      />
    </div>
  );
}
