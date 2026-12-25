"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/settings", label: "General" },
  { href: "/settings/account", label: "Account" },
  { href: "/settings/trash", label: "Recently deleted" },
  { href: "/settings/members", label: "Members", managerOnly: true },
  { href: "/settings/snapshots", label: "Snapshots", managerOnly: true },
];

export function SettingsTabs({ isManager }: { isManager: boolean }) {
  const pathname = usePathname();
  const tabs = TABS.filter((t) => !t.managerOnly || isManager);
  const nav = React.useRef<HTMLElement>(null);
  // On a phone the row scrolls: start with the open tab in view.
  React.useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && current) nav.current.scrollLeft = current.offsetLeft + current.offsetWidth / 2 - nav.current.clientWidth / 2;
  }, [pathname]);
  return (
    <nav ref={nav} aria-label="Settings" className="relative mb-6 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t) => {
        const active = t.href === "/settings" ? pathname === "/settings" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              active ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
