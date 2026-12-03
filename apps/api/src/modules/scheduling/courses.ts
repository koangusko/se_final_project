import { and, asc, eq, type SQL } from "drizzle-orm";
import type { Actor } from "@class/shared/permissions";
import { canEditCourse } from "@class/shared/permissions";
import type {
  CourseDto,
  CourseInput,
  SessionDto,
  UpdateCourseInput,
} from "@class/shared/scheduling";
import { forbidden, notFound, validationError } from "../../core/errors.ts";
import type { Db } from "../../db/client.ts";
import { courses, courseSessions, rooms, users } from "../../db/schema/index.ts";

const teacherRef = { id: users.id, name: users.name, lineDisplayName: users.lineDisplayName };
const roomRef = { id: rooms.id, code: rooms.code, name: rooms.name };

function toTeacherRef(
  teacher: { id: string; name: string | null; lineDisplayName: string } | null,
) {
  return teacher ? { id: teacher.id, name: teacher.name ?? teacher.lineDisplayName } : null;
}

export async function listCourses(db: Db, filter?: SQL): Promise<CourseDto[]> {
  const rows = await db
    .select({
      id: courses.id,
      code: courses.code,
      name: courses.name,
      teacher: teacherRef,
      teacherName: courses.teacherName,
      unitName: courses.unitName,
      source: courses.source,
      preferredRoom: roomRef,
      description: courses.description,
      sessionCount: db.$count(
        courseSessions,
        and(eq(courseSessions.courseId, courses.id), eq(courseSessions.status, "scheduled")),
      ),
    })
    .from(courses)
    .leftJoin(users, eq(users.id, courses.teacherId))
    .leftJoin(rooms, eq(rooms.id, courses.preferredRoomId))
    .where(filter)
    .orderBy(asc(courses.name), asc(courses.id));
  return rows.map((row) => ({ ...row, teacher: toTeacherRef(row.teacher) }));
}

async function getCourse(db: Db, id: string) {
  const [course] = await listCourses(db, eq(courses.id, id));
  if (!course) throw notFound("課程");
  return course;
}

export async function listSessions(db: Db, filter: SQL): Promise<SessionDto[]> {
  const sessions = await db
    .select({
      id: courseSessions.id,
      courseId: courses.id,
      courseCode: courses.code,
      courseName: courses.name,
      teacher: teacherRef,
      teacherName: courses.teacherName,
      room: roomRef,
      startsAt: courseSessions.startsAt,
      endsAt: courseSessions.endsAt,
      status: courseSessions.status,
      note: courseSessions.note,
    })
    .from(courseSessions)
    .innerJoin(courses, eq(courses.id, courseSessions.courseId))
    .leftJoin(users, eq(users.id, courses.teacherId))
    .leftJoin(rooms, eq(rooms.id, courseSessions.roomId))
    .where(filter)
    .orderBy(asc(courseSessions.startsAt), asc(courseSessions.id));

  return sessions.map((session) => ({
    ...session,
    teacher: toTeacherRef(session.teacher),
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
  }));
}

export async function getCourseDetail(db: Db, id: string) {
  const course = await getCourse(db, id);
  const sessions = await listSessions(db, eq(courseSessions.courseId, id));
  return { course, sessions };
}

export async function validateRoom(db: Db, id?: string | null) {
  if (!id) return;
  const [room] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.id, id), eq(rooms.isActive, true)));
  if (!room) throw validationError("教室不存在或已停用");
}

export async function validateTeacher(db: Db, id?: string | null) {
  if (!id) return;
  const [teacher] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), eq(users.role, "teacher"), eq(users.status, "approved")));
  if (!teacher) throw validationError("授課教師必須是已核准的教師");
}

export async function createCourse(db: Db, actor: Actor, input: CourseInput) {
  return db.transaction(async (tx) => {
    const teacherId = actor.role === "teacher" ? actor.id : (input.teacherId ?? null);
    await validateTeacher(tx, teacherId);
    await validateRoom(tx, input.preferredRoomId);
    const [course] = await tx
      .insert(courses)
      .values({ ...input, teacherId, createdBy: actor.id })
      .returning({ id: courses.id });
    return getCourse(tx, course!.id);
  });
}

export async function lockEditableCourse(db: Db, actor: Actor, id: string) {
  const [course] = await db.select().from(courses).where(eq(courses.id, id)).for("update");
  if (!course) throw notFound("課程");
  if (!canEditCourse(actor, course)) throw forbidden();
  return course;
}

export async function updateCourse(db: Db, actor: Actor, id: string, input: UpdateCourseInput) {
  return db.transaction(async (tx) => {
    await lockEditableCourse(tx, actor, id);
    if (actor.role === "teacher" && input.teacherId !== undefined && input.teacherId !== actor.id) {
      throw forbidden();
    }
    await validateTeacher(tx, input.teacherId);
    await validateRoom(tx, input.preferredRoomId);
    if (Object.keys(input).length > 0) {
      await tx.update(courses).set(input).where(eq(courses.id, id));
    }
    return getCourse(tx, id);
  });
}

export async function deleteCourse(db: Db, actor: Actor, id: string) {
  await db.transaction(async (tx) => {
    await lockEditableCourse(tx, actor, id);
    await tx.delete(courses).where(eq(courses.id, id));
  });
}
