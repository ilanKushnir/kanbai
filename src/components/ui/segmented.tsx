import { cn } from "@/lib/utils";

/** A few exclusive choices side by side. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  size = "sm",
}: {
  /** What is being chosen, for screen readers. */
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex shrink-0 overflow-hidden rounded-lg border border-border", size === "sm" ? "text-xs" : "text-sm")}>
      {options.map((v) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          aria-pressed={value === v}
          onClick={() => v !== value && onChange(v)}
          className={cn(
            "capitalize transition-colors cursor-pointer focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 max-md:py-2",
            size === "sm" ? "px-2.5 py-1" : "px-3 py-1.5",
            value === v ? "bg-primary text-primary-fg" : "text-fg-muted hover:bg-surface-2",
          )}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
