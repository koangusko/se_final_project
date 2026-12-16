/**
 * /api/scheduling/*：課程排課。
 *
 * 規格與任務清單：docs/modules/scheduling.md
 * 這個檔案是模組的 API 入口，已經掛在 apps/api/src/routes.ts，不需要改那裡。
 * 路由要用串接寫法（new Hono().get(...).post(...)），前端的型別才推得出來。
 */
import { and, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  AssignTeacherInput,
  CalendarQuery,
  CONFLICT_DEFAULT_WEEKS,
  ConflictQuery,
  CourseInput,
  CourseListQuery,
  CreateSessionsInput,
  semesterDates,
  UpdateCourseInput,
  UpdateSessionInput,
} from "@class/shared/scheduling";
import {
  addDays,
  DateStrSchema,
  taipeiParts,
  toInstant,
  todayInTaipei,
  weekRange,
  weekStartOf,
} from "@class/shared/time";
import { forbidden, notFound, validationError } from "../../core/errors.ts";
import { requireAction, requireApproved } from "../../core/guards.ts";
import type { AppEnv } from "../../core/http.ts";
import { validate } from "../../core/validate.ts";
import { courses, courseSessions } from "../../db/schema/index.ts";
import { listConflicts } from "./conflicts.ts";
import { semesterFor } from "./semester.ts";
import {
  getCourse,
  listCourses,
  listTeachers,
  requireEditableCourse,
  validateRoom,
  validateTeacher,
} from "./courses.ts";
import { listSessions, requireEditableSession } from "./sessions.ts";

const courseParam = validate("param", z.object({ id: z.uuid() }));

