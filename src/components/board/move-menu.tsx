import { MenuItem } from "@/components/ui/menu";

/** Every column as a destination, and each sub-state of the columns that have them. */
export function MoveMenu<C extends { id: string; name: string; subStates: string[] }>({
  title,
  columns,
  at,
  onPick,
}: {
  title?: string;
  columns: C[];
  /** Where the ticket is now. */
  at: { columnId: string; subState: string | null };
  onPick: (column: C, subState: string | null) => void;
}) {
  const heading = "px-2.5 pb-0.5 pt-1.5 text-start text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle";
  return (
    <div className="max-h-[60vh] min-w-[12rem] overflow-y-auto py-1">
      {title && <div className={heading}>{title}</div>}
      {columns.map((c) =>
        c.subStates.length === 0 ? (
          <MenuItem key={c.id} active={c.id === at.columnId} onClick={() => onPick(c, null)}>
            <span dir="auto">{c.name}</span>
          </MenuItem>
        ) : (
          <div key={c.id}>
            <div dir="auto" className={heading}>
              {c.name}
            </div>
            {c.subStates.map((s) => (
              <MenuItem key={s} active={c.id === at.columnId && at.subState === s} onClick={() => onPick(c, s)}>
                <span dir="auto" className="ps-1.5">{s}</span>
              </MenuItem>
            ))}
          </div>
        ),
      )}
    </div>
  );
}
