import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { UserRef } from "@class/shared/core";
import { can, canEditCourse, type Actor } from "@class/shared/permissions";
import { teacherLabel } from "@class/shared/scheduling";
import { formatDate, formatTimeRange, taipeiParts } from "@class/shared/time";
import {
  Button,
  ButtonLink,
  Checkbox,
  Dialog,
  ErrorBlock,
  Field,
  InlineError,
  LoadingBlock,
  Section,
  Select,
} from "../../components/ui/index.ts";
import { WeekGrid, WeekNav, type WeekGridEvent } from "../../components/week-grid/index.ts";
import {
  activeRoomsQuery,
  bookingOverlayQuery,
  calendarQuery,
  coursesQuery,
  type CalendarFilters,
} from "./queries.ts";
import { SessionFormDialog } from "./SessionFormDialog.tsx";
import { useMoveSession } from "./useMoveSession.ts";

export function ScheduleCalendar({
  filters,
  onChange,
  me,
}: {
  filters: CalendarFilters;
  onChange: (filters: CalendarFilters) => void;
  me: Actor;
}) {
  const rooms = useQuery(activeRoomsQuery);
  const courses = useQuery(coursesQuery());
  const calendar = useQuery(calendarQuery(filters));
  const move = useMoveSession(me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showBookings, setShowBookings] = useState(false);
  const occupancy = useQuery({
    ...bookingOverlayQuery(filters.week, filters.roomId),
    enabled: showBookings,
  });
  const selected = calendar.data?.find((session) => session.id === selectedId);
  const bookings = showBookings ? (occupancy.data ?? []) : [];
  const selectedBooking = bookings.find((booking) => `booking:${booking.refId}` === selectedId);
  const teachers = new Map<string, UserRef>();
  for (const course of courses.data ?? []) {
    if (course.teacher) teachers.set(course.teacher.id, course.teacher);
  }
  const teacherOptions = [...teachers.values()].toSorted((a, b) =>
    a.name.localeCompare(b.name, "zh-TW"),
  );
  const events: WeekGridEvent[] = (calendar.data ?? []).map((session) => ({
    id: session.id,
    start: new Date(session.startsAt),
    end: new Date(session.endsAt),
    title: session.courseName,
    subtitle: `${session.room?.code ?? "未排教室"} · ${teacherLabel(session)}`,
    tone: session.teacher?.id === me.id ? "booking" : "course",
    draggable: !move.isPending && canEditCourse(me, { teacherId: session.teacher?.id ?? null }),
  }));
  for (const booking of bookings) {
    events.push({
      id: `booking:${booking.refId}`,
      start: new Date(booking.startsAt),
      end: new Date(booking.endsAt),
      title: booking.label,
      subtitle: booking.roomCode,
      tone: "muted",
    });
  }
  const moveInView = move.variables?.filters.week === filters.week;

  return (
    <Section title="排課週曆">
      <WeekNav weekStart={filters.week} onChange={(week) => onChange({ ...filters, week })} />
      <div className="grid grid-cols-2 gap-3 sm:max-w-lg">
        <Field label="教室">
          {(props) => (
            <Select
              {...props}
              value={filters.roomId ?? ""}
              onChange={(event) =>
                onChange({
                  week: filters.week,
                  roomId: event.target.value || undefined,
                  teacherId: filters.teacherId,
                })
              }
            >
              <option value="">全部教室</option>
              {filters.roomId && !rooms.data?.some((room) => room.id === filters.roomId) && (
                <option value={filters.roomId}>指定教室</option>
              )}
              {rooms.data?.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.code} {room.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="教師">
          {(props) => (
            <Select
              {...props}
              value={filters.teacherId ?? ""}
              onChange={(event) =>
                onChange({
                  week: filters.week,
                  roomId: filters.roomId,
                  teacherId: event.target.value || undefined,
                })
              }
            >
              <option value="">全部教師</option>
              {filters.teacherId && !teachers.has(filters.teacherId) && (
                <option value={filters.teacherId}>指定教師</option>
              )}
              {teacherOptions.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <InlineError error={rooms.error ?? courses.error} />
      <Checkbox
        label="顯示教室借用"
        checked={showBookings}
        onChange={(event) => setShowBookings(event.target.checked)}
      />
      {showBookings && <InlineError error={occupancy.error} />}
      {moveInView && <InlineError error={move.error ?? move.data?.conflictError} />}
      {moveInView && move.data?.warning && (
        <p role="alert" className="rounded-lg border border-danger p-3 text-sm text-danger">
          {move.data.warning}
        </p>
      )}
      {calendar.isPending && <LoadingBlock />}
      {calendar.isError && (
        <ErrorBlock error={calendar.error} onRetry={() => void calendar.refetch()} />
      )}
      {calendar.data && (
        <WeekGrid
          weekStart={filters.week}
          events={events}
          {...(can(me, "course.create")
            ? {
                onEventMove: (id: string, start: Date, end: Date) => {
                  if (!move.isPending) move.mutate({ id, start, end, filters });
                },
              }
            : {})}
          onEventClick={(id) => {
            setSelectedId(id);
            setEditing(false);
          }}
        />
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
    </Section>
  );
}
