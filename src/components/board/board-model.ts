import { type ColumnStage } from "@/lib/column-stage";
import { visibleNewestFirstIds } from "@/lib/board-section-visibility";
import type { BoardData } from "@/lib/services/boards";
import type { SerializedTicket } from "@/lib/serialize";

export type AgentLite = {
  id: string;
  name: string;
  color: string;
  kind: string;
  /** Owned agents are only assignable by their owner; null = workspace agent. */
  ownerUserId: string | null;
  ownerName: string | null;
};
export type MemberLite = { id: string; name: string; avatarUrl?: string | null; avatarColor?: string | null };
/** Assignee chosen in the add-card composer, before the ticket exists. */
export type NewAssignee = { type: "user" | "agent"; id: string; name: string; color?: string; kind?: string };
export type ColumnMeta = {
  id: string;
  name: string;
  isDone: boolean;
  stage: ColumnStage;
  wipLimit: number | null;
  subStates: string[];
};

/** Stage color language — dots, tinted chips, and the column/band surfaces. */
export const STAGE_DOT: Record<ColumnStage, string> = {
  intake: "var(--stage-intake)",
  backlog: "var(--stage-backlog)",
  active: "var(--stage-active)",
  done: "var(--stage-done)",
};
export const STAGE_FILL: Record<ColumnStage, string> = {
  intake: "kb-col-intake",
  backlog: "kb-col-backlog",
  active: "kb-col-active",
  done: "kb-col-done",
};
export const STAGE_BAND: Record<ColumnStage, string> = {
  intake: "kb-band-intake",
  backlog: "kb-band-backlog",
  active: "kb-band-active",
  done: "kb-band-done",
};
export type SectionData = { key: string; sub: string | null; allIds: string[]; visibleIds: string[] };

/** Collapse a column's older cards behind a "show more" toggle past this count. */
const COLUMN_VISIBLE_LIMIT = 12;
/** Sub-state bands stack inside one column, so they collapse sooner. */
const SUBSTATE_VISIBLE_LIMIT = 6;
/** Don't bother collapsing for a trivial tail (a "Show 1 more" button is noise). */
export const COLLAPSE_SLACK = 2;

export function sectionVisibleLimit(subStated: boolean): number {
  return subStated ? SUBSTATE_VISIBLE_LIMIT : COLUMN_VISIBLE_LIMIT;
}
export function visibleSectionIds(ids: string[], visibleCount: number): string[] {
  return visibleNewestFirstIds(ids, visibleCount);
}

// A "section" is a drop container: a plain column is one section (key = columnId);
// a column with sub-states is one section per sub-state (key = columnId\0subState).
// The NUL separator can't appear in a cuid columnId or a user-typed sub-state.
const SECTION_SEP = "\u0000";

export function sectionKey(colId: string, sub: string | null): string {
  return sub == null ? colId : `${colId}${SECTION_SEP}${sub}`;
}
export function parseSection(key: string): { colId: string; sub: string | null } {
  const i = key.indexOf(SECTION_SEP);
  return i === -1 ? { colId: key, sub: null } : { colId: key.slice(0, i), sub: key.slice(i + 1) };
}
// While a card is dragged over a sub-stated column, an overlay of equal-height
// drop zones (one per sub-state) covers the visible column, so the second band
// is reachable without scrolling past the first band's cards. Zones are extra
// droppables whose ids wrap the section key they stand in for.
const ZONE_PREFIX = `zone${SECTION_SEP}`;
export function zoneId(sectionKey: string): string {
  return `${ZONE_PREFIX}${sectionKey}`;
}
/** The section key a zone id stands for, or null when the id isn't a zone. */
export function zoneSection(id: string): string | null {
  return id.startsWith(ZONE_PREFIX) ? id.slice(ZONE_PREFIX.length) : null;
}
export function columnSectionKeys(col: { id: string; subStates: string[] }): string[] {
  return col.subStates.length ? col.subStates.map((s) => sectionKey(col.id, s)) : [col.id];
}
/** Flattened column order (sections concatenated in sub-state order) — matches the
 *  server's column-wide `position` numbering, so an index here is a valid position. */
export function columnFlat(map: Record<string, string[]>, col: { id: string; subStates: string[] }): string[] {
  return columnSectionKeys(col).flatMap((k) => map[k] ?? []);
}
/** A ticket's effective sub-state: keep a valid choice, else the first (mirrors the server). */
export function effectiveSub(subStates: string[], sub: string | null | undefined): string | null {
  if (!subStates.length) return null;
  return sub && subStates.includes(sub) ? sub : subStates[0];
}

export type Filters = {
  q: string;
  priorities: Set<string>;
  labelIds: Set<string>;
  assignee: "any" | "me" | "agents" | "unassigned";
};

// Local board state is rebuilt from server props whenever they change (error
// recovery via router.refresh(), focus revalidation, agents filing tickets).
export function buildCols(board: BoardData): ColumnMeta[] {
  return board.columns.map((c) => ({
    id: c.id,
    name: c.name,
    isDone: c.isDone,
    stage: c.stage,
    wipLimit: c.wipLimit,
    subStates: c.subStates ?? [],
  }));
}
export function buildTicketsById(board: BoardData): Record<string, SerializedTicket> {
  const m: Record<string, SerializedTicket> = {};
  board.columns.forEach((c) => c.tickets.forEach((t) => (m[t.id] = t)));
  return m;
}
export function buildContainers(board: BoardData): Record<string, string[]> {
  const m: Record<string, string[]> = {};
  board.columns.forEach((c) => {
    const subs = c.subStates ?? [];
    if (subs.length) {
      subs.forEach((s) => (m[sectionKey(c.id, s)] = []));
      c.tickets.forEach((t) => m[sectionKey(c.id, effectiveSub(subs, t.subState)!)].push(t.id));
    } else {
      m[c.id] = c.tickets.map((t) => t.id);
    }
  });
  return m;
}

/** An id for a card shown before the server has it. */
export const newTempId = () => `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
