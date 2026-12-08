import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { can, canEditCourse, type Actor } from "@class/shared/permissions";
import { teacherLabel, type SessionDto } from "@class/shared/scheduling";
import { addDays, formatDate, formatTimeRange, taipeiParts } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  Dialog,
  ErrorBlock,
  Field,
  InlineError,
  LoadingBlock,
  Select,
} from "../../components/ui/index.ts";
import {
  courseColor,
  PERIODS,
  WeekGrid,
  WeekLegend,
  WeekNav,
  type WeekGridEvent,
} from "../../components/week-grid/index.ts";
import { cn } from "../../lib/cn.ts";
import { PHONE_QUERY, useMediaQuery } from "../../lib/use-media-query.ts";
import {
  activeRoomsQuery,
  bookingOverlayQuery,
  calendarQuery,
  compactFilters,
  coursesQuery,
  type CalendarFilters,
  type CalendarSearch,
  type CalendarTab,
} from "./queries.ts";
import { SessionFormDialog } from "./SessionFormDialog.tsx";
import { CalendarTabs } from "./CalendarTabs.tsx";
import { ScheduleOverview } from "./ScheduleOverview.tsx";
import { useMoveSession } from "./useMoveSession.ts";
import { roomLabel } from "./roomLabel.ts";

/** 教師選單的值：有帳號的教師用 u:<id>，匯入課程只有姓名的用 n:<姓名> */
type TeacherOption = { value: string; label: string };

