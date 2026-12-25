"use client";

import * as React from "react";
import { Check, ChevronDown, CalendarDays, Flag, Mic, MicOff, Plus } from "lucide-react";
import { DateField } from "@/components/ui/date-field";
import { Menu, MenuItem } from "@/components/ui/menu";
import { tone } from "@/components/ui/badge";
import { useDictation } from "@/components/notes/use-dictation";
import { cn } from "@/lib/utils";
import { LOCALE, PRIORITY_META } from "@/lib/constants";
import { priorityMeta } from "@/lib/display";
import { ymd, addDays, parseYmd } from "@/lib/notes-schedule";
import { parseQuickAdd } from "@/lib/quick-add";
import { dayLabel, type TodayBoard } from "@/lib/today-model";

// ── Quick add ────────────────────────────────────────────────────────────────

export function QuickAdd({
  boards,
  todayYmd,
  defaultDay = todayYmd,
  onAdd,
  onAdded,
  dictationLanguage,
  autoFocus,
}: {
  boards: TodayBoard[];
  todayYmd: string;
  /** Where a task with no date in its text goes (Today; null = no day yet). */
  defaultDay?: string | null;
  onAdd: (text: string, dayOverride: string | null | undefined) => Promise<void>;
  onAdded?: (title: string, day: string | null) => void;
  dictationLanguage: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = React.useState("");
  // undefined: not picked by hand.
  const [dayOverride, setDayOverride] = React.useState<string | null | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const parsed = React.useMemo(() => (text.trim() ? parseQuickAdd(text, boards, new Date()) : null), [text, boards]);
  const effectiveDay = dayOverride === undefined ? parsed?.day ?? defaultDay : dayOverride;

  const dictation = useDictation((t) => setText((cur) => (cur ? cur.replace(/\s*$/, " ") : "") + t), dictationLanguage);

  React.useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  // Grow with the text, and shrink back once it's added.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [text]);

  async function submit() {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    try {
      // A date written in the text wins; otherwise the picked day, or the default.
      await onAdd(v, dayOverride !== undefined ? dayOverride : parsed?.day ? undefined : defaultDay);
      onAdded?.(parsed?.title ?? v, effectiveDay);
      setText("");
      setDayOverride(undefined);
    } catch {
      // Said by onAdd; the text stays to try again.
    } finally {
      setBusy(false);
      ref.current?.focus();
    }
  }

  const boardTone = tone(boards.find((b) => b.id === parsed?.board?.id)?.color ?? "slate");
  const dayChipLabel = effectiveDay === null ? "Inbox" : dayLabel(effectiveDay, todayYmd).label;

  return (
    <div className="kb-quickadd rounded-2xl p-2 pl-3">
      <div className="flex items-start gap-2">
        <span className="mt-2.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-soft text-primary-soft-fg">
          <Plus className="h-3.5 w-3.5" />
        </span>
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={1}
          dir="auto"
          placeholder="Add a task…"
          aria-label="Add a task"
          className="min-h-10 max-h-40 w-full resize-none bg-transparent py-2.5 text-[0.95rem] leading-6 text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        {dictation.supported && (
          <button
            type="button"
            onClick={dictation.toggle}
            aria-label={dictation.listening ? "Stop dictation" : "Dictate"}
            className={cn(
              "mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors cursor-pointer",
              dictation.listening ? "bg-danger-soft text-danger animate-pulse-soft" : "text-fg-subtle hover:bg-surface-2 hover:text-fg",
            )}
          >
            {dictation.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-8 pb-1">
        <DayPicker value={effectiveDay} todayYmd={todayYmd} onChange={setDayOverride}>
          <button type="button" className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2.5 py-1 text-[0.75rem] font-medium text-fg-muted hover:text-fg cursor-pointer">
            <CalendarDays className="h-3 w-3" /> {dayChipLabel} <ChevronDown className="h-3 w-3" />
          </button>
        </DayPicker>
        {parsed?.priority && (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-medium" style={{ color: priorityMeta(parsed.priority).color, backgroundColor: "var(--color-surface-2)" }}>
            <Flag className="h-3 w-3" /> {PRIORITY_META[parsed.priority].label}
          </span>
        )}
        {parsed?.board && (
          <span dir="auto" className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-medium" style={{ backgroundColor: boardTone.bg, color: boardTone.fg }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: boardTone.dot }} />
            {parsed.board.name}
          </span>
        )}
        {dictation.status && <span role="status" className="text-[0.75rem] text-fg-subtle">{dictation.status}</span>}
        {!text && !dictation.status && (
          <span className="hidden text-[0.75rem] text-fg-subtle md:inline">
            Try “Call the bank tomorrow !high #Personal”.
          </span>
        )}
        <span className="ml-auto">
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!text.trim() || busy}
            className="rounded-lg bg-primary px-3 py-1 text-[0.8125rem] font-medium text-primary-fg transition-colors hover:bg-primary-hover disabled:opacity-40 cursor-pointer"
          >
            Add
          </button>
        </span>
      </div>
    </div>
  );
}

export function DayPicker({
  value,
  todayYmd,
  onChange,
  children,
  align = "start",
}: {
  value: string | null;
  todayYmd: string;
  onChange: (day: string | null) => void;
  /** The button that opens it. */
  children: React.ReactElement;
  align?: "start" | "end";
}) {
  const today = parseYmd(todayYmd);
  const options: { label: string; sub?: string; day: string | null }[] = [
    { label: "Today", day: todayYmd },
    { label: "Tomorrow", day: ymd(addDays(today, 1)) },
  ];
  for (let i = 2; i <= 6; i++) {
    const d = addDays(today, i);
    options.push({ label: d.toLocaleDateString(LOCALE, { weekday: "long" }), sub: d.toLocaleDateString(LOCALE, { month: "short", day: "numeric" }), day: ymd(d) });
  }
  options.push({ label: "Next week", sub: addDays(today, 7).toLocaleDateString(LOCALE, { month: "short", day: "numeric" }), day: ymd(addDays(today, 7)) });
  options.push({ label: "No day (Inbox)", day: null });

  return (
    <Menu trigger={children} align={align} kind="dialog" label="Choose a day" contentClassName="w-56">
      {(close) => (
        <>
          {options.map((o) => (
            <MenuItem
              key={o.label}
              active={value === o.day}
              onClick={() => {
                onChange(o.day);
                close();
              }}
            >
              <span className="flex-1">{o.label}</span>
              {o.sub && <span className="text-xs text-fg-subtle">{o.sub}</span>}
              {value === o.day && <Check className="h-3.5 w-3.5" />}
            </MenuItem>
          ))}
          <div className="mt-1 border-t border-border px-2 pt-2 pb-1">
            <DateField
              aria-label="Another date"
              className="w-full text-sm"
              value={value ?? ""}
              onCommit={(day) => {
                if (!day) return;
                onChange(day);
                close();
              }}
            />
          </div>
        </>
      )}
    </Menu>
  );
}
