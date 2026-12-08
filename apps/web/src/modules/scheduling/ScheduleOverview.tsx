/**
 * 全院總覽：選一天，每列一間教室，橫軸是時間。
 * 一次看所有教室的排課，不會像週曆那樣把幾十堂課疊在同一格。
 */
import { useState } from "react";
import type { SessionDto } from "@class/shared/scheduling";
import {
  addDays,
  minutesToTime,
  taipeiParts,
  todayInTaipei,
  weekdayLabel,
  type DateStr,
} from "@class/shared/time";
import { EmptyState } from "../../components/ui/index.ts";
import { courseColor } from "../../components/week-grid/index.ts";
import { cn } from "../../lib/cn.ts";

const DAY_START = 7 * 60;
const DAY_END = 22 * 60;
const SPAN = DAY_END - DAY_START;
const NO_ROOM = "none";

interface Bar {
  session: SessionDto;
  start: number;
  end: number;
  lane: number;
  lanes: number;
  overlaps: boolean;
}

interface Row {
  key: string;
  roomId: string | null;
  label: string;
  bars: Bar[];
}

/** 同一列（同一間教室）重疊的時段上下分層，並標成衝突 */
function layoutRow(sessions: SessionDto[]): Bar[] {
  const bars: Bar[] = sessions
    .map((session) => ({
      session,
      start: Math.max(taipeiParts(session.startsAt).minuteOfDay, DAY_START),
      end: Math.min(taipeiParts(session.endsAt).minuteOfDay, DAY_END),
      lane: 0,
      lanes: 1,
      overlaps: false,
    }))
    .filter((bar) => bar.end > bar.start)
    .toSorted((a, b) => a.start - b.start || b.end - a.end);
  let cluster: Bar[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const laneEnds: number[] = [];
    for (const bar of cluster) {
      let lane = laneEnds.findIndex((end) => end <= bar.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(bar.end);
      } else {
        laneEnds[lane] = bar.end;
      }
      bar.lane = lane;
    }
    for (const bar of cluster) {
      bar.lanes = laneEnds.length;
      bar.overlaps = laneEnds.length > 1;
    }
    cluster = [];
  };
  for (const bar of bars) {
    if (cluster.length > 0 && bar.start >= clusterEnd) flush();
    cluster.push(bar);
    clusterEnd = Math.max(clusterEnd, bar.end);
  }
  if (cluster.length > 0) flush();
  return bars;
}

function buildRows(sessions: SessionDto[]): Row[] {
  const byRoom = new Map<string, { roomId: string | null; label: string; list: SessionDto[] }>();
  for (const session of sessions) {
    const key = session.room?.id ?? NO_ROOM;
    const entry = byRoom.get(key) ?? {
      roomId: session.room?.id ?? null,
      label: session.room?.code ?? "未排教室",
      list: [],
    };
    entry.list.push(session);
    byRoom.set(key, entry);
  }
  return [...byRoom.entries()]
    .map(([key, entry]) => ({
      key,
      roomId: entry.roomId,
      label: entry.label,
      bars: layoutRow(entry.list),
    }))
    .toSorted((a, b) => {
      if (a.roomId === null) return 1;
      if (b.roomId === null) return -1;
      return a.label.localeCompare(b.label, "zh-TW", { numeric: true });
    });
}

const pct = (minute: number) => `${((minute - DAY_START) / SPAN) * 100}%`;