export function ScheduleCalendar({
  search,
  onChange,
  me,
  title = "課程排課",
  actions,
}: {
  /** 頁面標題，放在左上角的方塊 */
  title?: string;
  /** 標題旁的按鈕 */
  actions?: ReactNode;
  search: CalendarSearch & { week: string };
  onChange: (search: CalendarSearch) => void;
  me: Actor;
}) {
  const tab: CalendarTab = search.tab ?? "week";
  const week = search.week;
  const rooms = useQuery(activeRoomsQuery);
  const courses = useQuery(coursesQuery());
  const weekAll = useQuery(calendarQuery({ week }));
  const move = useMoveSession(me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showBookings, setShowBookings] = useState(false);
  const isPhone = useMediaQuery(PHONE_QUERY);

  const teacherOptions: TeacherOption[] = [];
  const seen = new Set<string>();
  const addOption = (option: TeacherOption) => {
    if (seen.has(option.value)) return;
    seen.add(option.value);
    teacherOptions.push(option);
  };
  for (const course of courses.data ?? []) {
    if (course.teacher) {
      addOption({ value: `u:${course.teacher.id}`, label: course.teacher.name });
      continue;
    }
    // 匯入的合授課姓名以逗號分隔，每位教師各列一項
    for (const name of course.teacherName?.split(",") ?? []) {
      if (name.trim()) addOption({ value: `n:${name.trim()}`, label: name.trim() });
    }
  }
  teacherOptions.sort((a, b) => a.label.localeCompare(b.label, "zh-TW"));

  // 沒有選教室也沒有選教師時，自動挑一個：教師看自己的課，其他人看本週課最多的教室
  const ownsCourses = (courses.data ?? []).some((course) => course.teacher?.id === me.id);
  const chosen = Boolean(search.roomId || search.teacherId || search.teacherName);
  let fallback: Partial<CalendarFilters> | null = null;
  if (!chosen) {
    if (me.role === "teacher" && ownsCourses) fallback = { teacherId: me.id };
    else if (weekAll.data) {
      const counts = new Map<string, number>();
      for (const session of weekAll.data) {
        if (session.room) counts.set(session.room.id, (counts.get(session.room.id) ?? 0) + 1);
      }
      const busiest = [...counts.entries()].toSorted((a, b) => b[1] - a[1])[0];
      fallback = busiest ? { roomId: busiest[0] } : {};
    }
  }
  const filters: CalendarFilters | null = chosen
    ? compactFilters({ ...search, week })
    : fallback && compactFilters({ ...fallback, week });
  const calendar = useQuery({
    ...calendarQuery(filters ?? { week }),
    enabled: tab === "week" && filters !== null,
  });
  const occupancy = useQuery({
    ...bookingOverlayQuery(week, filters?.roomId),
    enabled: showBookings && tab === "week",
  });

  const sessions = tab === "week" ? (calendar.data ?? []) : (weekAll.data ?? []);
  const selected = sessions.find((session) => session.id === selectedId);
  const bookings = showBookings && tab === "week" ? (occupancy.data ?? []) : [];
  const selectedBooking = bookings.find((booking) => `booking:${booking.refId}` === selectedId);
  const weekend = new Set([addDays(week, 5), addDays(week, 6)]);
  const stats = weekStats(calendar.data ?? [], Boolean(filters?.roomId));
  const events: WeekGridEvent[] = (calendar.data ?? []).map((session) => ({
    id: session.id,
    start: new Date(session.startsAt),
    end: new Date(session.endsAt),
    title: session.courseName,
    subtitle: `${session.room?.code ?? "未排教室"} · ${teacherLabel(session)}`,
    tone: stats.overlapping.has(session.id) ? "conflict" : "course",
    color: courseColor(session.courseId),
    draggable: !move.isPending && canEditCourse(me, { teacherId: session.teacher?.id ?? null }),
  }));
  for (const booking of bookings) {
    events.push({
      id: `booking:${booking.refId}`,
      start: new Date(booking.startsAt),
      end: new Date(booking.endsAt),
      title: booking.label,
      subtitle: booking.roomCode,
      tone: "booking",
    });
  }
  const moveInView = move.variables?.filters.week === week;

  const roomValue = filters?.roomId ?? "";
  const teacherValue = filters?.teacherId
    ? `u:${filters.teacherId}`
    : filters?.teacherName
      ? `n:${filters.teacherName}`
      : "";
  const hasTeacher = teacherValue !== "";
  const base = { week, ...(search.tab ? { tab: search.tab } : {}) };
  const pick = (id: string) => {
    setSelectedId(id);
    setEditing(false);
  };
  const days = events.some((e) => weekend.has(taipeiParts(e.start).date)) ? 7 : 5;
  const legend = [
    { tone: "course" as const, label: "課程・一門一色" },
    ...(showBookings ? [{ tone: "booking" as const, label: "教室借用" }] : []),
    { tone: "conflict" as const, label: "時段重疊" },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div
          className={cn(
            "col-span-3 flex flex-wrap items-end justify-between gap-4 rounded-card bg-surface p-5 sm:p-7",
            tab === "week" ? "lg:col-span-1" : "lg:col-span-4",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <h1 className="text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">{title}</h1>
              {actions}
            </div>
            <CalendarTabs
              value={tab}
              onChange={(next) =>
                onChange({ ...search, tab: next === "overview" ? "overview" : undefined })
              }
            />
          </div>
          {tab === "overview" && (
            <WeekNav
              weekStart={week}
              className="w-full sm:w-auto"
              onChange={(next) => onChange({ ...search, week: next })}
            />
          )}
        </div>
        {tab === "week" && (
          <>
            <StatCard tone="highlight" value={calendar.data ? stats.count : "—"} label="本週堂數" />
            <StatCard
              tone="plain"
              value={calendar.data ? stats.usage : "—"}
              label={filters?.roomId ? "教室使用率" : "本週節數"}
            />
            <StatCard
              tone="dark"
              value={calendar.data ? stats.overlapping.size : "—"}
              label="時段重疊"
            />
          </>
        )}
      </div>
      {tab === "overview" && (
        <>
          {weekAll.isPending && <LoadingBlock />}
          {weekAll.isError && (
            <ErrorBlock error={weekAll.error} onRetry={() => void weekAll.refetch()} />
          )}
          {weekAll.data && (
            <ScheduleOverview
              weekStart={week}
              sessions={weekAll.data}
              onPickRoom={(roomId) => onChange({ week, roomId })}
              onPickSession={pick}
            />
          )}
        </>
      )}
      {tab === "week" && (
        <>
          <div className="flex flex-col gap-3 rounded-card bg-surface p-4 sm:flex-row sm:items-end sm:p-5">
            <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-xl">
              <Field label="教室">
                {(props) => (
                  <Select
                    {...props}
                    value={roomValue}
                    onChange={(event) => {
                      const roomId = event.target.value || undefined;
                      onChange({
                        ...base,
                        ...(roomId ? { roomId } : {}),
                        ...(hasTeacher && filters?.teacherId
                          ? { teacherId: filters.teacherId }
                          : {}),
                        ...(hasTeacher && filters?.teacherName
                          ? { teacherName: filters.teacherName }
                          : {}),
                      });
                    }}
                  >
                    {(hasTeacher || roomValue === "") && (
                      <option value="">{hasTeacher ? "全部教室" : "請選擇教室"}</option>
                    )}
                    {roomValue && !rooms.data?.some((room) => room.id === roomValue) && (
                      <option value={roomValue}>指定教室</option>
                    )}
                    {rooms.data?.map((room) => (
                      <option key={room.id} value={room.id}>
                        {roomLabel(room)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="教師">
                {(props) => (
                  <Select
                    {...props}
                    value={teacherValue}
                    onChange={(event) => {
                      const value = event.target.value;
                      onChange({
                        ...base,
                        ...(filters?.roomId ? { roomId: filters.roomId } : {}),
                        ...(value.startsWith("u:") ? { teacherId: value.slice(2) } : {}),
                        ...(value.startsWith("n:") ? { teacherName: value.slice(2) } : {}),
                      });
                    }}
                  >
                    <option value="">全部教師</option>
                    {teacherValue && !seen.has(teacherValue) && (
                      <option value={teacherValue}>
                        {filters?.teacherId === me.id ? "我的課程" : "指定教師"}
                      </option>
                    )}
                    {teacherOptions.map((teacher) => (
                      <option key={teacher.value} value={teacher.value}>
                        {teacher.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Switch
              className="sm:ml-auto"
              label="顯示教室借用"
              checked={showBookings}
              onChange={setShowBookings}
            />
          </div>
          {!chosen && filters && (
            <p className="px-1 text-sm text-ink-muted">
              {filters.teacherId
                ? "目前顯示你自己的課程。"
                : filters.roomId
                  ? "目前顯示本週課最多的教室。全部教室的排課請看「全院總覽」。"
                  : "本週沒有排課。"}
            </p>
          )}
          <InlineError error={rooms.error ?? courses.error ?? weekAll.error} />
          {showBookings && <InlineError error={occupancy.error} />}
          {moveInView && <InlineError error={move.error ?? move.data?.conflictError} />}
          {moveInView && move.data?.warning && (
            <p
              role="alert"
              className="rounded-control bg-danger-soft p-3 text-sm font-medium text-danger"
            >
              {move.data.warning}
            </p>
          )}
          {(calendar.isPending || !filters) && <LoadingBlock />}
          {calendar.isError && (
            <ErrorBlock error={calendar.error} onRetry={() => void calendar.refetch()} />
          )}
          {calendar.data && filters && (
            <WeekGrid
              scale="periods"
              weekStart={week}
              events={events}
              days={days}
              header={
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                  <WeekNav
                    weekStart={week}
                    days={days}
                    className="w-full sm:w-auto"
                    onChange={(next) => onChange({ ...search, week: next })}
                  />
                  {!isPhone && <WeekLegend items={legend} className="ml-auto" />}
                </div>
              }
              {...(isPhone ? { footer: <WeekLegend items={legend} /> } : {})}
              {...(can(me, "course.create")
                ? {
                    onEventMove: (id: string, start: Date, end: Date) => {
                      if (!move.isPending) move.mutate({ id, start, end, filters });
                    },
                  }
                : {})}
              onEventClick={pick}
            />
          )}
        </>
      )}
      {selected && !editing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
          title={selected.courseName}
          footer={
            <>
              <ButtonLink
                variant="secondary"
                to="/scheduling/courses/$courseId"
                params={{ courseId: selected.courseId }}
              >
                課程詳情
              </ButtonLink>
              {canEditCourse(me, { teacherId: selected.teacher?.id ?? null }) && (
                <Button onClick={() => setEditing(true)}>編輯</Button>
              )}
            </>
          }
        >
          <dl className="space-y-3">
            <div>
              <dt className="text-sm text-ink-muted">上課時間</dt>
              <dd>
                {formatDate(taipeiParts(selected.startsAt).date)}{" "}
                {formatTimeRange(selected.startsAt, selected.endsAt)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">授課教師</dt>
              <dd>{teacherLabel(selected)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">教室</dt>
              <dd>{selected.room?.code ?? "未排教室"}</dd>
            </div>
            {selected.note && (
              <div>
                <dt className="text-sm text-ink-muted">備註</dt>
                <dd className="break-words">{selected.note}</dd>
              </div>
            )}
          </dl>
        </Dialog>
      )}
      {selectedBooking && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
          title={selectedBooking.label}
          footer={
            <Button variant="secondary" onClick={() => setSelectedId(null)}>
              關閉
            </Button>
          }
        >
          <dl className="space-y-3">
            <div>
              <dt className="text-sm text-ink-muted">借用時間</dt>
              <dd>
                {formatDate(taipeiParts(selectedBooking.startsAt).date)}{" "}
                {formatTimeRange(selectedBooking.startsAt, selectedBooking.endsAt)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">教室</dt>
              <dd>{selectedBooking.roomCode}</dd>
            </div>
          </dl>
        </Dialog>
      )}
      {selected && editing && (
        <SessionFormDialog
          courseId={selected.courseId}
          session={selected}
          onClose={() => {
            setEditing(false);
            setSelectedId(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * 篩選後這週的數字：堂數、使用率（有選教室時，週一到週五 A–M 共 65 節被占用的比例；
 * 沒選教室時是被占用的節數）、同一間教室時間重疊的時段。
 */
function weekStats(sessions: SessionDto[], byRoom: boolean) {
  const overlapping = new Set<string>();
  const sorted = sessions.toSorted((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const [i, a] of sorted.entries()) {
    for (const b of sorted.slice(i + 1)) {
      if (b.startsAt >= a.endsAt) break;
      if (a.room && b.room && a.room.id === b.room.id) {
        overlapping.add(a.id);
        overlapping.add(b.id);
      }
    }
  }
  const used = new Set<string>();
  for (const s of sessions) {
    const start = taipeiParts(s.startsAt);
    const end = taipeiParts(s.endsAt).minuteOfDay;
    for (const p of PERIODS) {
      if ("lunch" in p) continue;
      if (p.start < end && start.minuteOfDay < p.start + 50) used.add(`${start.date}${p.code}`);
    }
  }
  const usage = byRoom ? `${Math.round((used.size / 65) * 100)}%` : String(used.size);
  return { count: sessions.length, usage, overlapping };
}

function StatCard({
  tone,
  value,
  label,
}: {
  tone: "highlight" | "plain" | "dark";
  value: string | number;
  label: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-20 flex-col justify-between gap-3 rounded-card p-4 sm:min-h-36 sm:p-5",
        tone === "highlight" && "bg-highlight text-highlight-ink",
        tone === "plain" && "bg-surface",
        tone === "dark" && "bg-accent text-accent-ink",
      )}
    >
      <span className="text-2xl leading-none font-extrabold tracking-[-0.03em] tabular sm:text-4xl">
        {value}
      </span>
      <span
        className={cn(
          "text-xs font-semibold sm:text-sm",
          tone === "plain" ? "text-ink-muted" : "opacity-85",
        )}
      >
        {label}
      </span>
    </div>
  );
}

/** 開關樣式的勾選框 */
function Switch({
  label,
  checked,
  onChange,
  className,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold",
        className,
      )}
    >
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className="peer sr-only"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="relative h-6 w-10 rounded-full bg-line-strong transition-colors peer-checked:bg-highlight peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:after:translate-x-4" />
      {label}
    </label>
  );
}
