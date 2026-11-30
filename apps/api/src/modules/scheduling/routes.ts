/**
 * /api/scheduling/*：課程排課。
 *
 * 規格與任務清單：docs/modules/scheduling.md
 * 這個檔案是模組的 API 入口，已經掛在 apps/api/src/routes.ts，不需要改那裡。
 * 路由要用串接寫法（new Hono().get(...).post(...)），前端的型別才推得出來。
 */
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { CourseInput, CourseListQuery, UpdateCourseInput } from "@class/shared/scheduling";
import { forbidden } from "../../core/errors.ts";
import { requireAction, requireApproved } from "../../core/guards.ts";
import type { AppEnv } from "../../core/http.ts";
import { validate } from "../../core/validate.ts";
import { courses } from "../../db/schema/index.ts";
import {
  getCourse,
  listCourses,
  listCourseSessions,
  requireEditableCourse,
  validateRoom,
  validateTeacher,
} from "./courses.ts";

const courseParam = validate("param", z.object({ id: z.uuid() }));

export const schedulingRoutes = new Hono<AppEnv>()
  .use("*", requireAction("course.view"))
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
    const sessions = await listCourseSessions(db, course);
    return c.json({ course, sessions });
  })
  .post("/courses", requireAction("course.create"), validate("json", CourseInput), async (c) => {
    const input = c.req.valid("json");
    const user = requireApproved(c);
    const teacherId = user.role === "teacher" ? user.id : (input.teacherId ?? null);
    const course = await c.var.db.transaction(async (tx) => {
      await validateTeacher(tx, teacherId);
      await validateRoom(tx, input.preferredRoomId, "preferredRoomId");
      const [created] = await tx
        .insert(courses)
        .values({ ...input, teacherId, createdBy: user.id })
        .returning({ id: courses.id });
      if (!created) throw new Error("課程新增失敗");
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
  });
