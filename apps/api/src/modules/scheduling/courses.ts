import { and, asc, eq } from "drizzle-orm";
import type { UserRef } from "@class/shared/core";
import { canEditCourse, type Actor } from "@class/shared/permissions";
import type { CourseDto } from "@class/shared/scheduling";
import { forbidden, notFound, validationError } from "../../core/errors.ts";
import type { Db } from "../../db/client.ts";
import { courses, courseSessions, rooms, users } from "../../db/schema/index.ts";

export async function listCourses(db: Db, filter?: ReturnType<typeof eq>): Promise<CourseDto[]> {
  const rows = await db
    .select({
      id: courses.id,
      code: courses.code,
      name: courses.name,
      teacher: { id: users.id, name: users.name, lineDisplayName: users.lineDisplayName },
      teacherName: courses.teacherName,
      unitName: courses.unitName,
      source: courses.source,
      preferredRoom: { id: rooms.id, code: rooms.code, name: rooms.name },
      description: courses.description,
      sessionCount: db.$count(
        courseSessions,
        and(eq(courseSessions.courseId, courses.id), eq(courseSessions.status, "scheduled")),
      ),
    })
    .from(courses)
    .leftJoin(users, eq(courses.teacherId, users.id))
    .leftJoin(rooms, eq(courses.preferredRoomId, rooms.id))
    .where(filter)
    .orderBy(asc(courses.code), asc(courses.name), asc(courses.id));
  return rows.map(({ teacher, ...course }) =>
    Object.assign(course, {
      teacher: teacher ? { id: teacher.id, name: teacher.name ?? teacher.lineDisplayName } : null,
    }),
  );
}

export async function getCourse(db: Db, id: string): Promise<CourseDto> {
  const [course] = await listCourses(db, eq(courses.id, id));
  if (!course) throw notFound("課程");
  return course;
}

export async function requireEditableCourse(db: Db, id: string, actor: Actor) {
  const [course] = await db.select().from(courses).where(eq(courses.id, id)).for("update");
  if (!course) throw notFound("課程");
  if (!canEditCourse(actor, course)) throw forbidden();
  return course;
}

export async function validateTeacher(db: Db, teacherId: string | null | undefined) {
  if (teacherId === null || teacherId === undefined) return;
  const [teacher] = await db
    .select({ role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, teacherId))
    .for("share");
  if (teacher?.role !== "teacher" || teacher.status !== "approved") {
    const message = "請選擇已核准的教師";
    throw validationError(message, { teacherId: message });
  }
}

export async function validateRoom(
  db: Db,
  roomId: string | null | undefined,
  field: "preferredRoomId" | "roomId",
) {
  if (roomId === null || roomId === undefined) return;
  const [room] = await db
    .select({ isActive: rooms.isActive })
    .from(rooms)
    .where(eq(rooms.id, roomId))
    .for("share");
  if (!room?.isActive) {
    const message = "教室不存在或已停用";
    throw validationError(message, { [field]: message });
  }
}

export async function listTeachers(db: Db): Promise<UserRef[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, lineDisplayName: users.lineDisplayName })
    .from(users)
    .where(and(eq(users.role, "teacher"), eq(users.status, "approved")))
    .orderBy(asc(users.name), asc(users.lineDisplayName), asc(users.id));
  return rows.map(({ id, name, lineDisplayName }) => ({ id, name: name ?? lineDisplayName }));
}
