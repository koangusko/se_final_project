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
import { requireAction, requireApproved } from "../../core/guards.ts";
import type { AppEnv } from "../../core/http.ts";
import { validate } from "../../core/validate.ts";
import { courses } from "../../db/schema/index.ts";
import {
  createCourse,
  deleteCourse,
  getCourseDetail,
  listCourses,
  updateCourse,
} from "./courses.ts";

const IdParam = z.object({ id: z.uuid() });

export const schedulingRoutes = new Hono<AppEnv>()
  .use("*", requireAction("course.view"))
  .get("/courses", validate("query", CourseListQuery), async (c) => {
    const { mine } = c.req.valid("query");
    const filter = mine ? eq(courses.teacherId, requireApproved(c).id) : undefined;
    return c.json({ courses: await listCourses(c.var.db, filter) });
  })
  .get("/courses/:id", validate("param", IdParam), async (c) => {
    return c.json(await getCourseDetail(c.var.db, c.req.valid("param").id));
  })
  .post("/courses", requireAction("course.create"), validate("json", CourseInput), async (c) => {
    const course = await createCourse(c.var.db, requireApproved(c), c.req.valid("json"));
    return c.json({ course }, 201);
  })
  .patch(
    "/courses/:id",
    validate("param", IdParam),
    validate("json", UpdateCourseInput),
    async (c) => {
      const course = await updateCourse(
        c.var.db,
        requireApproved(c),
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      return c.json({ course });
    },
  )
  .delete("/courses/:id", validate("param", IdParam), async (c) => {
    await deleteCourse(c.var.db, requireApproved(c), c.req.valid("param").id);
    return c.json({ ok: true as const });
  });
