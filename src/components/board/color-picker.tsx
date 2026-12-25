import { Check } from "lucide-react";
import { tone } from "@/components/ui/badge";
import { BOARD_COLORS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** The board's colour: one row of swatches, the chosen one ticked. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-fg-muted">Color</div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Color">
        {BOARD_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-pressed={value === c}
            aria-label={c}
            className={cn("grid h-8 w-8 place-items-center rounded-full cursor-pointer", value === c && "ring-2 ring-ring ring-offset-2 ring-offset-surface")}
            style={{ backgroundColor: tone(c).dot }}
          >
            {value === c && <Check className="h-4 w-4 text-white dark:text-black" strokeWidth={3} />}
          </button>
        ))}
      </div>
    </div>
  );
}
