import { and, asc, eq, gt, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { ConflictDto, ConflictSide, SessionDto } from "@class/shared/scheduling";
import { listOccupancy, toOccupancyDto } from "../../core/occupancy.ts";
import type { Db } from "../../db/client.ts";
import { courses, courseSessions } from "../../db/schema/index.ts";
import { listSessions } from "./sessions.ts";

function courseSide(session: SessionDto): ConflictSide {
  return {
    type: "course",
    id: session.id,
    label: session.courseName,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
  };
}

export async function listConflicts(db: Db, from: Date, to: Date): Promise<ConflictDto[]> {
  const other = alias(courseSessions, "other_session");
  const otherCourse = alias(courses, "other_course");
  const inRange = and(
    eq(courseSessions.status, "scheduled"),
    lt(courseSessions.startsAt, to),
    gt(courseSessions.endsAt, from),
  );
  const [sessions, pairs] = await Promise.all([
    listSessions(db, inRange),
    db
      .select({ a: courseSessions.id, b: other.id })
      .from(courseSessions)
      .innerJoin(
        other,
        and(
          lt(courseSessions.id, other.id),
          lt(courseSessions.startsAt, other.endsAt),
          lt(other.startsAt, courseSessions.endsAt),
        ),
      )
      .innerJoin(courses, eq(courseSessions.courseId, courses.id))
      .innerJoin(otherCourse, eq(other.courseId, otherCourse.id))
      .where(
        and(
          inRange,
          eq(other.status, "scheduled"),
          lt(other.startsAt, to),
          gt(other.endsAt, from),
          or(eq(courseSessions.roomId, other.roomId), eq(courses.teacherId, otherCourse.teacherId)),
        ),
      )
      .orderBy(
        asc(courseSessions.startsAt),
        asc(other.startsAt),
        asc(courseSessions.id),
        asc(other.id),
      ),
  ]);

  const byId = new Map(sessions.map((session) => [session.id, session]));
  const conflicts: ConflictDto[] = [];
  for (const pair of pairs) {
    const a = byId.get(pair.a);
    const b = byId.get(pair.b);
    if (!a || !b || a.startsAt >= b.endsAt || b.startsAt >= a.endsAt) continue;
    if (a.room && a.room.id === b.room?.id) {
      conflicts.push({
        kind: "room_course",
        a: courseSide(a),
        b: courseSide(b),
        room: a.room,
        teacher: null,
      });
    }
    if (a.teacher && a.teacher.id === b.teacher?.id) {
      conflicts.push({
        kind: "teacher",
        a: courseSide(a),
        b: courseSide(b),
        room: null,
        teacher: a.teacher,
      });
    }
  }

  const roomIds = [...new Set(sessions.flatMap(({ room }) => (room ? [room.id] : [])))];
  if (roomIds.length === 0) return conflicts;
  const bookings = await listOccupancy(db, { sources: ["booking"], roomIds, from, to });
  const bookingsByRoom = Map.groupBy(bookings.map(toOccupancyDto), (booking) => booking.roomId);
  for (const session of sessions) {
    if (!session.room) continue;
    for (const booking of bookingsByRoom.get(session.room.id) ?? []) {
      if (booking.startsAt >= session.endsAt) break;
      if (booking.endsAt <= session.startsAt) continue;
      conflicts.push({
        kind: "room_booking",
        a: courseSide(session),
        b: {
          type: "booking",
          id: booking.refId,
          label: booking.label,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
        },
        room: session.room,
        teacher: null,
      });
    }
  }
  return conflicts;
}