export const schedulingRoutes = new Hono<AppEnv>()
  .use("*", requireAction("course.view"))
  .get(
    "/conflicts",
    requireAction("course.viewConflicts"),
    validate("query", ConflictQuery),
    async (c) => {
      const query = c.req.valid("query");
      const from = query.from ?? todayInTaipei();
      const to = query.to ?? addDays(from, CONFLICT_DEFAULT_WEEKS * 7);
      if (from >= to) {
        const message = "結束日期要晚於開始日期";
        throw validationError(message, { to: message });
      }
      const conflicts = await listConflicts(
        c.var.db,
        toInstant(from, "00:00"),
        toInstant(to, "00:00"),
      );
      return c.json({ conflicts });
    },
  )
  .get("/teachers", requireAction("course.manageAll"), async (c) => {
    const teachers = await listTeachers(c.var.db);
    return c.json({ teachers });
  })
  .put(
    "/courses/:id/teacher",
    requireAction("course.manageAll"),
    courseParam,
    validate("json", AssignTeacherInput),
    async (c) => {
      const { id } = c.req.valid("param");
      const { teacherId } = c.req.valid("json");
      const user = requireApproved(c);
      const course = await c.var.db.transaction(async (tx) => {
        await requireEditableCourse(tx, id, user);
        await validateTeacher(tx, teacherId);
        await tx
          .update(courses)
          .set({ teacherId, updatedAt: new Date() })
          .where(eq(courses.id, id));
        return getCourse(tx, id);
      });
      return c.json({ course });
    },
  )
  .get("/calendar", validate("query", CalendarQuery), async (c) => {
    const { week, roomId, teacherId, teacherName } = c.req.valid("query");
    const { start, end } = weekRange(weekStartOf(week));
    const sessions = await listSessions(
      c.var.db,
      and(
        eq(courseSessions.status, "scheduled"),
        lt(courseSessions.startsAt, end),
        gt(courseSessions.endsAt, start),
        roomId ? eq(courseSessions.roomId, roomId) : undefined,
        teacherId ? eq(courses.teacherId, teacherId) : undefined,
        teacherName
          ? and(
              isNull(courses.teacherId),
              // 合授課的姓名以逗號分隔，比對其中任一位
              sql`${teacherName} = ANY(string_to_array(${courses.teacherName}, ','))`,
            )
          : undefined,
      ),
    );
    return c.json({ sessions });
  })
  .get("/semester", validate("query", z.object({ date: DateStrSchema.optional() })), (c) => {
    const calendar = semesterFor(c.req.valid("query").date ?? todayInTaipei());
    return c.json({ semester: calendar });
  })
  .get("/courses", validate("query", CourseListQuery), async (c) => {
    const { mine } = c.req.valid("query");
    const user = requireApproved(c);
    const list = await listCourses(
      c.var.db,
      mine === "1" ? eq(courses.teacherId, user.id) : undefined,
    );
    return c.json({ courses: list });
  })
  .get("/courses/:id", courseParam, async (c) => {
    const db = c.var.db;
    const course = await getCourse(db, c.req.valid("param").id);
    const sessions = await listSessions(db, eq(courseSessions.courseId, course.id));
    return c.json({ course, sessions });
  })
  .post("/courses", requireAction("course.create"), validate("json", CourseInput), async (c) => {
    const input = c.req.valid("json");
    const user = requireApproved(c);
    const teacherId = user.role === "teacher" ? user.id : (input.teacherId ?? null);
    const { weekly, ...fields } = input;
    const today = todayInTaipei();
    const semester = weekly.length > 0 ? semesterFor(today) : null;
    if (weekly.length > 0 && !semester) {
      const message = "還沒有登錄這學期的行事曆，請改到課程頁新增時段";
      throw validationError(message, { weekly: message });
    }
    const course = await c.var.db.transaction(async (tx) => {
      await validateTeacher(tx, teacherId);
      await validateRoom(tx, input.preferredRoomId, "preferredRoomId");
      await Promise.all(weekly.map((slot) => validateRoom(tx, slot.roomId, "roomId")));
      const [created] = await tx
        .insert(courses)
        .values({ ...fields, teacherId, createdBy: user.id })
        .returning({ id: courses.id });
      if (!created) throw new Error("課程新增失敗");
      const rows = weekly.flatMap((slot) =>
        semester
          ? semesterDates(semester, slot.weekday, today).map((date) => ({
              courseId: created.id,
              roomId: slot.roomId === undefined ? input.preferredRoomId : slot.roomId,
              startsAt: toInstant(date, slot.startTime),
              endsAt: toInstant(date, slot.endTime),
            }))
          : [],
      );
      if (rows.length > 0) await tx.insert(courseSessions).values(rows);
      return getCourse(tx, created.id);
    });
    return c.json({ course }, 201);
  })
  .patch("/courses/:id", courseParam, validate("json", UpdateCourseInput), async (c) => {
    const { id } = c.req.valid("param");
    const { teacherId, preferredRoomId, ...fields } = c.req.valid("json");
    const user = requireApproved(c);
    const course = await c.var.db.transaction(async (tx) => {
      await requireEditableCourse(tx, id, user);
      if (user.role === "teacher" && teacherId !== undefined && teacherId !== user.id) {
        throw forbidden("教師不能變更授課教師");
      }
      await validateTeacher(tx, teacherId);
      await validateRoom(tx, preferredRoomId, "preferredRoomId");
      if (teacherId !== undefined || preferredRoomId !== undefined || Object.keys(fields).length) {
        await tx
          .update(courses)
          .set({ ...fields, teacherId, preferredRoomId, updatedAt: new Date() })
          .where(eq(courses.id, id));
      }
      return getCourse(tx, id);
    });
    return c.json({ course });
  })
  .delete("/courses/:id", courseParam, async (c) => {
    const { id } = c.req.valid("param");
    const user = requireApproved(c);
    await c.var.db.transaction(async (tx) => {
      await requireEditableCourse(tx, id, user);
      await tx.delete(courses).where(eq(courses.id, id));
    });
    return c.json({ ok: true });
  })
  .post("/courses/:id/sessions", courseParam, validate("json", CreateSessionsInput), async (c) => {
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const user = requireApproved(c);
    const sessions = await c.var.db.transaction(async (tx) => {
      const course = await requireEditableCourse(tx, id, user);
      const roomId = input.roomId === undefined ? course.preferredRoomId : input.roomId;
      await validateRoom(tx, roomId, "roomId");
      const dates = input.wholeSemester
        ? sessionDatesForSemester(input.date)
        : Array.from({ length: input.repeatWeeks }, (_, week) => addDays(input.date, week * 7));
      const rows = dates.map((date) => {
        return {
          courseId: id,
          roomId,
          startsAt: toInstant(date, input.startTime),
          endsAt: toInstant(date, input.endTime),
          note: input.note || null,
        };
      });
      const created = await tx
        .insert(courseSessions)
        .values(rows)
        .returning({ id: courseSessions.id });
      return listSessions(
        tx,
        inArray(
          courseSessions.id,
          created.map((session) => session.id),
        ),
      );
    });
    return c.json({ sessions }, 201);
  })
  .patch("/sessions/:id", courseParam, validate("json", UpdateSessionInput), async (c) => {
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const user = requireApproved(c);
    const session = await c.var.db.transaction(async (tx) => {
      const matchingSession = eq(courseSessions.id, id);
      await requireEditableSession(tx, id, user);
      await validateRoom(tx, input.roomId, "roomId");
      await tx
        .update(courseSessions)
        .set({
          startsAt: toInstant(input.date, input.startTime),
          endsAt: toInstant(input.date, input.endTime),
          roomId: input.roomId,
          note: input.note === "" ? null : input.note,
          updatedAt: new Date(),
        })
        .where(matchingSession);
      const [updated] = await listSessions(tx, matchingSession);
      if (!updated) throw notFound("時段");
      return updated;
    });
    return c.json({ session });
  })
  .delete("/sessions/:id", courseParam, async (c) => {
    const { id } = c.req.valid("param");
    const user = requireApproved(c);
    await c.var.db.transaction(async (tx) => {
      await requireEditableSession(tx, id, user);
      const [deleted] = await tx
        .delete(courseSessions)
        .where(eq(courseSessions.id, id))
        .returning({ id: courseSessions.id });
      if (!deleted) throw notFound("時段");
    });
    return c.json({ ok: true });
  });

/** 整學期：date 起每週同一天到學期結束，跳過停課日 */
function sessionDatesForSemester(date: string): string[] {
  const calendar = semesterFor(date);
  const dates = calendar
    ? semesterDates(calendar, taipeiParts(toInstant(date, "12:00")).weekday, date)
    : [];
  if (dates.length === 0) {
    const message = calendar ? "這天到學期結束沒有上課日" : "這個日期之後沒有登錄的學期";
    throw validationError(message, { date: message });
  }
  return dates;
}
