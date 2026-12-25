"use client";

import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/** Switch theme: html class, native color-scheme, PWA status bar and the stored choice. */
export function applyTheme(dark: boolean) {
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  // Keep the PWA status bar in sync with the in-app theme (matches layout.tsx viewport colors).
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute("content", dark ? "#000000" : "#f2f2f2"));
  try {
    localStorage.setItem("kanbai-theme", dark ? "dark" : "light");
  } catch {}
}

export function ThemeToggle({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => applyTheme(!document.documentElement.classList.contains("dark"))}
      aria-label="Switch between light and dark"
      className={cn(
        "grid h-9 w-9 place-items-center rounded-lg text-fg-muted hover:bg-surface-2 hover:text-fg transition-colors cursor-pointer",
        className,
      )}
    >
      <Sun className="hidden h-4.5 w-4.5 dark:block" />
      <Moon className="h-4.5 w-4.5 dark:hidden" />
    </button>
  );
}
