import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * The KanbAi mark: a folded white paper K on a black tile. The source is a
 * single raster (public/icon-512.png) and the tile inverts in dark mode —
 * the artwork is pure greyscale, so the flip stays faithful.
 */
export function KanbaiMark({
  className,
  variant = "auto",
  alt = "KanbAi",
}: {
  className?: string;
  alt?: string;
  /** "auto" flips to a paper tile in dark mode; "black" always stays the black tile. */
  variant?: "auto" | "black" | "mono" | "gradient";
}) {
  return (
    <Image
      src="/icon-512.png"
      alt={alt}
      width={64}
      height={64}
      priority
      className={cn("h-8 w-8 shrink-0 rounded-[26%] select-none", variant === "auto" && "dark:invert", className)}
    />
  );
}

/**
 * The name as a wordmark: Kanban + AI, so the "Ai" carries the one signal
 * colour — the same lone vermilion accent every illustration gets. On light
 * grey the accent itself is 4.2:1, so as text it is a shade darker (4.6:1).
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={className} translate="no">
      Kanb<span className="text-[#ca360d] dark:text-accent">Ai</span>
    </span>
  );
}

/** Full lockup: mark + "KanbAi" wordmark. */
export function Logo({
  className,
  markClassName,
  showWordmark = true,
  variant = "auto",
}: {
  className?: string;
  markClassName?: string;
  showWordmark?: boolean;
  variant?: "auto" | "black" | "mono" | "gradient";
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <KanbaiMark variant={variant} alt={showWordmark ? "" : "KanbAi"} className={cn("h-8 w-8", markClassName)} />
      {showWordmark && (
        <Wordmark className="font-display text-[1.4rem] leading-none tracking-[-0.04em]" />
      )}
    </span>
  );
}
