import { asc, eq, type SQL } from "drizzle-orm";
import type { Actor } from "@class/shared/permissions";
import type { SessionDto } from "@class/shared/scheduling";
import { notFound } from "../../core/errors.ts";
import type { Db } from "../../db/client.ts";
import { courses, courseSessions, rooms, users } from "../../db/schema/index.ts";
import { requireEditableCourse } from "./courses.ts";

export async function listSessions(db: Db, filter: SQL | undefined): Promise<SessionDto[]> {
  const rows = await db
    .select({
      id: courseSessions.id,
      courseId: courseSessions.courseId,
      courseCode: courses.code,
      courseName: courses.name,
      teacher: { id: users.id, name: users.name, lineDisplayName: users.lineDisplayName },
      teacherName: courses.teacherName,
      room: { id: rooms.id, code: rooms.code, name: rooms.name },
      startsAt: courseSessions.startsAt,
      endsAt: courseSessions.endsAt,
      status: courseSessions.status,
      note: courseSessions.note,
    })
    .from(courseSessions)
    .innerJoin(courses, eq(courseSessions.courseId, courses.id))
    .leftJoin(users, eq(courses.teacherId, users.id))
    .leftJoin(rooms, eq(courseSessions.roomId, rooms.id))
    .where(filter)
    .orderBy(asc(courseSessions.startsAt), asc(courseSessions.id));
  return rows.map(({ teacher, startsAt, endsAt, ...session }) =>
    Object.assign(session, {
      teacher: teacher ? { id: teacher.id, name: teacher.name ?? teacher.lineDisplayName } : null,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    }),
  );
}

export async function requireEditableSession(db: Db, id: string, actor: Actor) {
  const [session] = await db
    .select({ courseId: courseSessions.courseId })
    .from(courseSessions)
    .where(eq(courseSessions.id, id));
  if (!session) throw notFound("時段");
  await requireEditableCourse(db, session.courseId, actor);
}
