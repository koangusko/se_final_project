/**
 * 課程排課模組驗收測試。做任務時把對應的 it.todo 改成 it(...) 並實作，測試名稱不要改。
 * 規格：docs/modules/scheduling.md
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { courseSessions } from "../src/db/schema/index.ts";
import { insertCourse, insertRoom, insertSession } from "./fixtures.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

const coursesUrl = "/api/scheduling/courses";
let t: TestContext;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t?.close());

describe("C1 課程增刪改", () => {
  it("未登入回 401，待審核回 403", async () => {
    expect((await t.request(coursesUrl)).status).toBe(401);
    const pending = await t.createUser({ status: "pending" });
    expect((await t.request(coursesUrl, { as: pending })).status).toBe(403);
  });
  it("教師建立課程時 teacherId 一律是自己", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const res = await t.request(coursesUrl, {
      as: teacher,
      json: { name: "排課測試", teacherId: other.id },
    });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({
      course: { teacher: { id: teacher.id }, sessionCount: 0 },
    });
  });
  it("一般使用者不能建立課程", async () => {
    const user = await t.createUser();
    expect((await t.request(coursesUrl, { as: user, json: { name: "排課測試" } })).status).toBe(
      403,
    );
  });
  it("管理員可以建立未指派教師的課程", async () => {
    const admin = await t.createUser({ role: "admin" });
    const res = await t.request(coursesUrl, { as: admin, json: { name: "未指派課程" } });
    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toMatchObject({
      course: { name: "未指派課程", teacher: null },
    });
    const invalid = await t.request(coursesUrl, {
      as: admin,
      json: { name: "無效教師", teacherId: admin.id },
    });
    expect(invalid.status).toBe(400);
    const room = await insertRoom(t.db, { isActive: false });
    const inactive = await t.request(coursesUrl, {
      as: admin,
      json: { name: "停用教室", preferredRoomId: room.id },
    });
    expect(inactive.status).toBe(400);
  });
  it("mine=1 只回自己教的課，含 sessionCount", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const own = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const other = await insertCourse(t.db, { createdBy: teacher.id });
    const session = {
      courseId: own.id,
      roomId: null,
      date: "2026-11-30",
      start: "09:00",
      end: "10:00",
    } as const;
    await insertSession(t.db, session);
    await insertSession(t.db, { ...session, status: "cancelled" });
    const mine = await t.request(coursesUrl + "?mine=1", { as: teacher });
    expect(mine.status).toBe(200);
    await expect(mine.json()).resolves.toMatchObject({
      courses: [{ id: own.id, sessionCount: 1 }],
    });
    const user = await t.createUser();
    const all = await t.request(coursesUrl, { as: user });
    await expect(all.json()).resolves.toMatchObject({
      courses: expect.arrayContaining([expect.objectContaining({ id: other.id })]),
    });
  });
  it("教師只能修改、刪除自己的課，改別人的回 403", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const own = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const other = await insertCourse(t.db, { createdBy: teacher.id });
    const patch = { as: teacher, method: "PATCH", json: { name: "已修改" } };
    const remove = { as: teacher, method: "DELETE" };
    expect((await t.request(coursesUrl + "/" + other.id, patch)).status).toBe(403);
    expect((await t.request(coursesUrl + "/" + other.id, remove)).status).toBe(403);
    const updated = await t.request(coursesUrl + "/" + own.id, patch);
    await expect(updated.json()).resolves.toMatchObject({
      course: { name: "已修改", teacher: { id: teacher.id } },
    });
    expect((await t.request(coursesUrl + "/" + own.id, remove)).status).toBe(200);
  });
  it("教師不能把課程改成別的教師", async () => {
    const teacher = await t.createUser({ role: "teacher" });
    const other = await t.createUser({ role: "teacher" });
    const course = await insertCourse(t.db, { createdBy: teacher.id, teacherId: teacher.id });
    const res = await t.request(coursesUrl + "/" + course.id, {
      as: teacher,
      method: "PATCH",
      json: { teacherId: other.id },
    });
    expect(res.status).toBe(403);
  });
  it("刪除課程會一併刪除時段", async () => {
    const admin = await t.createUser({ role: "admin" });
    const course = await insertCourse(t.db, { createdBy: admin.id });
    const session = await insertSession(t.db, {
      courseId: course.id,
      roomId: null,
      date: "2026-11-30",
      start: "09:00",
      end: "10:00",
    });
    const url = coursesUrl + "/" + course.id;
    const detail = await t.request(url, { as: admin });
    await expect(detail.json()).resolves.toMatchObject({
      course: { id: course.id, sessionCount: 1 },
      sessions: [{ id: session.id, startsAt: "2026-11-30T01:00:00.000Z" }],
    });
    expect((await t.request(url, { as: admin, method: "DELETE" })).status).toBe(200);
    expect((await t.request(url, { as: admin })).status).toBe(404);
    expect(await t.db.$count(courseSessions, eq(courseSessions.courseId, course.id))).toBe(0);
  });
});

describe("C3 時段", () => {
  it.todo("建立時段時 repeatWeeks=3 產生三週同一時間的時段（台北時間正確）");
  it.todo("roomId 省略時使用課程的希望教室");
  it.todo("結束時間早於開始時間回 400");
  it.todo("教師不能新增、修改、刪除別人課程的時段");
  it.todo("建立時段不受教室占用限制（與已核准預約重疊仍可建立）");
});

describe("C4 排課週曆", () => {
  it.todo("回傳該週（週一 00:00 到下週一 00:00）的 scheduled 時段，不含 cancelled");
  it.todo("可以依 roomId、teacherId 篩選");
  it.todo("SessionDto 含課名、教師與教室");
});

describe("C5 指派教師", () => {
  it.todo("管理員可以指派與取消指派教師");
  it.todo("指派的對象必須是已核准的教師，否則回 400");
  it.todo("teachers 只列已核准的教師");
  it.todo("非管理員回 403");
});

describe("C6 衝突清單", () => {
  it.todo("同教室時段重疊列為 room_course，每組只列一次");
  it.todo("同教師時段重疊列為 teacher");
  it.todo("與已核准預約重疊列為 room_booking；待審核的預約不算");
  it.todo("剛好接在一起不算衝突");
  it.todo("cancelled 的時段不列入");
  it.todo("非管理員回 403");
});

describe("C7 拖拉調整", () => {
  it.todo("PATCH 時段可以改日期、時間與教室");
  it.todo("移動後造成的衝突會出現在衝突清單");
});
