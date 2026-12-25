"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

/** Which ticket is open on a board. `?ticket=` opens one, also on a board already on screen, and closing it clears the address. */
export function useLinkedTicket(linkedId: string | undefined) {
  const router = useRouter();
  const pathname = usePathname();
  const [openId, setOpenId] = React.useState<string | null>(linkedId ?? null);
  const [seen, setSeen] = React.useState(linkedId);
  if (linkedId !== seen) {
    setSeen(linkedId);
    if (linkedId) setOpenId(linkedId);
  }
  function close() {
    setOpenId(null);
    if (linkedId) router.replace(pathname, { scroll: false });
  }
  return [openId, setOpenId, close] as const;
}