export function ScheduleOverview({
  weekStart,
  sessions,
  onPickRoom,
  onPickSession,
}: {
  weekStart: DateStr;
  sessions: SessionDto[];
  onPickRoom: (roomId: string) => void;
  onPickSession: (id: string) => void;
}) {
  const today = todayInTaipei();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const [picked, setPicked] = useState<{ week: string; date: string } | null>(null);
  const date = picked?.week === weekStart ? picked.date : dates.includes(today) ? today : dates[0]!;
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const day = taipeiParts(session.startsAt).date;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const rows = buildRows(sessions.filter((s) => taipeiParts(s.startsAt).date === date));
  const ticks: number[] = [];
  for (let m = DAY_START; m <= DAY_END; m += 60) ticks.push(m);

  return (
    <div className="space-y-3">
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:grid sm:grid-cols-7 sm:px-0">
        {dates.map((d, i) => {
          const selected = d === date;
          const count = counts.get(d) ?? 0;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={selected}
              onClick={() => setPicked({ week: weekStart, date: d })}
              className={cn(
                "flex min-h-14 shrink-0 flex-col items-center justify-center rounded-2xl px-4 text-sm",
                selected ? "bg-accent text-accent-ink" : "bg-surface text-ink hover:bg-accent-soft",
              )}
            >
              <span className="font-bold whitespace-nowrap">
                週{weekdayLabel(i + 1)} {Number(d.slice(8, 10))}
                {!selected && d === today && (
                  <span className="ml-1 inline-block size-1.5 rounded-full bg-highlight align-middle" />
                )}
              </span>
              <span
                className={cn(
                  "text-xs font-semibold tabular",
                  selected ? "opacity-75" : "text-ink-muted",
                )}
              >
                {count} 堂
              </span>
            </button>
          );
        })}
      </div>

      {rows.length === 0 ? (
        <EmptyState title="這天沒有排課" />
      ) : (
        <div className="overflow-x-auto rounded-card bg-surface p-3 sm:p-5">
          <div className="sm:min-w-[720px]">
            <div className="sticky top-0 z-10 flex bg-surface">
              <div className="sticky left-0 z-10 w-14 shrink-0 bg-surface sm:w-20" />
              <div className="relative h-7 flex-1">
                {ticks.slice(1, -1).map((m) => (
                  <span
                    key={m}
                    className="absolute top-1.5 -translate-x-1/2 text-[10px] text-ink-faint tabular sm:text-[11px]"
                    style={{ left: pct(m) }}
                  >
                    <span className="hidden sm:inline">{minutesToTime(m)}</span>
                    <span className="sm:hidden">{m % 120 === 0 ? m / 60 : ""}</span>
                  </span>
                ))}
              </div>
            </div>
            <ul className="space-y-1.5">
              {rows.map((row) => (
                <li key={row.key} className="flex">
                  <div className="sticky left-0 z-10 flex w-14 shrink-0 items-center bg-surface sm:w-20">
                    {row.roomId ? (
                      <button
                        type="button"
                        onClick={() => onPickRoom(row.roomId!)}
                        className="min-h-11 w-full pr-1 text-left text-sm font-bold hover:underline"
                      >
                        {row.label}
                      </button>
                    ) : (
                      <span className="pr-1 text-xs font-semibold text-ink-muted">{row.label}</span>
                    )}
                  </div>
                  <div className="relative min-h-11 flex-1 rounded-lg bg-event-slot">
                    {row.bars.map((bar) => (
                      <button
                        key={bar.session.id}
                        type="button"
                        onClick={() => onPickSession(bar.session.id)}
                        title={`${bar.session.courseName} ${minutesToTime(bar.start)}–${minutesToTime(bar.end)}`}
                        className={cn(
                          "absolute overflow-hidden rounded-md px-1 text-left text-[10px] leading-tight sm:px-1.5 sm:text-[11px]",
                          bar.overlaps &&
                            "bg-surface text-event-conflict ring-[1.5px] ring-event-conflict ring-inset",
                        )}
                        style={{
                          left: pct(bar.start),
                          width: `calc(${((bar.end - bar.start) / SPAN) * 100}% - 2px)`,
                          top: `calc(${(bar.lane / bar.lanes) * 100}% + 4px)`,
                          height: `calc(${100 / bar.lanes}% - 8px)`,
                          ...(bar.overlaps
                            ? {}
                            : {
                                background: `var(--color-course-${courseColor(bar.session.courseId)})`,
                                color: `var(--color-course-${courseColor(bar.session.courseId)}-ink)`,
                              }),
                        }}
                      >
                        <span className="block truncate font-bold">{bar.session.courseName}</span>
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <p className="px-1 text-sm text-ink-muted">
        每列是一間教室，紅框是同一間教室時間重疊。點教室代碼看那間教室的週曆，點課程看詳細資料。
      </p>
    </div>
  );
}
